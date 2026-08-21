/**
 * 진행 중 세션 스토어 — 운동 진행 화면의 두뇌.
 *
 * 설계 원칙
 * 1) **낙관적 업데이트**: 모든 변경은 메모리(detail)를 먼저 고쳐 UI 에 즉시 반영하고, 그다음 repo 로
 *    SQLite 에 쓴다. repo 가 실패하면 refresh() 로 DB 상태를 다시 읽어 되돌린다. 무게를 한 글자
 *    입력할 때마다 DB 왕복을 기다리면 키패드가 눈에 보이게 밀린다.
 * 2) **세트 쓰기는 디바운스**: 같은 세트에 대한 updateSet 은 400ms 모아서 한 번만 쓴다. 화면을
 *    벗어나거나 세트를 완료/세션을 종료할 때는 대기 중인 쓰기를 즉시 flush 한다.
 * 3) **시간은 절대 시각 기준**: 경과 시간은 startedAt, 휴식은 endsAt(절대 시각)으로 계산한다.
 *    카운터를 1씩 더하는 방식은 앱을 백그라운드에 두었다 돌아오면 어긋난다.
 * 4) **PR 판정은 세션 시작 시점의 스냅샷과 비교**: 세트마다 DB 를 뒤지지 않도록 운동별 개인 기록을
 *    미리 캐시해 두고, 그 기준선과 현재 세션의 완료 세트를 비교한다.
 *
 * 타이머/디바운스/캐시는 렌더와 무관한 값이라 스토어 상태가 아니라 모듈 스코프에 둔다
 * (상태에 넣으면 1초마다 불필요한 리렌더가 번진다).
 */
import { createAudioPlayer, type AudioPlayer, type AudioSource } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { create } from 'zustand';

import { getExercisePR } from '@/db/repo/exercises';
import {
  addSessionExercises,
  addSet as addSetRow,
  discardSession,
  finishSession,
  getActiveSession,
  getSessionDetail,
  removeSessionExercise,
  removeSet as removeSetRow,
  reorderSessionExercises,
  startSession,
  toggleSetDone,
  updateSessionExercise,
  updateSet,
} from '@/db/repo/sessions';
import { countsForVolume, estimate1RM, setVolume } from '@/lib/strength';
import { settingsSnapshot } from '@/store/settings';
import type {
  ExercisePR,
  SessionDetail,
  SessionExerciseDetail,
  SessionSet,
} from '@/types/models';

export type RestTimer = { endsAt: number; totalSec: number; sessionExerciseId: string | null };

export type NewPRKind = 'weight' | '1rm' | 'volume';

export type NewPR = {
  exerciseId: string;
  exerciseName: string;
  kind: NewPRKind;
  value: number;
};

export type SessionStoreState = {
  detail: SessionDetail | null;
  loading: boolean;
  /** 경과 시간 표시용. 1초마다 증가. */
  elapsedSec: number;
  paused: boolean;
  rest: RestTimer | null;
  /**
   * 휴식 남은 초. 화면이 렌더 중에 Date.now() 를 부르지 않도록 티커가 여기에 미리 계산해 둔다
   * (렌더는 순수해야 한다 — React Compiler 규칙).
   */
  restRemainSec: number;
  /** 이번 세션에서 새로 깬 기록. 세트 완료 시 채워지고 요약 화면에서 보여준다. */
  newPRs: NewPR[];

  load: (sessionId: string) => Promise<void>;
  restore: () => Promise<string | null>;
  start: (opts: { routineId?: string | null; name?: string }) => Promise<string>;
  refresh: () => Promise<void>;
  setPaused: (v: boolean) => void;

  addExercises: (exerciseIds: string[]) => Promise<void>;
  removeExercise: (sessionExerciseId: string) => Promise<void>;
  reorderExercises: (orderedIds: string[]) => Promise<void>;
  updateExerciseMemo: (sessionExerciseId: string, memo: string) => Promise<void>;

  addSet: (sessionExerciseId: string) => Promise<void>;
  patchSet: (setId: string, patch: Partial<SessionSet>) => Promise<void>;
  completeSet: (setId: string, done: boolean) => Promise<void>;
  removeSet: (setId: string) => Promise<void>;

  startRest: (sec: number, sessionExerciseId: string | null) => void;
  addRest: (sec: number) => void;
  stopRest: () => void;

  finish: (input: {
    memo?: string | null;
    feeling?: number | null;
    bodyWeight?: number | null;
  }) => Promise<string>;
  discard: () => Promise<void>;

  /**
   * 계약 외 추가 API. 진행 화면을 벗어날 때(언마운트/블러) 호출하면 디바운스 대기 중인
   * 세트 쓰기를 즉시 DB 에 반영한다.
   */
  flushPendingWrites: () => Promise<void>;
};

/** 같은 세트에 대한 DB 쓰기를 모으는 간격. 사람이 숫자 하나 고치는 시간보다 살짝 길게 잡았다. */
const SET_WRITE_DEBOUNCE_MS = 400;
/** 경과/휴식 감시 주기. 1초보다 짧게 돌려야 휴식 종료 알림이 늦지 않는다. */
const TICK_MS = 500;
const KEEP_AWAKE_TAG = 'soezil-workout';

/* ─────────────────────────── 모듈 스코프 런타임 상태 ─────────────────────────── */

let tickTimer: ReturnType<typeof setInterval> | null = null;
/** 일시정지 시작 시각. null 이면 진행 중. */
let pausedAt: number | null = null;
/** 이번 세션에서 누적된 일시정지 시간(ms). */
let pausedTotalMs = 0;
let keepAwakeOn = false;
/** 세션 시작 시점의 운동별 개인 기록. 이 값과 비교해 신기록을 판정한다. */
const prBaseline = new Map<string, ExercisePR>();
/** setId → 아직 DB 에 쓰지 않은 병합된 패치. */
const pendingPatches = new Map<string, Partial<SessionSet>>();
/** setId → 디바운스 타이머. */
const pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * 휴식 종료 알림음. 번들에 오디오 파일이 없다.
 * expo-audio 의 createAudioPlayer 는 로컬 asset(require) 또는 uri 를 반드시 요구하므로,
 * 파일이 추가되기 전까지는 소리를 건너뛰고 진동만 준다(억지로 asset 을 만들지 않는다).
 * assets/sounds/rest-done.wav 를 넣은 뒤 아래 값을 require('@/assets/sounds/rest-done.wav') 로
 * 바꾸면 아래 재생 로직이 그대로 동작한다.
 */
const REST_DONE_SOURCE: AudioSource = null;
let restDonePlayer: AudioPlayer | null = null;

/* ────────────────────────────── 순수 헬퍼 ────────────────────────────── */

function touchRow<T extends { updatedAt: number; dirty: boolean }>(row: T): T {
  return { ...row, updatedAt: Date.now(), dirty: true };
}

function replaceExercise(
  detail: SessionDetail,
  sessionExerciseId: string,
  fn: (ex: SessionExerciseDetail) => SessionExerciseDetail,
): SessionDetail {
  return {
    ...detail,
    exercises: detail.exercises.map((ex) => (ex.id === sessionExerciseId ? fn(ex) : ex)),
  };
}

function replaceSet(
  detail: SessionDetail,
  setId: string,
  fn: (s: SessionSet) => SessionSet,
): SessionDetail {
  return {
    ...detail,
    exercises: detail.exercises.map((ex) => {
      if (!ex.sets.some((s) => s.id === setId)) return ex;
      return { ...ex, sets: ex.sets.map((s) => (s.id === setId ? fn(s) : s)) };
    }),
  };
}

function findExerciseOfSet(detail: SessionDetail, setId: string): SessionExerciseDetail | null {
  return detail.exercises.find((ex) => ex.sets.some((s) => s.id === setId)) ?? null;
}

/**
 * 집계값을 메모리에서 다시 계산한다. repo 의 recalcSession 과 같은 규칙(@/lib/strength)을 쓰므로
 * DB 쓰기가 끝나기 전에도 헤더의 총 볼륨이 정확히 보인다.
 */
function withTotals(detail: SessionDetail): SessionDetail {
  let volume = 0;
  let sets = 0;
  let reps = 0;
  for (const ex of detail.exercises) {
    for (const s of ex.sets) {
      if (!countsForVolume(s)) continue;
      volume += setVolume(s, ex.exercise, detail.bodyWeight);
      sets += 1;
      reps += s.reps ?? 0;
    }
  }
  return { ...detail, totalVolume: volume, totalSets: sets, totalReps: reps };
}

function computeElapsedSec(startedAt: number, now = Date.now()): number {
  const pausingMs = pausedAt == null ? 0 : now - pausedAt;
  return Math.max(0, Math.floor((now - startedAt - pausedTotalMs - pausingMs) / 1000));
}

/** 무게를 기록하지 않는 종목(플랭크/유산소)은 중량 신기록 판정에서 제외한다. */
function hasWeightTracking(detail: SessionExerciseDetail): boolean {
  const t = detail.exercise.trackType;
  return t === 'weightReps' || t === 'weightTime' || t === 'bodyweightReps';
}

/**
 * 현재 세션의 완료 세트를 기준선과 비교해 신기록 목록을 다시 만든다.
 * 파생값으로 계산하므로 세트 완료를 취소하면 해당 기록이 자동으로 목록에서 빠진다.
 */
function evaluatePRs(detail: SessionDetail): NewPR[] {
  const out: NewPR[] = [];

  for (const ex of detail.exercises) {
    const base = prBaseline.get(ex.exerciseId);
    // 기준선이 없거나(캐시 미완료) 처음 해보는 운동이면 판정하지 않는다.
    // 첫 수행은 모든 값이 신기록이 되어 요약 화면이 의미 없이 도배된다.
    if (!base || base.totalSessions <= 0) continue;

    const doneSets = ex.sets.filter(countsForVolume);
    if (doneSets.length === 0) continue;

    let topWeight = 0;
    let best1RM = 0;
    let volume = 0;
    for (const s of doneSets) {
      if (s.weight != null && s.weight > topWeight) topWeight = s.weight;
      const oneRM = estimate1RM(s.weight, s.reps);
      if (oneRM != null && oneRM > best1RM) best1RM = oneRM;
      volume += setVolume(s, ex.exercise, detail.bodyWeight);
    }

    const name = ex.exercise.name;
    if (hasWeightTracking(ex) && topWeight > 0 && topWeight > (base.maxWeight ?? 0)) {
      out.push({ exerciseId: ex.exerciseId, exerciseName: name, kind: 'weight', value: topWeight });
    }
    if (best1RM > 0 && best1RM > (base.best1RM ?? 0)) {
      out.push({ exerciseId: ex.exerciseId, exerciseName: name, kind: '1rm', value: best1RM });
    }
    if (volume > 0 && volume > (base.maxSessionVolume ?? 0)) {
      out.push({ exerciseId: ex.exerciseId, exerciseName: name, kind: 'volume', value: volume });
    }
  }

  return out;
}

/* ─────────────────────────── 피드백(진동/소리) ─────────────────────────── */

function fireHaptics(run: () => Promise<void>): void {
  // 진동은 부가 피드백이다. 지원하지 않는 기기/시뮬레이터에서 실패해도 흐름을 막지 않는다.
  void run().catch(() => undefined);
}

function playRestDoneSound(): void {
  if (REST_DONE_SOURCE == null) return;
  try {
    restDonePlayer ??= createAudioPlayer(REST_DONE_SOURCE);
    void restDonePlayer.seekTo(0).then(() => {
      restDonePlayer?.play();
    });
  } catch {
    // 재생 실패는 무시(무음 모드/오디오 세션 충돌 등).
  }
}

function notifyRestFinished(): void {
  const settings = settingsSnapshot();
  if (settings.hapticsEnabled) {
    fireHaptics(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy));
  }
  if (settings.soundEnabled) playRestDoneSound();
}

/* ─────────────────────────────── keepAwake ─────────────────────────────── */

async function acquireKeepAwake(): Promise<void> {
  if (keepAwakeOn) return;
  if (!settingsSnapshot().keepAwake) return;
  keepAwakeOn = true;
  try {
    await activateKeepAwakeAsync(KEEP_AWAKE_TAG);
  } catch {
    keepAwakeOn = false;
  }
}

async function releaseKeepAwake(): Promise<void> {
  if (!keepAwakeOn) return;
  keepAwakeOn = false;
  try {
    await deactivateKeepAwake(KEEP_AWAKE_TAG);
  } catch {
    // 이미 해제된 상태면 무시.
  }
}

/* ──────────────────────────────── 타이머 ──────────────────────────────── */

function ensureTicker(): void {
  if (tickTimer != null) return;
  tickTimer = setInterval(tick, TICK_MS);
}

function stopTicker(): void {
  if (tickTimer == null) return;
  clearInterval(tickTimer);
  tickTimer = null;
}

function tick(): void {
  const { detail, elapsedSec, rest } = useSessionStore.getState();
  const now = Date.now();
  const active = detail != null && detail.status === 'active';

  if (active && detail != null) {
    const next = computeElapsedSec(detail.startedAt, now);
    if (next !== elapsedSec) useSessionStore.setState({ elapsedSec: next });
  }

  if (rest != null) {
    if (now >= rest.endsAt) {
      useSessionStore.setState({ rest: null, restRemainSec: 0 });
      notifyRestFinished();
    } else {
      const remain = Math.ceil((rest.endsAt - now) / 1000);
      if (remain !== useSessionStore.getState().restRemainSec) {
        useSessionStore.setState({ restRemainSec: remain });
      }
    }
    return; // 휴식이 걸려 있으면 세션과 무관하게 티커를 유지한다.
  }

  if (!active) stopTicker();
}

/* ────────────────────────── 세트 쓰기 디바운스 ────────────────────────── */

function cancelPendingTimer(setId: string): void {
  const timer = pendingTimers.get(setId);
  if (timer == null) return;
  clearTimeout(timer);
  pendingTimers.delete(setId);
}

function schedulePatchFlush(setId: string): void {
  cancelPendingTimer(setId);
  pendingTimers.set(
    setId,
    setTimeout(() => {
      void flushSetPatch(setId);
    }, SET_WRITE_DEBOUNCE_MS),
  );
}

async function flushSetPatch(setId: string): Promise<void> {
  cancelPendingTimer(setId);
  const patch = pendingPatches.get(setId);
  if (patch == null) return;
  pendingPatches.delete(setId);
  try {
    await updateSet(setId, patch);
  } catch {
    // 쓰기가 깨졌으면 메모리와 DB 가 어긋난다. DB 를 정답으로 삼아 되돌린다.
    await useSessionStore.getState().refresh();
  }
}

async function flushAllSetPatches(): Promise<void> {
  const ids = [...pendingPatches.keys()];
  for (const id of ids) {
    await flushSetPatch(id);
  }
}

function dropPendingPatch(setId: string): void {
  cancelPendingTimer(setId);
  pendingPatches.delete(setId);
}

function dropAllPendingPatches(): void {
  for (const id of [...pendingTimers.keys()]) cancelPendingTimer(id);
  pendingPatches.clear();
}

/* ─────────────────────────── 세션 채택/정리 ─────────────────────────── */

/** 세션 종료·폐기 후의 공통 정리. 타이머·일시정지 누적·PR 캐시·화면 켜두기를 모두 되돌린다. */
function teardown(): void {
  stopTicker();
  pausedAt = null;
  pausedTotalMs = 0;
  prBaseline.clear();
  void releaseKeepAwake();
}

/** 새 세션(또는 다른 세션)을 스토어에 앉힌다. 진행 UI 상태(휴식/PR/일시정지)는 초기화된다. */
function adoptDetail(detail: SessionDetail): void {
  dropAllPendingPatches();
  prBaseline.clear();
  pausedAt = null;
  pausedTotalMs = 0;

  useSessionStore.setState({
    detail,
    loading: false,
    paused: false,
    elapsedSec: computeElapsedSec(detail.startedAt),
    rest: null,
    newPRs: [],
  });

  if (detail.status === 'active') {
    ensureTicker();
    void acquireKeepAwake();
  } else {
    stopTicker();
    void releaseKeepAwake();
  }
}

/**
 * 운동별 개인 기록을 미리 읽어 캐시한다.
 * 진행 중 세션을 앱 재시작 후 복구한 경우엔 이 스냅샷에 이미 이번 세션의 완료 세트가
 * 반영돼 있을 수 있다(그만큼 신기록 판정이 보수적으로 동작한다).
 */
async function primePRBaseline(exerciseIds: string[]): Promise<void> {
  const targets = [...new Set(exerciseIds)].filter((id) => !prBaseline.has(id));
  await Promise.all(
    targets.map(async (id) => {
      try {
        prBaseline.set(id, await getExercisePR(id));
      } catch {
        // PR 캐시는 부가 정보다. 실패하면 그 운동만 신기록 판정에서 빠진다.
      }
    }),
  );
}

/** 채택 직후/재조회 직후에 PR 목록을 다시 계산해 반영한다. */
function syncPRs(): void {
  const detail = useSessionStore.getState().detail;
  if (detail == null) return;
  useSessionStore.setState({ newPRs: evaluatePRs(detail) });
}

const EMPTY_SESSION_STATE = {
  detail: null,
  loading: false,
  elapsedSec: 0,
  paused: false,
  rest: null,
  restRemainSec: 0,
} as const;

/* ──────────────────────────────── 스토어 ──────────────────────────────── */

export const useSessionStore = create<SessionStoreState>((write, read) => ({
  detail: null,
  loading: false,
  elapsedSec: 0,
  paused: false,
  rest: null,
  restRemainSec: 0,
  newPRs: [],

  load: async (sessionId) => {
    // 재조회로 DB 값을 덮어쓰기 전에, 디바운스 대기 중인 입력을 먼저 확정한다.
    await flushAllSetPatches();

    // 같은 세션을 다시 열었을 뿐이면 휴식/PR 같은 진행 상태를 날리지 않는다.
    if (read().detail?.id === sessionId) {
      await read().refresh();
      return;
    }

    write({ loading: true });
    try {
      const detail = await getSessionDetail(sessionId);
      if (detail == null) {
        teardown();
        write({ ...EMPTY_SESSION_STATE, newPRs: [] });
        return;
      }
      adoptDetail(detail);
      await primePRBaseline(detail.exercises.map((ex) => ex.exerciseId));
      syncPRs();
    } catch (e) {
      write({ loading: false });
      throw e;
    }
  },

  restore: async () => {
    write({ loading: true });
    try {
      const active = await getActiveSession();
      if (active == null) {
        teardown();
        write({ ...EMPTY_SESSION_STATE, newPRs: [] });
        return null;
      }
      if (read().detail?.id === active.id) {
        write({ detail: active, loading: false });
        ensureTicker();
        return active.id;
      }
      adoptDetail(active);
      await primePRBaseline(active.exercises.map((ex) => ex.exerciseId));
      syncPRs();
      return active.id;
    } catch {
      // 복구 실패로 앱 시작을 막지 않는다(진행 중 세션이 없는 것과 동일하게 취급).
      write({ loading: false });
      return null;
    }
  },

  start: async (opts) => {
    write({ loading: true });
    try {
      const detail = await startSession(opts);
      adoptDetail(detail);
      await primePRBaseline(detail.exercises.map((ex) => ex.exerciseId));
      syncPRs();
      return detail.id;
    } catch (e) {
      write({ loading: false });
      throw e;
    }
  },

  refresh: async () => {
    const current = read().detail;
    if (current == null) return;
    try {
      const fresh = await getSessionDetail(current.id);
      if (fresh == null) {
        // 다른 경로에서 세션이 사라졌다(폐기/삭제).
        teardown();
        dropAllPendingPatches();
        write({ ...EMPTY_SESSION_STATE, newPRs: [] });
        return;
      }
      write({
        detail: fresh,
        loading: false,
        elapsedSec: computeElapsedSec(fresh.startedAt),
        newPRs: evaluatePRs(fresh),
      });
    } catch {
      // 재조회까지 실패하면 메모리 상태를 그대로 둔다. 사용자가 입력한 값을 날리는 게 더 나쁘다.
    }
  },

  setPaused: (v) => {
    const detail = read().detail;
    if (detail == null || read().paused === v) return;

    const now = Date.now();
    if (v) {
      pausedAt = now;
    } else if (pausedAt != null) {
      pausedTotalMs += now - pausedAt;
      pausedAt = null;
    }
    // 휴식 타이머는 일시정지와 무관하게 흐른다(쉬는 시간은 실제로 흐르고 있으므로).
    write({ paused: v, elapsedSec: computeElapsedSec(detail.startedAt, now) });
  },

  addExercises: async (exerciseIds) => {
    const detail = read().detail;
    if (detail == null || exerciseIds.length === 0) return;
    try {
      await addSessionExercises(detail.id, exerciseIds);
    } catch {
      await read().refresh();
      return;
    }
    // 새 session_exercise 의 id·세트 템플릿·운동 정보는 repo 가 만들므로 낙관적 삽입 대신 재조회한다.
    await primePRBaseline(exerciseIds);
    await read().refresh();
  },

  removeExercise: async (sessionExerciseId) => {
    const detail = read().detail;
    if (detail == null) return;

    const target = detail.exercises.find((ex) => ex.id === sessionExerciseId);
    if (target == null) return;
    for (const s of target.sets) dropPendingPatch(s.id);

    const next = withTotals({
      ...detail,
      exercises: detail.exercises.filter((ex) => ex.id !== sessionExerciseId),
    });
    const rest = read().rest;
    write({
      detail: next,
      newPRs: evaluatePRs(next),
      rest: rest != null && rest.sessionExerciseId === sessionExerciseId ? null : rest,
      restRemainSec:
        rest != null && rest.sessionExerciseId === sessionExerciseId ? 0 : read().restRemainSec,
    });

    try {
      await removeSessionExercise(sessionExerciseId);
    } catch {
      await read().refresh();
    }
  },

  reorderExercises: async (orderedIds) => {
    const detail = read().detail;
    if (detail == null) return;

    const rank = new Map(orderedIds.map((id, i) => [id, i]));
    const exercises = detail.exercises
      .map((ex) => {
        const order = rank.get(ex.id);
        return order == null ? ex : touchRow({ ...ex, sortOrder: order });
      })
      .sort((a, b) => a.sortOrder - b.sortOrder);
    write({ detail: { ...detail, exercises } });

    try {
      await reorderSessionExercises(detail.id, orderedIds);
    } catch {
      await read().refresh();
    }
  },

  updateExerciseMemo: async (sessionExerciseId, memo) => {
    const detail = read().detail;
    if (detail == null) return;

    const value = memo.length === 0 ? null : memo;
    write({
      detail: replaceExercise(detail, sessionExerciseId, (ex) => touchRow({ ...ex, memo: value })),
    });

    try {
      await updateSessionExercise(sessionExerciseId, { memo: value });
    } catch {
      await read().refresh();
    }
  },

  addSet: async (sessionExerciseId) => {
    const detail = read().detail;
    if (detail == null) return;
    try {
      // setNo 와 무게/횟수 승계는 repo 가 정한다. 반환된 행을 그대로 붙이면 재조회가 필요 없다.
      const created = await addSetRow(sessionExerciseId);
      const current = read().detail;
      if (current == null) return;
      write({
        detail: withTotals(
          replaceExercise(current, sessionExerciseId, (ex) =>
            ex.sets.some((s) => s.id === created.id) ? ex : { ...ex, sets: [...ex.sets, created] },
          ),
        ),
      });
    } catch {
      await read().refresh();
    }
  },

  patchSet: async (setId, patch) => {
    const detail = read().detail;
    if (detail == null) return;

    // 메모리는 즉시 반영한다(입력 지연 0).
    const next = withTotals(replaceSet(detail, setId, (s) => touchRow({ ...s, ...patch })));
    write({ detail: next, newPRs: evaluatePRs(next) });

    // DB 쓰기는 같은 세트 단위로 모아서 한 번만.
    pendingPatches.set(setId, { ...pendingPatches.get(setId), ...patch });
    schedulePatchFlush(setId);
  },

  completeSet: async (setId, done) => {
    // 대기 중인 무게/횟수를 먼저 확정해야 done 처리 뒤 집계가 어긋나지 않는다.
    await flushSetPatch(setId);

    const detail = read().detail;
    if (detail == null) return;
    const owner = findExerciseOfSet(detail, setId);
    if (owner == null) return;

    const now = Date.now();
    const next = withTotals(
      replaceSet(detail, setId, (s) => touchRow({ ...s, done, completedAt: done ? now : null })),
    );
    write({ detail: next, newPRs: evaluatePRs(next) });

    try {
      await toggleSetDone(setId, done);
    } catch {
      await read().refresh();
      return;
    }

    if (!done) return;

    const settings = settingsSnapshot();
    if (settings.hapticsEnabled) {
      fireHaptics(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
    }
    // restSec 이 0 인 운동은 자동 휴식을 걸지 않는다(슈퍼세트/유산소).
    if (settings.restAutoStart && owner.restSec > 0) {
      read().startRest(owner.restSec, owner.id);
    }
  },

  removeSet: async (setId) => {
    const detail = read().detail;
    if (detail == null) return;
    dropPendingPatch(setId);

    const owner = findExerciseOfSet(detail, setId);
    if (owner == null) return;

    // set_no 는 DB 에서도 재정렬하지 않으므로 메모리에서도 그대로 둔다(번호가 어긋나지 않게).
    const next = withTotals(
      replaceExercise(detail, owner.id, (ex) => ({
        ...ex,
        sets: ex.sets.filter((s) => s.id !== setId),
      })),
    );
    write({ detail: next, newPRs: evaluatePRs(next) });

    try {
      await removeSetRow(setId);
    } catch {
      await read().refresh();
    }
  },

  startRest: (sec, sessionExerciseId) => {
    if (sec <= 0) {
      write({ rest: null, restRemainSec: 0 });
      return;
    }
    const total = Math.round(sec);
    write({
      rest: { endsAt: Date.now() + total * 1000, totalSec: total, sessionExerciseId },
      restRemainSec: total,
    });
    ensureTicker();
  },

  addRest: (sec) => {
    const rest = read().rest;
    if (rest == null) return;

    const now = Date.now();
    const remainMs = rest.endsAt - now + sec * 1000;
    if (remainMs <= 0) {
      // 남은 시간이 0 이하가 되면 휴식을 끝낸다(종료 알림은 사용자가 직접 줄인 경우라 생략).
      write({ rest: null, restRemainSec: 0 });
      return;
    }
    write({
      rest: {
        ...rest,
        endsAt: now + remainMs,
        // 진행률 표시가 100% 를 넘지 않도록 전체 길이도 같이 늘린다.
        totalSec: Math.max(1, rest.totalSec + Math.round(sec)),
      },
      restRemainSec: Math.ceil(remainMs / 1000),
    });
  },

  stopRest: () => {
    write({ rest: null, restRemainSec: 0 });
  },

  finish: async (input) => {
    const detail = read().detail;
    if (detail == null) throw new Error('진행 중인 세션이 없습니다.');

    await flushAllSetPatches();
    const durationSec = computeElapsedSec(detail.startedAt);
    await finishSession(detail.id, { ...input, durationSec });

    teardown();
    // newPRs 는 요약 화면에서 보여줘야 하므로 남긴다. 다음 load/start 에서 비워진다.
    write(EMPTY_SESSION_STATE);
    return detail.id;
  },

  discard: async () => {
    const detail = read().detail;
    if (detail == null) return;

    // 버릴 세션이므로 대기 중인 쓰기는 flush 하지 않고 버린다.
    dropAllPendingPatches();
    teardown();
    write({ ...EMPTY_SESSION_STATE, newPRs: [] });

    await discardSession(detail.id);
  },

  flushPendingWrites: async () => {
    await flushAllSetPatches();
  },
}));
