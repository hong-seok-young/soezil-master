/**
 * 통계 집계.
 *
 * 세션 단위 합계는 sessions 의 캐시 컬럼(total_volume/total_sets/total_reps/duration_sec)을 그대로 쓴다.
 * 세트를 다시 읽어 합치면 느리고, 세션 저장 시점의 값과 어긋날 수 있다.
 * 부위별·운동별처럼 세션을 쪼개야 하는 집계만 세트를 직접 읽어 `@/lib/strength` 로 계산한다.
 *
 * 모든 집계 대상은 `status = 'done'` + tombstone 이 아닌 세션이다(진행 중 세션은 통계에 넣지 않는다).
 */
import { getLatestBodyWeight } from '@/db/repo/body';
import { currentUserId } from '@/db/repo/user';
import { all, first, parseJsonArray, toBool, type SQLParam } from '@/db/sql';
import {
  WEEKDAY_KO,
  addDays,
  addMonths,
  dateKey,
  endOfMonth,
  format,
  monthRange,
  startOfDayMs,
  startOfMonth,
  weekRange,
} from '@/lib/date';
import { MUSCLE_GROUP_ORDER, groupOf } from '@/lib/labels';
import { countsForVolume, estimate1RM, setVolume } from '@/lib/strength';
import type {
  BodyPart,
  CalendarDay,
  Equipment,
  Exercise,
  GroupVolume,
  HomeSummary,
  MuscleGroup,
  Period,
  SessionSet,
  SetType,
  TrackType,
  VolumePoint,
} from '@/types/models';

/** 모든 집계의 공통 세션 조건. `sessions` 단독 쿼리에서 쓴다. */
const DONE_SESSION = `user_id = ? AND status = 'done' AND deleted_at IS NULL`;

/** 부동소수 누적 오차 때문에 같은 값이 '신기록'으로 잡히는 것을 막는 여유값. */
const EPSILON = 1e-9;

/** 협응근(secondary)에 주는 볼륨 가중치. */
const SECONDARY_WEIGHT = 0.5;

/* ─────────────────────────────── 홈 요약 ────────────────────────────────── */

type SessionSummaryRow = {
  started_at: number;
  total_volume: number;
  duration_sec: number;
};

export async function getHomeSummary(): Promise<HomeSummary> {
  const userId = currentUserId();

  const rows = await all<SessionSummaryRow>(
    `SELECT started_at, total_volume, duration_sec
     FROM sessions
     WHERE ${DONE_SESSION}
     ORDER BY started_at ASC`,
    [userId],
  );

  const thisWeek = weekRange(Date.now());
  const lastWeek = weekRange(addDays(thisWeek.start, -7));

  let totalVolume = 0;
  let totalDurationSec = 0;
  let thisWeekVolume = 0;
  let lastWeekVolume = 0;
  /** 스트릭 계산용 전체 운동일. */
  const workoutDays = new Set<string>();
  /** 이번 주 목표는 '횟수'가 아니라 '일수' 기준이다(하루에 두 번 해도 1일). */
  const thisWeekDays = new Set<string>();

  for (const row of rows) {
    totalVolume += row.total_volume;
    totalDurationSec += row.duration_sec;
    workoutDays.add(dateKey(row.started_at));

    if (row.started_at >= thisWeek.start && row.started_at <= thisWeek.end) {
      thisWeekVolume += row.total_volume;
      thisWeekDays.add(dateKey(row.started_at));
    } else if (row.started_at >= lastWeek.start && row.started_at <= lastWeek.end) {
      lastWeekVolume += row.total_volume;
    }
  }

  // profile repo 를 거치면 없을 때 행을 만들어 버리므로(조회에 쓰기가 섞인다) 직접 읽는다.
  const profileRow = await first<{ weekly_goal_days: number }>(
    `SELECT weekly_goal_days FROM profile WHERE user_id = ? AND deleted_at IS NULL`,
    [userId],
  );

  return {
    streakDays: computeStreak(workoutDays),
    thisWeekSessions: thisWeekDays.size,
    weeklyGoalDays: profileRow?.weekly_goal_days ?? 4,
    thisWeekVolume,
    lastWeekVolume,
    totalSessions: rows.length,
    totalVolume,
    totalDurationSec,
    latestBodyWeight: await getLatestBodyWeight(),
  };
}

/**
 * 오늘(또는 어제)부터 거꾸로 센 연속 운동 일수.
 * 오늘 아직 운동을 안 했어도 어제까지 이어졌으면 스트릭은 살아있는 것으로 본다
 * (하루가 끝나기 전에 0 으로 떨어뜨리면 사용자가 기록을 잃은 것처럼 느낀다).
 */
function computeStreak(workoutDays: ReadonlySet<string>): number {
  const today = new Date();
  let cursor = today;

  if (!workoutDays.has(dateKey(cursor))) {
    cursor = addDays(cursor, -1);
    if (!workoutDays.has(dateKey(cursor))) return 0;
  }

  let count = 0;
  while (workoutDays.has(dateKey(cursor))) {
    count += 1;
    cursor = addDays(cursor, -1);
  }
  return count;
}

/* ────────────────────────────── 볼륨 추이 ──────────────────────────────── */

type TrendBucket = {
  /** 구간 시작 (epoch ms) */
  t: number;
  label: string;
  /** 세션을 이 구간에 넣기 위한 키. 일 단위는 'YYYY-MM-DD', 월 단위는 'YYYY-MM'. */
  key: string;
};

type TrendRow = {
  started_at: number;
  total_volume: number;
  total_sets: number;
  duration_sec: number;
};

/**
 * 기간별 볼륨 추이. 운동이 없는 구간도 value 0 으로 채운다(차트가 중간에 끊기면 안 된다).
 * @param anchor 기준 시각. week/month/year 는 이 시각이 속한 주/월/연도를 본다. 기본값은 지금.
 */
export async function getVolumeTrend(period: Period, anchor?: number): Promise<VolumePoint[]> {
  const userId = currentUserId();
  const anchorMs = anchor ?? Date.now();

  const buckets: TrendBucket[] = [];
  let rangeStart: number;
  let rangeEnd: number;
  /** 일 단위 구간이면 날짜 키, 월 단위 구간이면 연-월 키로 묶는다. */
  let monthly = false;

  if (period === 'week') {
    const range = weekRange(anchorMs);
    rangeStart = range.start;
    rangeEnd = range.end;
    for (let i = 0; i < 7; i += 1) {
      const day = addDays(rangeStart, i);
      buckets.push({ t: startOfDayMs(day), label: WEEKDAY_KO[i] ?? '', key: dateKey(day) });
    }
  } else if (period === 'month') {
    const range = monthRange(anchorMs);
    rangeStart = range.start;
    rangeEnd = range.end;
    for (let day = new Date(rangeStart); day.getTime() <= rangeEnd; day = addDays(day, 1)) {
      buckets.push({ t: startOfDayMs(day), label: String(day.getDate()), key: dateKey(day) });
    }
  } else if (period === 'year') {
    monthly = true;
    const year = new Date(anchorMs).getFullYear();
    rangeStart = new Date(year, 0, 1).getTime();
    rangeEnd = endOfMonth(new Date(year, 11, 1)).getTime();
    for (let m = 0; m < 12; m += 1) {
      const month = new Date(year, m, 1);
      buckets.push({ t: month.getTime(), label: `${m + 1}월`, key: format(month, 'yyyy-MM') });
    }
  } else {
    monthly = true;
    const firstRow = await first<{ first_at: number | null }>(
      `SELECT MIN(started_at) AS first_at FROM sessions WHERE ${DONE_SESSION}`,
      [userId],
    );
    const lastMonth = startOfMonth(Date.now());
    const firstAt = firstRow?.first_at ?? null;
    // 기록이 없거나(첫 실행) 미래 시각이 섞여 있으면 이번 달 한 칸만 그린다.
    const firstMonth =
      firstAt != null && firstAt < lastMonth.getTime() ? startOfMonth(firstAt) : lastMonth;

    rangeStart = firstMonth.getTime();
    rangeEnd = endOfMonth(lastMonth).getTime();
    for (let month = firstMonth; month.getTime() <= rangeEnd; month = addMonths(month, 1)) {
      buckets.push({ t: month.getTime(), label: format(month, 'yy.M'), key: format(month, 'yyyy-MM') });
    }
  }

  const indexByKey = new Map<string, number>();
  buckets.forEach((bucket, i) => indexByKey.set(bucket.key, i));

  const points: VolumePoint[] = buckets.map((bucket) => ({
    t: bucket.t,
    label: bucket.label,
    volume: 0,
    sets: 0,
    sessions: 0,
    durationSec: 0,
  }));

  const rows = await all<TrendRow>(
    `SELECT started_at, total_volume, total_sets, duration_sec
     FROM sessions
     WHERE ${DONE_SESSION} AND started_at >= ? AND started_at <= ?`,
    [userId, rangeStart, rangeEnd],
  );

  for (const row of rows) {
    const key = monthly ? format(row.started_at, 'yyyy-MM') : dateKey(row.started_at);
    const index = indexByKey.get(key);
    if (index === undefined) continue;
    const point = points[index];
    if (!point) continue;
    point.volume += row.total_volume;
    point.sets += row.total_sets;
    point.sessions += 1;
    point.durationSec += row.duration_sec;
  }

  return points;
}

/* ───────────────────── 세트 단위 조회(부위별/운동별 집계) ────────────────── */

/**
 * 세트 + 운동 + 세션을 한 번에 읽는 조인. `setVolume` 에 넘길 완전한 모델 객체를 만들 수 있도록
 * 필요한 컬럼을 모두 별칭으로 뽑는다.
 *
 * 삭제된 운동(`exercises.deleted_at`)은 걸러내지 않는다. 운동을 나중에 지웠다고 해서
 * 과거에 실제로 한 볼륨이 사라지면 통계가 뒤로 줄어든다.
 */
const VOLUME_SET_SELECT = /* sql */ `
SELECT
  ss.id                 AS id,
  ss.user_id            AS user_id,
  ss.session_exercise_id AS session_exercise_id,
  ss.set_no             AS set_no,
  ss.set_type           AS set_type,
  ss.weight             AS weight,
  ss.reps               AS reps,
  ss.duration_sec       AS duration_sec,
  ss.distance_m         AS distance_m,
  ss.kcal               AS kcal,
  ss.rpe                AS rpe,
  ss.done               AS done,
  ss.completed_at       AS completed_at,
  ss.updated_at         AS updated_at,
  ss.deleted_at         AS deleted_at,
  ss.dirty              AS dirty,
  e.id                  AS ex_id,
  e.user_id             AS ex_user_id,
  e.name                AS ex_name,
  e.name_en             AS ex_name_en,
  e.body_part           AS ex_body_part,
  e.secondary           AS ex_secondary,
  e.equipment           AS ex_equipment,
  e.track_type          AS ex_track_type,
  e.bodyweight_factor   AS ex_bodyweight_factor,
  e.is_custom           AS ex_is_custom,
  e.is_favorite         AS ex_is_favorite,
  e.instructions        AS ex_instructions,
  e.sort_order          AS ex_sort_order,
  e.updated_at          AS ex_updated_at,
  e.deleted_at          AS ex_deleted_at,
  e.dirty               AS ex_dirty,
  s.id                  AS session_id,
  s.started_at          AS started_at,
  s.body_weight         AS session_body_weight
FROM session_sets ss
JOIN session_exercises se ON se.id = ss.session_exercise_id AND se.deleted_at IS NULL
JOIN exercises e ON e.id = se.exercise_id
JOIN sessions s ON s.id = se.session_id
WHERE ss.deleted_at IS NULL AND ss.done = 1
  AND s.user_id = ? AND s.status = 'done' AND s.deleted_at IS NULL`;

type VolumeSetRow = {
  id: string;
  user_id: string;
  session_exercise_id: string;
  set_no: number;
  set_type: SetType;
  weight: number | null;
  reps: number | null;
  duration_sec: number | null;
  distance_m: number | null;
  kcal: number | null;
  rpe: number | null;
  done: number;
  completed_at: number | null;
  updated_at: number;
  deleted_at: number | null;
  dirty: number;
  ex_id: string;
  ex_user_id: string;
  ex_name: string;
  ex_name_en: string | null;
  ex_body_part: BodyPart;
  ex_secondary: string;
  ex_equipment: Equipment;
  ex_track_type: TrackType;
  ex_bodyweight_factor: number | null;
  ex_is_custom: number;
  ex_is_favorite: number;
  ex_instructions: string | null;
  ex_sort_order: number;
  ex_updated_at: number;
  ex_deleted_at: number | null;
  ex_dirty: number;
  session_id: string;
  started_at: number;
  session_body_weight: number | null;
};

async function queryVolumeSets(extraWhere: string, params: SQLParam[]): Promise<VolumeSetRow[]> {
  return all<VolumeSetRow>(
    `${VOLUME_SET_SELECT} ${extraWhere} ORDER BY s.started_at ASC, ss.set_no ASC`,
    [currentUserId(), ...params],
  );
}

function mapSet(row: VolumeSetRow): SessionSet {
  return {
    id: row.id,
    userId: row.user_id,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    dirty: toBool(row.dirty),
    sessionExerciseId: row.session_exercise_id,
    setNo: row.set_no,
    setType: row.set_type,
    weight: row.weight,
    reps: row.reps,
    durationSec: row.duration_sec,
    distanceM: row.distance_m,
    kcal: row.kcal,
    rpe: row.rpe,
    done: toBool(row.done),
    completedAt: row.completed_at,
  };
}

function mapExercise(row: VolumeSetRow): Exercise {
  return {
    id: row.ex_id,
    userId: row.ex_user_id,
    updatedAt: row.ex_updated_at,
    deletedAt: row.ex_deleted_at,
    dirty: toBool(row.ex_dirty),
    name: row.ex_name,
    nameEn: row.ex_name_en,
    bodyPart: row.ex_body_part,
    secondary: parseJsonArray<BodyPart>(row.ex_secondary),
    equipment: row.ex_equipment,
    trackType: row.ex_track_type,
    bodyweightFactor: row.ex_bodyweight_factor,
    isCustom: toBool(row.ex_is_custom),
    isFavorite: toBool(row.ex_is_favorite),
    instructions: row.ex_instructions,
    sortOrder: row.ex_sort_order,
  };
}

/** 같은 운동이 수백 세트에 걸쳐 나오므로 Exercise 객체는 한 번만 만든다. */
function cachedExercise(cache: Map<string, Exercise>, row: VolumeSetRow): Exercise {
  const hit = cache.get(row.ex_id);
  if (hit) return hit;
  const built = mapExercise(row);
  cache.set(row.ex_id, built);
  return built;
}

/** 한 세트가 기여하는 큰 부위별 가중치. 주동근 1, 협응근 0.5(같은 그룹이면 큰 값만). */
function groupWeights(exercise: Exercise): Map<MuscleGroup, number> {
  const weights = new Map<MuscleGroup, number>();
  weights.set(groupOf(exercise.bodyPart), 1);
  for (const part of exercise.secondary) {
    const group = groupOf(part);
    if (!weights.has(group)) weights.set(group, SECONDARY_WEIGHT);
  }
  return weights;
}

/* ────────────────────────────── 부위별 볼륨 ────────────────────────────── */

export async function getGroupVolume(startMs: number, endMs: number): Promise<GroupVolume[]> {
  const rows = await queryVolumeSets(`AND s.started_at >= ? AND s.started_at <= ?`, [
    startMs,
    endMs,
  ]);

  const volumeByGroup = new Map<MuscleGroup, number>();
  const setsByGroup = new Map<MuscleGroup, number>();
  const cache = new Map<string, Exercise>();

  for (const row of rows) {
    const exercise = cachedExercise(cache, row);
    const set = mapSet(row);
    if (!countsForVolume(set)) continue;

    const volume = setVolume(set, exercise, row.session_body_weight);
    for (const [group, weight] of groupWeights(exercise)) {
      volumeByGroup.set(group, (volumeByGroup.get(group) ?? 0) + volume * weight);
      // 세트 수도 같은 가중치로 센다. 협응근만 걸린 부위가 0 세트로 보이면 히트맵이 비어 보인다.
      setsByGroup.set(group, (setsByGroup.get(group) ?? 0) + weight);
    }
  }

  let total = 0;
  for (const volume of volumeByGroup.values()) total += volume;

  const result: GroupVolume[] = MUSCLE_GROUP_ORDER.map((group) => {
    const volume = volumeByGroup.get(group) ?? 0;
    return {
      group,
      volume,
      sets: Math.round(setsByGroup.get(group) ?? 0),
      ratio: total > 0 ? volume / total : 0,
    };
  }).filter((entry) => entry.volume > 0 || entry.sets > 0);

  // 도넛/막대 모두 비중이 큰 부위부터 보여준다. 동률이면 고정 부위 순서를 따른다.
  result.sort(
    (a, b) =>
      b.volume - a.volume ||
      MUSCLE_GROUP_ORDER.indexOf(a.group) - MUSCLE_GROUP_ORDER.indexOf(b.group),
  );
  return result;
}

/* ─────────────────────────────── 달력 ──────────────────────────────────── */

export async function getCalendarDays(startMs: number, endMs: number): Promise<CalendarDay[]> {
  const userId = currentUserId();

  const sessionRows = await all<{
    id: string;
    started_at: number;
    total_volume: number;
    duration_sec: number;
  }>(
    `SELECT id, started_at, total_volume, duration_sec
     FROM sessions
     WHERE ${DONE_SESSION} AND started_at >= ? AND started_at <= ?
     ORDER BY started_at ASC`,
    [userId, startMs, endMs],
  );
  if (sessionRows.length === 0) return [];

  const partRows = await all<{ session_id: string; body_part: BodyPart }>(
    `SELECT se.session_id AS session_id, e.body_part AS body_part
     FROM session_exercises se
     JOIN sessions s ON s.id = se.session_id
     JOIN exercises e ON e.id = se.exercise_id
     WHERE s.user_id = ? AND s.status = 'done' AND s.deleted_at IS NULL
       AND s.started_at >= ? AND s.started_at <= ?
       AND se.deleted_at IS NULL`,
    [userId, startMs, endMs],
  );

  const groupsBySession = new Map<string, Set<MuscleGroup>>();
  for (const row of partRows) {
    let groups = groupsBySession.get(row.session_id);
    if (!groups) {
      groups = new Set<MuscleGroup>();
      groupsBySession.set(row.session_id, groups);
    }
    groups.add(groupOf(row.body_part));
  }

  const dayByDate = new Map<string, CalendarDay>();
  const groupsByDate = new Map<string, Set<MuscleGroup>>();

  for (const row of sessionRows) {
    const key = dateKey(row.started_at);
    let day = dayByDate.get(key);
    if (!day) {
      day = { date: key, sessionCount: 0, volume: 0, durationSec: 0, groups: [] };
      dayByDate.set(key, day);
      groupsByDate.set(key, new Set<MuscleGroup>());
    }
    day.sessionCount += 1;
    day.volume += row.total_volume;
    day.durationSec += row.duration_sec;

    const dayGroups = groupsByDate.get(key);
    if (dayGroups) {
      for (const group of groupsBySession.get(row.id) ?? []) dayGroups.add(group);
    }
  }

  const result = [...dayByDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const day of result) {
    const groups = groupsByDate.get(day.date);
    day.groups = groups ? MUSCLE_GROUP_ORDER.filter((group) => groups.has(group)) : [];
  }
  return result;
}

/* ──────────────────────────── 요일별 빈도 ─────────────────────────────── */

export async function getWeekdayFrequency(): Promise<number[]> {
  const rows = await all<{ started_at: number }>(
    `SELECT started_at FROM sessions WHERE ${DONE_SESSION}`,
    [currentUserId()],
  );

  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const row of rows) {
    // Date#getDay() 는 일요일이 0. 월요일 시작(인덱스 0 = 월)으로 옮긴다.
    const index = (new Date(row.started_at).getDay() + 6) % 7;
    counts[index] = (counts[index] ?? 0) + 1;
  }
  return counts;
}

/* ───────────────────────────── 개인 기록(PR) ───────────────────────────── */

export type PRRecord = {
  exerciseId: string;
  exerciseName: string;
  kind: 'weight' | '1rm' | 'volume' | 'reps';
  value: number;
  at: number;
};

/** 한 세션 안에서의 운동 하나의 성과. PR 판정 단위. */
type SessionPerformance = {
  exerciseId: string;
  exerciseName: string;
  startedAt: number;
  /** 기록이 세워진 시각. 세트 완료 시각이 있으면 그것을, 없으면 세션 시작 시각. */
  at: number;
  topWeight: number;
  best1RM: number;
  volume: number;
  maxReps: number;
};

type RunningBest = { weight: number; oneRM: number; volume: number; reps: number };

/**
 * PR 은 "그 시점까지의 최고치"와 비교해야 하므로 시간순 한 번의 훑기가 불가피하다.
 * 세션 전체 세트를 한꺼번에 메모리에 올리지 않도록 세션 id 를 배치로 잘라 읽는다.
 */
const PR_SCAN_CHUNK = 60;

export async function listRecentPRs(limit = 20): Promise<PRRecord[]> {
  const userId = currentUserId();

  const sessionIds = (
    await all<{ id: string }>(
      `SELECT id FROM sessions WHERE ${DONE_SESSION} ORDER BY started_at ASC`,
      [userId],
    )
  ).map((row) => row.id);
  if (sessionIds.length === 0) return [];

  const best = new Map<string, RunningBest>();
  /** 시간순으로 쌓이므로 같은 (운동, 종류) 는 뒤에 오는 것이 최신이다. */
  const events: PRRecord[] = [];

  for (let offset = 0; offset < sessionIds.length; offset += PR_SCAN_CHUNK) {
    const chunk = sessionIds.slice(offset, offset + PR_SCAN_CHUNK);
    const placeholders = chunk.map(() => '?').join(', ');
    const rows = await queryVolumeSets(`AND s.id IN (${placeholders})`, chunk);

    for (const performance of collectPerformances(rows)) {
      const current = best.get(performance.exerciseId) ?? {
        weight: 0,
        oneRM: 0,
        volume: 0,
        reps: 0,
      };

      if (performance.topWeight > current.weight + EPSILON) {
        current.weight = performance.topWeight;
        events.push(toRecord(performance, 'weight', performance.topWeight));
      }
      if (performance.best1RM > current.oneRM + EPSILON) {
        current.oneRM = performance.best1RM;
        events.push(toRecord(performance, '1rm', performance.best1RM));
      }
      if (performance.volume > current.volume + EPSILON) {
        current.volume = performance.volume;
        events.push(toRecord(performance, 'volume', performance.volume));
      }
      if (performance.maxReps > current.reps) {
        current.reps = performance.maxReps;
        events.push(toRecord(performance, 'reps', performance.maxReps));
      }

      best.set(performance.exerciseId, current);
    }
  }

  const latest = new Map<string, PRRecord>();
  for (const event of events) latest.set(`${event.exerciseId}|${event.kind}`, event);

  return [...latest.values()].sort((a, b) => b.at - a.at).slice(0, Math.max(1, limit));
}

function toRecord(
  performance: SessionPerformance,
  kind: PRRecord['kind'],
  value: number,
): PRRecord {
  return {
    exerciseId: performance.exerciseId,
    exerciseName: performance.exerciseName,
    kind,
    value,
    at: performance.at,
  };
}

/** 조인 결과를 (세션, 운동) 단위 성과로 접는다. 세션 시작 시각 오름차순으로 반환. */
function collectPerformances(rows: VolumeSetRow[]): SessionPerformance[] {
  const cache = new Map<string, Exercise>();
  const byKey = new Map<string, SessionPerformance>();

  for (const row of rows) {
    const exercise = cachedExercise(cache, row);
    const set = mapSet(row);
    if (!countsForVolume(set)) continue;

    const key = `${row.session_id}|${row.ex_id}`;
    let performance = byKey.get(key);
    if (!performance) {
      performance = {
        exerciseId: row.ex_id,
        exerciseName: row.ex_name,
        startedAt: row.started_at,
        at: row.started_at,
        topWeight: 0,
        best1RM: 0,
        volume: 0,
        maxReps: 0,
      };
      byKey.set(key, performance);
    }

    performance.volume += setVolume(set, exercise, row.session_body_weight);
    if (set.weight != null && set.weight > performance.topWeight) performance.topWeight = set.weight;
    if (set.reps != null && set.reps > performance.maxReps) performance.maxReps = set.reps;

    const oneRM = estimate1RM(set.weight, set.reps);
    if (oneRM != null && oneRM > performance.best1RM) performance.best1RM = oneRM;

    if (set.completedAt != null && set.completedAt > performance.at) {
      performance.at = set.completedAt;
    }
  }

  return [...byKey.values()].sort((a, b) => a.startedAt - b.startedAt || a.at - b.at);
}

/* ───────────────────────────── 총합 / 순위 ─────────────────────────────── */

export async function getLifetimeTotals(): Promise<{
  sessions: number;
  volume: number;
  sets: number;
  reps: number;
  durationSec: number;
  firstSessionAt: number | null;
}> {
  const row = await first<{
    sessions: number;
    volume: number;
    sets: number;
    reps: number;
    duration_sec: number;
    first_at: number | null;
  }>(
    `SELECT
       COUNT(*)                          AS sessions,
       COALESCE(SUM(total_volume), 0)    AS volume,
       COALESCE(SUM(total_sets), 0)      AS sets,
       COALESCE(SUM(total_reps), 0)      AS reps,
       COALESCE(SUM(duration_sec), 0)    AS duration_sec,
       MIN(started_at)                   AS first_at
     FROM sessions
     WHERE ${DONE_SESSION}`,
    [currentUserId()],
  );

  return {
    sessions: row?.sessions ?? 0,
    volume: row?.volume ?? 0,
    sets: row?.sets ?? 0,
    reps: row?.reps ?? 0,
    durationSec: row?.duration_sec ?? 0,
    firstSessionAt: row?.first_at ?? null,
  };
}

export async function listTopExercises(limit = 10): Promise<
  { exerciseId: string; exerciseName: string; sessions: number; volume: number; sets: number }[]
> {
  const take = Math.max(1, limit);

  // 세션 수/세트 수는 SQL 로 세고, 볼륨만 상위 목록에 대해 세트를 읽어 계산한다.
  const rows = await all<{
    exercise_id: string;
    exercise_name: string;
    sessions: number;
    sets: number;
  }>(
    `SELECT
       e.id                                   AS exercise_id,
       e.name                                 AS exercise_name,
       COUNT(DISTINCT s.id)                   AS sessions,
       SUM(CASE WHEN ss.id IS NULL THEN 0 ELSE 1 END) AS sets
     FROM sessions s
     JOIN session_exercises se ON se.session_id = s.id AND se.deleted_at IS NULL
     JOIN exercises e ON e.id = se.exercise_id
     LEFT JOIN session_sets ss ON ss.session_exercise_id = se.id
       AND ss.deleted_at IS NULL AND ss.done = 1 AND ss.set_type <> 'warmup'
     WHERE s.user_id = ? AND s.status = 'done' AND s.deleted_at IS NULL
     GROUP BY e.id, e.name
     ORDER BY sessions DESC, sets DESC, e.name ASC
     LIMIT ?`,
    [currentUserId(), take],
  );
  if (rows.length === 0) return [];

  const volumeByExercise = await sumVolumeByExercise(rows.map((row) => row.exercise_id));

  return rows.map((row) => ({
    exerciseId: row.exercise_id,
    exerciseName: row.exercise_name,
    sessions: row.sessions,
    volume: volumeByExercise.get(row.exercise_id) ?? 0,
    sets: row.sets,
  }));
}

async function sumVolumeByExercise(exerciseIds: string[]): Promise<Map<string, number>> {
  const totals = new Map<string, number>();
  if (exerciseIds.length === 0) return totals;

  const placeholders = exerciseIds.map(() => '?').join(', ');
  const rows = await queryVolumeSets(`AND e.id IN (${placeholders})`, exerciseIds);
  const cache = new Map<string, Exercise>();

  for (const row of rows) {
    const exercise = cachedExercise(cache, row);
    const set = mapSet(row);
    if (!countsForVolume(set)) continue;
    totals.set(
      row.ex_id,
      (totals.get(row.ex_id) ?? 0) + setVolume(set, exercise, row.session_body_weight),
    );
  }
  return totals;
}
