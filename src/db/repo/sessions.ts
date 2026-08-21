/**
 * 세션(운동 기록) repo. 앱의 심장.
 *
 * 진행 화면은 `@/store/session` 을 통해서만 이 파일을 부른다. 규칙이 몇 개 있다.
 * - 상세 조회(`getSessionDetail`/`getActiveSession`)는 세션·운동·세트를 **쿼리 3번**으로 가져와
 *   JS 에서 조립한다. 운동마다 세트를 따로 읽으면 N+1 이 되어 입력이 버벅인다.
 * - 집계(total_volume/total_sets/total_reps)는 항상 `@/lib/strength` 함수로 계산한다.
 *   화면이 보여주는 숫자와 저장된 숫자가 어긋나면 안 된다.
 * - 진행 중(`status = 'active'`) 세션은 서버에 올리지 않는다. 그래서 버릴 때(`discardSession`)와
 *   완료 시 남은 빈 세트 정리는 tombstone 이 아니라 하드 삭제다.
 * - 삭제된 운동(exercises.deleted_at)을 참조하는 세션 기록은 **그대로 보인다**. 과거 기록에서
 *   운동이 사라지면 볼륨이 소급 변경되므로, 여기서는 exercises 를 deleted_at 조건 없이 JOIN 한다.
 */
import { upsertBodyLog } from '@/db/repo/body';
import { currentUserId } from '@/db/repo/user';
import {
  all,
  buildInsert,
  buildUpdate,
  first,
  fromBool,
  nowMs,
  parseJsonArray,
  run,
  toBool,
  tx,
  type SQLParam,
} from '@/db/sql';
import { dateKey } from '@/lib/date';
import { parseTargetReps } from '@/lib/format';
import { newId } from '@/lib/id';
import { MUSCLE_GROUP_ORDER, groupOf } from '@/lib/labels';
import { countsForVolume, effectiveSets, setVolume, totalReps } from '@/lib/strength';
import type {
  BodyPart,
  Equipment,
  Exercise,
  MuscleGroup,
  Session,
  SessionDetail,
  SessionExercise,
  SessionExerciseDetail,
  SessionSet,
  SessionStatus,
  SetType,
  TrackType,
} from '@/types/models';

export type SessionListItem = Session & { exerciseCount: number; groups: MuscleGroup[] };

/* ─────────────────────────────── 기본값 ─────────────────────────────────── */

const DEFAULT_LIST_LIMIT = 50;

/** 루틴 항목의 targetSets 가 이상한 값이어도 세트 템플릿이 폭주하지 않도록 두는 상한. */
const MAX_TEMPLATE_SETS = 20;

/**
 * 부위별 기본 휴식 시간(초). 루틴 없이 운동을 추가했을 때 쓴다.
 * 큰 근육을 쓰는 복합 운동은 길게, 팔/코어는 짧게. 유산소는 세트 간 휴식 개념이 없어 0.
 */
const REST_SEC_BY_GROUP: Record<MuscleGroup, number> = {
  leg: 150,
  back: 150,
  chest: 120,
  shoulder: 120,
  arm: 60,
  core: 60,
  cardio: 0,
  etc: 90,
};

/** 볼륨/세트/횟수 집계에 영향을 주는 세트 필드. 이 값이 바뀌면 세션 집계를 다시 계산한다. */
const TOTALS_FIELDS: readonly (keyof SessionSet)[] = [
  'weight',
  'reps',
  'durationSec',
  'done',
  'setType',
];

/* ───────────────────────────── 컬럼 목록 ────────────────────────────────── */

const SESSION_COLS =
  'id, user_id, routine_id, name, started_at, ended_at, duration_sec, memo, feeling, ' +
  'body_weight, total_volume, total_sets, total_reps, status, updated_at, deleted_at, dirty';

const SET_COLS =
  'id, user_id, session_exercise_id, set_no, set_type, weight, reps, duration_sec, ' +
  'distance_m, kcal, rpe, done, completed_at, updated_at, deleted_at, dirty';

/** JOIN 쿼리에서 쓰는 접두사 붙은 목록. session_sets 는 se/e 와 컬럼명이 겹친다. */
const SET_SELECT =
  'ss.id, ss.user_id, ss.session_exercise_id, ss.set_no, ss.set_type, ss.weight, ss.reps, ' +
  'ss.duration_sec, ss.distance_m, ss.kcal, ss.rpe, ss.done, ss.completed_at, ' +
  'ss.updated_at, ss.deleted_at, ss.dirty';

const SEX_SELECT =
  'se.id, se.user_id, se.session_id, se.exercise_id, se.sort_order, se.memo, se.rest_sec, ' +
  'se.superset_group, se.updated_at, se.deleted_at, se.dirty';

const EXERCISE_SELECT =
  'e.id AS ex_id, e.user_id AS ex_user_id, e.name AS ex_name, e.name_en AS ex_name_en, ' +
  'e.body_part AS ex_body_part, e.secondary AS ex_secondary, e.equipment AS ex_equipment, ' +
  'e.track_type AS ex_track_type, e.bodyweight_factor AS ex_bodyweight_factor, ' +
  'e.is_custom AS ex_is_custom, e.is_favorite AS ex_is_favorite, ' +
  'e.instructions AS ex_instructions, e.sort_order AS ex_sort_order, ' +
  'e.updated_at AS ex_updated_at, e.deleted_at AS ex_deleted_at, e.dirty AS ex_dirty';

/* ───────────────────────────── 행 타입 ──────────────────────────────────── */

type SessionRow = {
  id: string;
  user_id: string;
  routine_id: string | null;
  name: string;
  started_at: number;
  ended_at: number | null;
  duration_sec: number;
  memo: string | null;
  feeling: number | null;
  body_weight: number | null;
  total_volume: number;
  total_sets: number;
  total_reps: number;
  status: SessionStatus;
  updated_at: number;
  deleted_at: number | null;
  dirty: number;
};

type SexRow = {
  id: string;
  user_id: string;
  session_id: string;
  exercise_id: string;
  sort_order: number;
  memo: string | null;
  rest_sec: number;
  superset_group: number | null;
  updated_at: number;
  deleted_at: number | null;
  dirty: number;
};

type SetRow = {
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
};

/** JOIN 한 exercises 컬럼. 세션 테이블들과 겹치지 않도록 ex_ 를 붙인다. */
type ExerciseJoinRow = {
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
};

/* ───────────────────────────── 행 → 모델 변환 ──────────────────────────── */

function mapSession(r: SessionRow): Session {
  return {
    id: r.id,
    userId: r.user_id,
    routineId: r.routine_id,
    name: r.name,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    durationSec: r.duration_sec,
    memo: r.memo,
    feeling: r.feeling,
    bodyWeight: r.body_weight,
    totalVolume: r.total_volume,
    totalSets: r.total_sets,
    totalReps: r.total_reps,
    status: r.status,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
    dirty: toBool(r.dirty),
  };
}

function mapSex(r: SexRow): SessionExercise {
  return {
    id: r.id,
    userId: r.user_id,
    sessionId: r.session_id,
    exerciseId: r.exercise_id,
    sortOrder: r.sort_order,
    memo: r.memo,
    restSec: r.rest_sec,
    supersetGroup: r.superset_group,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
    dirty: toBool(r.dirty),
  };
}

function mapSet(r: SetRow): SessionSet {
  return {
    id: r.id,
    userId: r.user_id,
    sessionExerciseId: r.session_exercise_id,
    setNo: r.set_no,
    setType: r.set_type,
    weight: r.weight,
    reps: r.reps,
    durationSec: r.duration_sec,
    distanceM: r.distance_m,
    kcal: r.kcal,
    rpe: r.rpe,
    done: toBool(r.done),
    completedAt: r.completed_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
    dirty: toBool(r.dirty),
  };
}

function mapJoinedExercise(r: ExerciseJoinRow): Exercise {
  return {
    id: r.ex_id,
    userId: r.ex_user_id,
    name: r.ex_name,
    nameEn: r.ex_name_en,
    bodyPart: r.ex_body_part,
    secondary: parseJsonArray<BodyPart>(r.ex_secondary),
    equipment: r.ex_equipment,
    trackType: r.ex_track_type,
    bodyweightFactor: r.ex_bodyweight_factor,
    isCustom: toBool(r.ex_is_custom),
    isFavorite: toBool(r.ex_is_favorite),
    instructions: r.ex_instructions,
    sortOrder: r.ex_sort_order,
    updatedAt: r.ex_updated_at,
    deletedAt: r.ex_deleted_at,
    dirty: toBool(r.ex_dirty),
  };
}

/* ───────────────────────────── 모델 → 행 변환 ──────────────────────────── */

function sessionInsert(s: Session) {
  return buildInsert('sessions', {
    id: s.id,
    user_id: s.userId,
    routine_id: s.routineId,
    name: s.name,
    started_at: s.startedAt,
    ended_at: s.endedAt,
    duration_sec: s.durationSec,
    memo: s.memo,
    feeling: s.feeling,
    body_weight: s.bodyWeight,
    total_volume: s.totalVolume,
    total_sets: s.totalSets,
    total_reps: s.totalReps,
    status: s.status,
    updated_at: s.updatedAt,
    deleted_at: s.deletedAt,
    dirty: fromBool(s.dirty),
  });
}

function sexInsert(x: SessionExercise) {
  return buildInsert('session_exercises', {
    id: x.id,
    user_id: x.userId,
    session_id: x.sessionId,
    exercise_id: x.exerciseId,
    sort_order: x.sortOrder,
    memo: x.memo,
    rest_sec: x.restSec,
    superset_group: x.supersetGroup,
    updated_at: x.updatedAt,
    deleted_at: x.deletedAt,
    dirty: fromBool(x.dirty),
  });
}

function setInsert(s: SessionSet) {
  return buildInsert('session_sets', {
    id: s.id,
    user_id: s.userId,
    session_exercise_id: s.sessionExerciseId,
    set_no: s.setNo,
    set_type: s.setType,
    weight: s.weight,
    reps: s.reps,
    duration_sec: s.durationSec,
    distance_m: s.distanceM,
    kcal: s.kcal,
    rpe: s.rpe,
    done: fromBool(s.done),
    completed_at: s.completedAt,
    updated_at: s.updatedAt,
    deleted_at: s.deletedAt,
    dirty: fromBool(s.dirty),
  });
}

/** patch 값을 SQLite 가 받는 스칼라로 좁힌다. */
function sqlValue(v: unknown): SQLParam {
  if (v === null || v === undefined) return null;
  if (typeof v === 'boolean') return fromBool(v);
  if (typeof v === 'number' || typeof v === 'string') return v;
  return JSON.stringify(v);
}

/** camelCase patch 를 화이트리스트에 있는 컬럼만 골라 snake_case 로 바꾼다. */
function toColumns<T extends object>(
  patch: Partial<T>,
  columnMap: Partial<Record<keyof T, string>>,
): Record<string, SQLParam> {
  const data: Record<string, SQLParam> = {};
  for (const key of Object.keys(patch) as (keyof T)[]) {
    const column = columnMap[key];
    if (!column) continue; // id/동기화 메타 컬럼은 여기서 건드리지 않는다.
    if (patch[key] === undefined) continue;
    data[column] = sqlValue(patch[key]);
  }
  return data;
}

const SESSION_PATCH_COLUMNS: Partial<Record<keyof Session, string>> = {
  routineId: 'routine_id',
  name: 'name',
  startedAt: 'started_at',
  endedAt: 'ended_at',
  durationSec: 'duration_sec',
  memo: 'memo',
  feeling: 'feeling',
  bodyWeight: 'body_weight',
  totalVolume: 'total_volume',
  totalSets: 'total_sets',
  totalReps: 'total_reps',
  status: 'status',
};

const SEX_PATCH_COLUMNS: Partial<Record<keyof SessionExercise, string>> = {
  sessionId: 'session_id',
  exerciseId: 'exercise_id',
  sortOrder: 'sort_order',
  memo: 'memo',
  restSec: 'rest_sec',
  supersetGroup: 'superset_group',
};

const SET_PATCH_COLUMNS: Partial<Record<keyof SessionSet, string>> = {
  sessionExerciseId: 'session_exercise_id',
  setNo: 'set_no',
  setType: 'set_type',
  weight: 'weight',
  reps: 'reps',
  durationSec: 'duration_sec',
  distanceM: 'distance_m',
  kcal: 'kcal',
  rpe: 'rpe',
  done: 'done',
  completedAt: 'completed_at',
};

/* ───────────────────────────── 공통 헬퍼 ────────────────────────────────── */

/** `undefined` 는 "값 없음"으로 보고 기본값을 쓴다(null 은 "비워라"라는 뜻이므로 살린다). */
function pick<T>(given: T | undefined, fallback: T): T {
  return given === undefined ? fallback : given;
}

function clampInt(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, Math.round(v)));
}

/** 볼륨 누적에서 생기는 부동소수 잡음(0.30000000000000004)을 잘라낸다. */
function roundVolume(v: number): number {
  return Math.round(v * 100) / 100;
}

/** 루틴도 이름도 없이 시작했을 때 붙는 시간대별 기본 이름. */
function defaultSessionName(at: number): string {
  const hour = new Date(at).getHours();
  if (hour < 5) return '심야 운동';
  if (hour < 11) return '아침 운동';
  if (hour < 17) return '점심 운동';
  if (hour < 22) return '저녁 운동';
  return '심야 운동';
}

/** 세션 시작 시 체중 기본값. body repo 를 거치지 않고 직접 읽는다(조회에 쓰기를 섞지 않기 위해). */
async function latestBodyWeight(userId: string): Promise<number | null> {
  const row = await first<{ weight: number | null }>(
    `SELECT weight FROM body_logs
     WHERE user_id = ? AND weight IS NOT NULL AND deleted_at IS NULL
     ORDER BY date DESC LIMIT 1`,
    [userId],
  );
  return row?.weight ?? null;
}

/** 세트 id 로 소속 세션을 찾는다(집계 재계산 대상 판별용). */
async function sessionOfSet(setId: string): Promise<{ sessionId: string; done: boolean } | null> {
  const row = await first<{ session_id: string; done: number }>(
    `SELECT se.session_id AS session_id, ss.done AS done
     FROM session_sets ss
     JOIN session_exercises se ON se.id = ss.session_exercise_id
     WHERE ss.id = ? AND ss.deleted_at IS NULL`,
    [setId],
  );
  if (!row) return null;
  return { sessionId: row.session_id, done: toBool(row.done) };
}

/** 세션에 운동을 붙일 때 쓸 다음 sort_order. */
async function sexTailOrder(sessionId: string): Promise<number> {
  const row = await first<{ mx: number | null }>(
    `SELECT MAX(sort_order) AS mx FROM session_exercises
     WHERE session_id = ? AND deleted_at IS NULL`,
    [sessionId],
  );
  return (row?.mx ?? -1) + 1;
}

/* ─────────────────── 직전 기록에서 무게/횟수 미리 채우기 ─────────────────── */

type PrefillSet = { weight: number | null; reps: number | null; durationSec: number | null };

/**
 * 운동별 "직전에 완료한 세션"의 세트를 세트 번호로 색인해 돌려준다.
 *
 * 첫 쿼리는 SQLite 의 min/max 특례(집계에 MAX 가 있으면 bare column 은 그 최대 행의 값이 온다)를
 * 이용해 운동별 최신 session_exercise 를 한 번에 고른다. 세션마다 따로 찾으면 N+1 이 된다.
 */
async function previousSetsByExercise(
  exerciseIds: string[],
  userId: string,
  excludeSessionId: string,
): Promise<Map<string, Map<number, PrefillSet>>> {
  const result = new Map<string, Map<number, PrefillSet>>();
  const unique = [...new Set(exerciseIds)];
  if (unique.length === 0) return result;

  const placeholders = unique.map(() => '?').join(', ');
  const latest = await all<{ exercise_id: string; sex_id: string }>(
    `SELECT se.exercise_id AS exercise_id, se.id AS sex_id, MAX(s.started_at) AS started_at
     FROM session_exercises se
     JOIN sessions s ON s.id = se.session_id
     WHERE se.exercise_id IN (${placeholders}) AND se.deleted_at IS NULL
       AND s.user_id = ? AND s.status = 'done' AND s.deleted_at IS NULL AND s.id <> ?
     GROUP BY se.exercise_id`,
    [...unique, userId, excludeSessionId],
  );
  if (latest.length === 0) return result;

  const exerciseBySex = new Map(latest.map((r) => [r.sex_id, r.exercise_id]));
  const sexIds = [...exerciseBySex.keys()];
  const setPlaceholders = sexIds.map(() => '?').join(', ');
  const rows = await all<{
    session_exercise_id: string;
    set_no: number;
    weight: number | null;
    reps: number | null;
    duration_sec: number | null;
  }>(
    `SELECT session_exercise_id, set_no, weight, reps, duration_sec
     FROM session_sets
     WHERE session_exercise_id IN (${setPlaceholders}) AND deleted_at IS NULL AND done = 1
     ORDER BY set_no`,
    sexIds,
  );

  for (const row of rows) {
    const exerciseId = exerciseBySex.get(row.session_exercise_id);
    if (exerciseId === undefined) continue;
    let bySetNo = result.get(exerciseId);
    if (!bySetNo) {
      bySetNo = new Map<number, PrefillSet>();
      result.set(exerciseId, bySetNo);
    }
    // 같은 세션에 같은 운동이 두 번 들어간 경우 앞선 세트 번호 값을 유지한다.
    if (!bySetNo.has(row.set_no)) {
      bySetNo.set(row.set_no, {
        weight: row.weight,
        reps: row.reps,
        durationSec: row.duration_sec,
      });
    }
  }
  return result;
}

/** 직전 기록의 첫 세트(가장 작은 세트 번호). 세트가 하나도 없는 운동에 붙일 기본값. */
function firstPrefill(bySetNo: Map<number, PrefillSet> | undefined): PrefillSet | null {
  if (!bySetNo || bySetNo.size === 0) return null;
  let lowest: number | null = null;
  for (const setNo of bySetNo.keys()) {
    if (lowest === null || setNo < lowest) lowest = setNo;
  }
  return lowest === null ? null : (bySetNo.get(lowest) ?? null);
}

const EMPTY_PREFILL: PrefillSet = { weight: null, reps: null, durationSec: null };

/* ─────────────────────────────── 상세 조회 ─────────────────────────────── */

const DETAIL_EXERCISES_SQL = `
  SELECT ${SEX_SELECT}, ${EXERCISE_SELECT}
  FROM session_exercises se
  JOIN exercises e ON e.id = se.exercise_id
  WHERE se.session_id = ? AND se.deleted_at IS NULL
  ORDER BY se.sort_order, se.updated_at
`;

const DETAIL_SETS_SQL = `
  SELECT ${SET_SELECT}
  FROM session_sets ss
  JOIN session_exercises se ON se.id = ss.session_exercise_id
  WHERE se.session_id = ? AND se.deleted_at IS NULL AND ss.deleted_at IS NULL
  ORDER BY ss.set_no, ss.updated_at
`;

/**
 * 세션 하나를 쿼리 3번(세션 / 운동+운동정보 / 세트)으로 읽어 조립한다.
 * @param predicate sessions 에 붙일 WHERE 절
 * @param tail ORDER BY/LIMIT 같은 꼬리 절
 */
async function loadDetail(
  predicate: string,
  params: SQLParam[],
  tail = '',
): Promise<SessionDetail | null> {
  const sessionRow = await first<SessionRow>(
    `SELECT ${SESSION_COLS} FROM sessions WHERE ${predicate} ${tail}`,
    params,
  );
  if (!sessionRow) return null;

  const sexRows = await all<SexRow & ExerciseJoinRow>(DETAIL_EXERCISES_SQL, [sessionRow.id]);
  const setRows = await all<SetRow>(DETAIL_SETS_SQL, [sessionRow.id]);

  const exercises: SessionExerciseDetail[] = sexRows.map((row) => ({
    ...mapSex(row),
    exercise: mapJoinedExercise(row),
    sets: [],
  }));

  const bySexId = new Map(exercises.map((x) => [x.id, x]));
  for (const row of setRows) {
    // 쿼리가 set_no 순이므로 push 만으로 세트 순서가 맞는다.
    bySexId.get(row.session_exercise_id)?.sets.push(mapSet(row));
  }

  return { ...mapSession(sessionRow), exercises };
}

/** 진행 중(status 가 'active') 세션. 앱 재시작 후 복구용. */
export async function getActiveSession(): Promise<SessionDetail | null> {
  return loadDetail(
    `user_id = ? AND status = 'active' AND deleted_at IS NULL`,
    [currentUserId()],
    'ORDER BY started_at DESC LIMIT 1',
  );
}

export async function getSessionDetail(id: string): Promise<SessionDetail | null> {
  return loadDetail('id = ? AND user_id = ? AND deleted_at IS NULL', [id, currentUserId()]);
}

/* ─────────────────────────────── 세션 시작 ─────────────────────────────── */

type RoutinePlanRow = {
  exercise_id: string;
  target_sets: number;
  target_reps: string | null;
  target_weight: number | null;
  rest_sec: number;
  memo: string | null;
  superset_group: number | null;
};

/** 삭제된 운동을 가리키는 항목은 수행할 수 없으므로 INNER JOIN 으로 걸러낸다. */
const ROUTINE_PLAN_SQL = `
  SELECT ri.exercise_id, ri.target_sets, ri.target_reps, ri.target_weight, ri.rest_sec,
         ri.memo, ri.superset_group
  FROM routine_items ri
  JOIN exercises e ON e.id = ri.exercise_id AND e.deleted_at IS NULL
  WHERE ri.routine_id = ? AND ri.deleted_at IS NULL
  ORDER BY ri.sort_order, ri.updated_at
`;

/** 루틴에서 시작하면 루틴 항목이 세트 템플릿(targetSets 개의 미완료 세트)까지 채워진 상태로 복제된다. */
export async function startSession(input: {
  routineId?: string | null;
  name?: string;
}): Promise<SessionDetail> {
  const userId = currentUserId();

  // 중복 시작 방지: 진행 중 세션이 있으면 새로 만들지 않고 그것을 돌려준다.
  const active = await getActiveSession();
  if (active) return active;

  const routineId = input.routineId ?? null;
  const routine = routineId
    ? await first<{ name: string }>(
        'SELECT name FROM routines WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
        [routineId, userId],
      )
    : null;
  if (routineId !== null && !routine) throw new Error('루틴을 찾을 수 없습니다.');

  const items = routineId === null ? [] : await all<RoutinePlanRow>(ROUTINE_PLAN_SQL, [routineId]);

  const now = nowMs();
  const sessionId = newId();
  const prev = await previousSetsByExercise(
    items.map((i) => i.exercise_id),
    userId,
    sessionId,
  );
  const bodyWeight = await latestBodyWeight(userId);

  const session: Session = {
    id: sessionId,
    userId,
    routineId,
    name: input.name?.trim() || routine?.name.trim() || defaultSessionName(now),
    startedAt: now,
    endedAt: null,
    durationSec: 0,
    memo: null,
    feeling: null,
    bodyWeight,
    totalVolume: 0,
    totalSets: 0,
    totalReps: 0,
    status: 'active',
    updatedAt: now,
    deletedAt: null,
    dirty: true,
  };

  const exercises: SessionExercise[] = [];
  const sets: SessionSet[] = [];

  items.forEach((item, index) => {
    const sexId = newId();
    exercises.push({
      id: sexId,
      userId,
      sessionId,
      exerciseId: item.exercise_id,
      sortOrder: index,
      memo: item.memo,
      restSec: item.rest_sec,
      supersetGroup: item.superset_group,
      updatedAt: now,
      deletedAt: null,
      dirty: true,
    });

    const bySetNo = prev.get(item.exercise_id);
    const targetReps = parseTargetReps(item.target_reps);
    const count = clampInt(item.target_sets, 1, MAX_TEMPLATE_SETS);

    for (let i = 0; i < count; i += 1) {
      const setNo = i + 1;
      const source = bySetNo?.get(setNo);
      sets.push({
        id: newId(),
        userId,
        sessionExerciseId: sexId,
        setNo,
        setType: 'normal',
        // 직전 세션의 같은 세트 → 루틴 목표값 → 빈 값 순으로 채운다.
        weight: source?.weight ?? item.target_weight ?? null,
        reps: source?.reps ?? targetReps ?? null,
        durationSec: source?.durationSec ?? null,
        distanceM: null,
        kcal: null,
        rpe: null,
        done: false,
        completedAt: null,
        updatedAt: now,
        deletedAt: null,
        dirty: true,
      });
    }
  });

  await tx(async () => {
    const head = sessionInsert(session);
    await run(head.sql, head.params);
    for (const exercise of exercises) {
      const q = sexInsert(exercise);
      await run(q.sql, q.params);
    }
    for (const set of sets) {
      const q = setInsert(set);
      await run(q.sql, q.params);
    }
  });

  const detail = await getSessionDetail(sessionId);
  if (!detail) throw new Error('세션을 만들지 못했습니다.');
  return detail;
}

/* ─────────────────────────────── 세션 쓰기 ─────────────────────────────── */

export async function updateSession(id: string, patch: Partial<Session>): Promise<void> {
  const data = toColumns(patch, SESSION_PATCH_COLUMNS);
  if (Object.keys(data).length === 0) return;
  const { sql, params } = buildUpdate('sessions', id, data);
  await run(sql, params);
  // 체중이 바뀌면 맨몸 운동 볼륨이 달라지므로 집계를 다시 맞춘다.
  if (patch.bodyWeight !== undefined) await recalcSession(id);
}

/** 완료 처리: endedAt/durationSec/집계값 확정, status 를 'done' 으로, 루틴 lastPerformedAt 갱신. */
export async function finishSession(
  id: string,
  input?: {
    memo?: string | null;
    feeling?: number | null;
    bodyWeight?: number | null;
    durationSec?: number;
  },
): Promise<Session> {
  const userId = currentUserId();
  const row = await first<SessionRow>(
    `SELECT ${SESSION_COLS} FROM sessions WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
    [id, userId],
  );
  if (!row) throw new Error('세션을 찾을 수 없습니다.');

  const endedAt = nowMs();
  // 인자로 온 durationSec 은 일시정지 구간이 빠진 값이다. 없으면 시작~종료 실측으로 채운다.
  const durationSec =
    input?.durationSec === undefined
      ? Math.max(0, Math.round((endedAt - row.started_at) / 1000))
      : Math.max(0, Math.round(input.durationSec));

  const data: Record<string, SQLParam> = {
    ended_at: endedAt,
    duration_sec: durationSec,
    status: 'done',
  };
  if (input?.memo !== undefined) data.memo = input.memo;
  if (input?.feeling !== undefined) data.feeling = input.feeling;
  if (input?.bodyWeight !== undefined) data.body_weight = input.bodyWeight;

  await tx(async () => {
    // 완료하지 않은 세트는 기록에 남기지 않는다. 서버에 올라간 적이 없으므로 하드 삭제.
    await run(
      `DELETE FROM session_sets
       WHERE done = 0 AND deleted_at IS NULL
         AND session_exercise_id IN (SELECT id FROM session_exercises WHERE session_id = ?)`,
      [id],
    );
    // 그 결과 세트가 하나도 남지 않은 운동도 같이 지운다(빈 운동 카드가 기록에 남지 않도록).
    await run(
      `DELETE FROM session_exercises
       WHERE session_id = ? AND deleted_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM session_sets ss
           WHERE ss.session_exercise_id = session_exercises.id AND ss.deleted_at IS NULL
         )`,
      [id],
    );
    const q = buildUpdate('sessions', id, data);
    await run(q.sql, q.params);
    if (row.routine_id !== null) {
      await run(
        `UPDATE routines SET last_performed_at = ?, updated_at = ?, dirty = 1
         WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
        [endedAt, endedAt, row.routine_id, userId],
      );
    }
  });

  // 정리 후의 세트만으로 집계를 확정한다(체중 반영도 이 시점 값 기준).
  await recalcSession(id);

  // 완료 시트에서 체중을 입력했으면 그날 신체 기록에도 남긴다. 그러지 않으면 홈의 '최근 체중'과
  // 체중 추이 그래프에 안 나타나서 "입력했는데 어디 갔지?" 가 된다.
  // 실패해도 운동 저장 자체는 성공이어야 하므로 예외를 삼킨다.
  if (input?.bodyWeight != null && input.bodyWeight > 0) {
    try {
      await upsertBodyLog({ date: dateKey(endedAt), weight: input.bodyWeight });
    } catch {
      /* 신체 기록 저장 실패는 운동 저장을 막지 않는다. */
    }
  }

  const saved = await first<SessionRow>(
    `SELECT ${SESSION_COLS} FROM sessions WHERE id = ?`,
    [id],
  );
  if (!saved) throw new Error('세션을 찾을 수 없습니다.');
  return mapSession(saved);
}

/** 진행 중 세션을 통째로 버린다(하드 삭제, 동기화 대상 아님). */
export async function discardSession(id: string): Promise<void> {
  const userId = currentUserId();
  const row = await first<{ status: SessionStatus }>(
    'SELECT status FROM sessions WHERE id = ? AND user_id = ?',
    [id, userId],
  );
  if (!row) return;
  // 이미 완료된 세션은 서버에 올라갔을 수 있다. 하드 삭제하면 다른 기기에서 되살아나므로 tombstone 으로.
  if (row.status !== 'active') {
    await deleteSession(id);
    return;
  }

  await tx(async () => {
    await run(
      `DELETE FROM session_sets
       WHERE session_exercise_id IN (SELECT id FROM session_exercises WHERE session_id = ?)`,
      [id],
    );
    await run('DELETE FROM session_exercises WHERE session_id = ?', [id]);
    await run('DELETE FROM sessions WHERE id = ? AND user_id = ?', [id, userId]);
  });
}

/** 완료된 세션 삭제(tombstone). */
export async function deleteSession(id: string): Promise<void> {
  const userId = currentUserId();
  const now = nowMs();
  await tx(async () => {
    await run(
      `UPDATE session_sets SET deleted_at = ?, updated_at = ?, dirty = 1
       WHERE deleted_at IS NULL
         AND session_exercise_id IN (SELECT id FROM session_exercises WHERE session_id = ?)`,
      [now, now, id],
    );
    await run(
      `UPDATE session_exercises SET deleted_at = ?, updated_at = ?, dirty = 1
       WHERE session_id = ? AND deleted_at IS NULL`,
      [now, now, id],
    );
    await run(
      `UPDATE sessions SET deleted_at = ?, updated_at = ?, dirty = 1
       WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
      [now, now, id, userId],
    );
  });
}

/* ───────────────────────────── 세션 운동 ────────────────────────────────── */

/**
 * 세션 뒤에 운동들을 붙인다. 새로 붙는 운동은 **직전 기록의 첫 세트로 채운 세트 1개**를 갖는다.
 * 세트가 0개면 화면에 입력할 칸이 없어 사용자가 한 번 더 눌러야 하고, 채우지 않고 끝내면
 * `finishSession` 이 알아서 지운다.
 */
async function appendExercises(sessionId: string, exerciseIds: string[]): Promise<string[]> {
  if (exerciseIds.length === 0) return [];
  const userId = currentUserId();

  const session = await first<{ id: string }>(
    'SELECT id FROM sessions WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [sessionId, userId],
  );
  if (!session) throw new Error('세션을 찾을 수 없습니다.');

  const unique = [...new Set(exerciseIds)];
  const placeholders = unique.map(() => '?').join(', ');
  const partRows = await all<{ id: string; body_part: BodyPart }>(
    `SELECT id, body_part FROM exercises WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
    unique,
  );
  const parts = new Map(partRows.map((r) => [r.id, r.body_part]));

  const prev = await previousSetsByExercise(exerciseIds, userId, sessionId);
  const tail = await sexTailOrder(sessionId);
  const now = nowMs();

  const exercises: SessionExercise[] = [];
  const sets: SessionSet[] = [];

  for (const exerciseId of exerciseIds) {
    const part = parts.get(exerciseId);
    if (part === undefined) continue; // 삭제된 운동은 건너뛴다.
    const sexId = newId();
    exercises.push({
      id: sexId,
      userId,
      sessionId,
      exerciseId,
      sortOrder: tail + exercises.length,
      memo: null,
      restSec: REST_SEC_BY_GROUP[groupOf(part)],
      supersetGroup: null,
      updatedAt: now,
      deletedAt: null,
      dirty: true,
    });

    const source = firstPrefill(prev.get(exerciseId)) ?? EMPTY_PREFILL;
    sets.push({
      id: newId(),
      userId,
      sessionExerciseId: sexId,
      setNo: 1,
      setType: 'normal',
      weight: source.weight,
      reps: source.reps,
      durationSec: source.durationSec,
      distanceM: null,
      kcal: null,
      rpe: null,
      done: false,
      completedAt: null,
      updatedAt: now,
      deletedAt: null,
      dirty: true,
    });
  }

  if (exercises.length === 0) return [];

  await tx(async () => {
    for (const exercise of exercises) {
      const q = sexInsert(exercise);
      await run(q.sql, q.params);
    }
    for (const set of sets) {
      const q = setInsert(set);
      await run(q.sql, q.params);
    }
  });

  return exercises.map((x) => x.id);
}

/** 반환값은 새로 만든 session_exercise 의 id. */
export async function addSessionExercise(sessionId: string, exerciseId: string): Promise<string> {
  const [id] = await appendExercises(sessionId, [exerciseId]);
  if (!id) throw new Error('운동을 찾을 수 없습니다.');
  return id;
}

export async function addSessionExercises(
  sessionId: string,
  exerciseIds: string[],
): Promise<void> {
  await appendExercises(sessionId, exerciseIds);
}

export async function removeSessionExercise(id: string): Promise<void> {
  const row = await first<{ session_id: string }>(
    'SELECT session_id FROM session_exercises WHERE id = ? AND deleted_at IS NULL',
    [id],
  );
  if (!row) return;
  const now = nowMs();

  await tx(async () => {
    await run(
      `UPDATE session_sets SET deleted_at = ?, updated_at = ?, dirty = 1
       WHERE session_exercise_id = ? AND deleted_at IS NULL`,
      [now, now, id],
    );
    await run(
      `UPDATE session_exercises SET deleted_at = ?, updated_at = ?, dirty = 1
       WHERE id = ? AND deleted_at IS NULL`,
      [now, now, id],
    );
    // 남은 운동의 순서를 0..n-1 로 다시 매긴다(중간에 구멍이 생기면 재정렬이 꼬인다).
    const remaining = await all<{ id: string; sort_order: number }>(
      `SELECT id, sort_order FROM session_exercises
       WHERE session_id = ? AND deleted_at IS NULL
       ORDER BY sort_order, updated_at`,
      [row.session_id],
    );
    for (let i = 0; i < remaining.length; i += 1) {
      const target = remaining[i];
      if (!target || target.sort_order === i) continue;
      await run(
        'UPDATE session_exercises SET sort_order = ?, updated_at = ?, dirty = 1 WHERE id = ?',
        [i, now, target.id],
      );
    }
  });

  await recalcSession(row.session_id);
}

export async function updateSessionExercise(
  id: string,
  patch: Partial<SessionExercise>,
): Promise<void> {
  const data = toColumns(patch, SEX_PATCH_COLUMNS);
  if (Object.keys(data).length === 0) return;
  const { sql, params } = buildUpdate('session_exercises', id, data);
  await run(sql, params);
  // 운동이 바뀌면 trackType(볼륨 계산 방식)도 바뀐다.
  if (patch.exerciseId !== undefined) {
    const row = await first<{ session_id: string }>(
      'SELECT session_id FROM session_exercises WHERE id = ?',
      [id],
    );
    if (row) await recalcSession(row.session_id);
  }
}

export async function reorderSessionExercises(
  sessionId: string,
  orderedIds: string[],
): Promise<void> {
  if (orderedIds.length === 0) return;
  const now = nowMs();
  await tx(async () => {
    for (let i = 0; i < orderedIds.length; i += 1) {
      await run(
        `UPDATE session_exercises SET sort_order = ?, updated_at = ?, dirty = 1
         WHERE id = ? AND session_id = ?`,
        [i, now, orderedIds[i] ?? null, sessionId],
      );
    }
  });
}

/* ─────────────────────────────── 세트 ──────────────────────────────────── */

/** 마지막 세트를 복제해서 새 세트를 붙인다(무게/횟수 승계). */
export async function addSet(
  sessionExerciseId: string,
  init?: Partial<SessionSet>,
): Promise<SessionSet> {
  const userId = currentUserId();
  const sex = await first<{ session_id: string; exercise_id: string }>(
    `SELECT session_id, exercise_id FROM session_exercises
     WHERE id = ? AND deleted_at IS NULL`,
    [sessionExerciseId],
  );
  if (!sex) throw new Error('세션 운동을 찾을 수 없습니다.');

  const last = await first<SetRow>(
    `SELECT ${SET_COLS} FROM session_sets
     WHERE session_exercise_id = ? AND deleted_at IS NULL
     ORDER BY set_no DESC, updated_at DESC LIMIT 1`,
    [sessionExerciseId],
  );

  let base: PrefillSet;
  let setNo: number;
  if (last) {
    // 마지막 세트 승계. setType 은 이어받지 않는다(웜업 뒤에 붙는 세트는 본 세트다).
    base = { weight: last.weight, reps: last.reps, durationSec: last.duration_sec };
    setNo = last.set_no + 1;
  } else {
    const prev = await previousSetsByExercise([sex.exercise_id], userId, sex.session_id);
    base = firstPrefill(prev.get(sex.exercise_id)) ?? EMPTY_PREFILL;
    setNo = 1;
  }

  const now = nowMs();
  const done = pick(init?.done, false);
  const set: SessionSet = {
    id: newId(),
    userId,
    sessionExerciseId,
    setNo: pick(init?.setNo, setNo),
    setType: pick(init?.setType, 'normal'),
    weight: pick(init?.weight, base.weight),
    reps: pick(init?.reps, base.reps),
    durationSec: pick(init?.durationSec, base.durationSec),
    distanceM: pick(init?.distanceM, null),
    kcal: pick(init?.kcal, null),
    rpe: pick(init?.rpe, null),
    done,
    completedAt: pick(init?.completedAt, done ? now : null),
    updatedAt: now,
    deletedAt: null,
    dirty: true,
  };

  const { sql, params } = setInsert(set);
  await run(sql, params);
  // 보통 새 세트는 미완료라 집계가 변하지 않는다. init 으로 완료 상태를 넣은 경우만 다시 계산.
  if (countsForVolume(set) || set.done) await recalcSession(sex.session_id);
  return set;
}

export async function updateSet(id: string, patch: Partial<SessionSet>): Promise<void> {
  const data = toColumns(patch, SET_PATCH_COLUMNS);
  if (Object.keys(data).length === 0) return;

  const meta = await sessionOfSet(id);
  const { sql, params } = buildUpdate('session_sets', id, data);
  await run(sql, params);
  if (!meta) return;

  // 입력 중(미완료 세트)에는 집계가 바뀌지 않는다. 완료된 세트가 걸린 경우만 다시 계산해
  // 매 타이핑마다 전체 세션을 훑지 않도록 한다.
  const touchesTotals = TOTALS_FIELDS.some((field) => patch[field] !== undefined);
  const willBeDone = pick(patch.done, meta.done);
  if (touchesTotals && (meta.done || willBeDone)) await recalcSession(meta.sessionId);
}

/** done 토글 + completedAt 세팅 + 세션 집계 재계산. */
export async function toggleSetDone(id: string, done: boolean): Promise<void> {
  const meta = await sessionOfSet(id);
  if (!meta) return;
  const now = nowMs();
  const { sql, params } = buildUpdate('session_sets', id, {
    done: fromBool(done),
    completed_at: done ? now : null,
  });
  await run(sql, params);
  await recalcSession(meta.sessionId);
}

export async function removeSet(id: string): Promise<void> {
  const row = await first<{ session_id: string; session_exercise_id: string; done: number }>(
    `SELECT se.session_id AS session_id, ss.session_exercise_id AS session_exercise_id,
            ss.done AS done
     FROM session_sets ss
     JOIN session_exercises se ON se.id = ss.session_exercise_id
     WHERE ss.id = ? AND ss.deleted_at IS NULL`,
    [id],
  );
  if (!row) return;
  const now = nowMs();

  await tx(async () => {
    await run(
      'UPDATE session_sets SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?',
      [now, now, id],
    );
    // 세트 번호는 1..n 으로 연속이어야 한다(3세트 중 2번을 지웠는데 1,3 이 남으면 안 된다).
    const remaining = await all<{ id: string; set_no: number }>(
      `SELECT id, set_no FROM session_sets
       WHERE session_exercise_id = ? AND deleted_at IS NULL
       ORDER BY set_no, updated_at`,
      [row.session_exercise_id],
    );
    for (let i = 0; i < remaining.length; i += 1) {
      const target = remaining[i];
      if (!target || target.set_no === i + 1) continue;
      await run('UPDATE session_sets SET set_no = ?, updated_at = ?, dirty = 1 WHERE id = ?', [
        i + 1,
        now,
        target.id,
      ]);
    }
  });

  if (toBool(row.done)) await recalcSession(row.session_id);
}

/* ───────────────────────────── 집계 재계산 ─────────────────────────────── */

const RECALC_SETS_SQL = `
  SELECT ${SET_SELECT}, ${EXERCISE_SELECT}
  FROM session_sets ss
  JOIN session_exercises se ON se.id = ss.session_exercise_id AND se.deleted_at IS NULL
  JOIN exercises e ON e.id = se.exercise_id
  WHERE se.session_id = ? AND ss.deleted_at IS NULL
`;

/** 세션의 total_volume/total_sets/total_reps 를 다시 계산해 저장. */
export async function recalcSession(sessionId: string): Promise<void> {
  const session = await first<{ body_weight: number | null }>(
    'SELECT body_weight FROM sessions WHERE id = ? AND deleted_at IS NULL',
    [sessionId],
  );
  if (!session) return;

  const rows = await all<SetRow & ExerciseJoinRow>(RECALC_SETS_SQL, [sessionId]);

  const cache = new Map<string, Exercise>();
  const sets: SessionSet[] = [];
  let volume = 0;

  for (const row of rows) {
    let exercise = cache.get(row.ex_id);
    if (!exercise) {
      // 같은 운동이 여러 세트에 걸쳐 나오므로 Exercise 객체는 한 번만 만든다.
      exercise = mapJoinedExercise(row);
      cache.set(row.ex_id, exercise);
    }
    const set = mapSet(row);
    sets.push(set);
    volume += setVolume(set, exercise, session.body_weight);
  }

  const { sql, params } = buildUpdate('sessions', sessionId, {
    total_volume: roundVolume(volume),
    total_sets: effectiveSets(sets),
    total_reps: totalReps(sets),
  });
  await run(sql, params);
}

/* ─────────────────────────────── 목록 조회 ─────────────────────────────── */

type ListRow = SessionRow & { se_id: string | null; ex_body_part: BodyPart | null };

/**
 * 목록 한 방 쿼리. 페이지를 CTE 로 먼저 자른 뒤 운동/부위를 LEFT JOIN 한다.
 * (LIMIT 을 JOIN 뒤에 걸면 세션이 아니라 '행' 개수가 잘린다.)
 */
function listSql(innerWhere: string, innerTail: string): string {
  return `
    WITH page AS (
      SELECT ${SESSION_COLS} FROM sessions
      WHERE user_id = ? AND status = 'done' AND deleted_at IS NULL ${innerWhere}
      ORDER BY started_at DESC, id ${innerTail}
    )
    SELECT page.*, se.id AS se_id, e.body_part AS ex_body_part
    FROM page
    LEFT JOIN session_exercises se ON se.session_id = page.id AND se.deleted_at IS NULL
    LEFT JOIN exercises e ON e.id = se.exercise_id
    ORDER BY page.started_at DESC, page.id, se.sort_order
  `;
}

async function queryList(sql: string, params: SQLParam[]): Promise<SessionListItem[]> {
  const rows = await all<ListRow>(sql, params);

  const list: SessionListItem[] = [];
  const index = new Map<
    string,
    { item: SessionListItem; groups: Set<MuscleGroup>; sexIds: Set<string> }
  >();

  for (const row of rows) {
    let entry = index.get(row.id);
    if (!entry) {
      const item: SessionListItem = { ...mapSession(row), exerciseCount: 0, groups: [] };
      entry = { item, groups: new Set<MuscleGroup>(), sexIds: new Set<string>() };
      index.set(row.id, entry);
      list.push(item);
    }
    if (row.se_id === null || entry.sexIds.has(row.se_id)) continue;
    entry.sexIds.add(row.se_id);
    entry.item.exerciseCount += 1;
    if (row.ex_body_part !== null) entry.groups.add(groupOf(row.ex_body_part));
  }

  for (const entry of index.values()) {
    entry.item.groups = MUSCLE_GROUP_ORDER.filter((g) => entry.groups.has(g));
  }
  return list;
}

export async function listSessions(opts?: {
  limit?: number;
  offset?: number;
}): Promise<SessionListItem[]> {
  const limit = Math.max(1, Math.round(opts?.limit ?? DEFAULT_LIST_LIMIT));
  const offset = Math.max(0, Math.round(opts?.offset ?? 0));
  return queryList(listSql('', 'LIMIT ? OFFSET ?'), [currentUserId(), limit, offset]);
}

export async function listSessionsInRange(
  startMs: number,
  endMs: number,
): Promise<SessionListItem[]> {
  return queryList(listSql('AND started_at >= ? AND started_at <= ?', ''), [
    currentUserId(),
    startMs,
    endMs,
  ]);
}

/* ───────────────────────── 이전 기록 비교 ──────────────────────────────── */

/** 같은 운동의 직전 수행 기록. 진행 화면에서 '이전 기록' 비교에 쓴다. */
export async function getPreviousPerformance(
  exerciseId: string,
  beforeSessionId: string,
): Promise<{ sessionId: string; startedAt: number; sets: SessionSet[] } | null> {
  const userId = currentUserId();
  const anchor = await first<{ started_at: number }>(
    'SELECT started_at FROM sessions WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [beforeSessionId, userId],
  );
  if (!anchor) return null;

  // 완료된 세트가 하나라도 있는 세션만 '기록'으로 본다(빈 세션과 비교하면 화면이 비어 보인다).
  const found = await first<{ sex_id: string; session_id: string; started_at: number }>(
    `SELECT se.id AS sex_id, s.id AS session_id, s.started_at AS started_at
     FROM session_exercises se
     JOIN sessions s ON s.id = se.session_id
     WHERE se.exercise_id = ? AND se.deleted_at IS NULL
       AND s.user_id = ? AND s.status = 'done' AND s.deleted_at IS NULL
       AND s.id <> ? AND s.started_at < ?
       AND EXISTS (
         SELECT 1 FROM session_sets ss
         WHERE ss.session_exercise_id = se.id AND ss.deleted_at IS NULL AND ss.done = 1
       )
     ORDER BY s.started_at DESC, se.sort_order
     LIMIT 1`,
    [exerciseId, userId, beforeSessionId, anchor.started_at],
  );
  if (!found) return null;

  const rows = await all<SetRow>(
    `SELECT ${SET_COLS} FROM session_sets
     WHERE session_exercise_id = ? AND deleted_at IS NULL AND done = 1
     ORDER BY set_no`,
    [found.sex_id],
  );

  return {
    sessionId: found.session_id,
    startedAt: found.started_at,
    sets: rows.map(mapSet),
  };
}
