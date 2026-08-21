/**
 * 운동 목록 repo.
 *
 * 목록은 기본 제공 운동(user_id='global')과 내가 만든 운동을 한 테이블에서 함께 읽는다.
 * 정렬은 즐겨찾기 → 커스텀 → sort_order → 이름 순. 한글 이름은 SQLite 기본 BINARY 정렬이
 * 완성형 코드포인트 순서라 그대로 가나다 순이 된다.
 *
 * 기록(PR/이력/1RM 추이)은 `@/lib/strength` 의 기준을 그대로 쓴다: 완료된(done=1) 세트만,
 * 웜업 제외(countsForVolume), 완료된 세션(status='done')만. 세 함수가 같은 조인을 공유해
 * 화면마다 숫자가 어긋나지 않게 했다.
 */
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
  type SQLParam,
} from '@/db/sql';
import { newId } from '@/lib/id';
import { BODY_PART_LABEL, groupOf } from '@/lib/labels';
import { countsForVolume, estimate1RM, setVolume } from '@/lib/strength';
import {
  GLOBAL_OWNER,
  type BodyPart,
  type Equipment,
  type Exercise,
  type ExercisePR,
  type MuscleGroup,
  type SessionSet,
  type SetType,
  type TrackType,
} from '@/types/models';

export type ExerciseFilter = {
  query?: string; // 이름(한/영) 부분 일치
  group?: MuscleGroup | null; // 큰 부위
  equipment?: Equipment | null;
  favoriteOnly?: boolean;
  customOnly?: boolean;
};

export type ExerciseHistoryEntry = {
  sessionId: string;
  startedAt: number;
  sessionName: string;
  sets: {
    setNo: number;
    setType: SetType;
    weight: number | null;
    reps: number | null;
    durationSec: number | null;
    rpe: number | null;
  }[];
  volume: number;
  best1RM: number | null;
  topWeight: number | null;
};

/** 부동소수 누적 오차 때문에 같은 값이 '신기록'으로 잡히는 것을 막는 여유값. */
const EPSILON = 1e-9;

const COLS =
  'id, user_id, name, name_en, body_part, secondary, equipment, track_type, bodyweight_factor, ' +
  'is_custom, is_favorite, instructions, sort_order, updated_at, deleted_at, dirty';

/** 내가 볼 수 있는 운동 = 내 것 + 기본 제공. */
const VISIBLE = 'deleted_at IS NULL AND (user_id = ? OR user_id = ?)';

const ORDER = 'is_favorite DESC, is_custom DESC, sort_order ASC, name ASC';

/** 맨몸 운동의 체중 반영 비율 한계(models.ts 주석 기준). */
const BODYWEIGHT_FACTOR_MAX = 1.2;

type ExerciseRow = {
  id: string;
  user_id: string;
  name: string;
  name_en: string | null;
  body_part: string;
  secondary: string;
  equipment: string;
  track_type: string;
  bodyweight_factor: number | null;
  is_custom: number;
  is_favorite: number;
  instructions: string | null;
  sort_order: number;
  updated_at: number;
  deleted_at: number | null;
  dirty: number;
};

function mapRow(r: ExerciseRow): Exercise {
  return {
    id: r.id,
    userId: r.user_id,
    name: r.name,
    nameEn: r.name_en,
    bodyPart: r.body_part as BodyPart,
    secondary: parseJsonArray<BodyPart>(r.secondary),
    equipment: r.equipment as Equipment,
    trackType: r.track_type as TrackType,
    bodyweightFactor: r.bodyweight_factor,
    isCustom: toBool(r.is_custom),
    isFavorite: toBool(r.is_favorite),
    instructions: r.instructions,
    sortOrder: r.sort_order,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
    dirty: toBool(r.dirty),
  };
}

/** 큰 부위 → 세부 부위 목록. BODY_PART_LABEL 의 키가 BodyPart 전체라서 groupOf 를 뒤집을 수 있다. */
const PARTS_BY_GROUP: Map<MuscleGroup, BodyPart[]> = (() => {
  const map = new Map<MuscleGroup, BodyPart[]>();
  for (const part of Object.keys(BODY_PART_LABEL) as BodyPart[]) {
    const group = groupOf(part);
    const bucket = map.get(group);
    if (bucket) bucket.push(part);
    else map.set(group, [part]);
  }
  return map;
})();

/** 사용자가 입력한 '%' '_' 가 와일드카드로 동작하지 않게 이스케이프한다. */
function likeParam(query: string): string {
  return `%${query.toLowerCase().replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

/* ─────────────────────────────── 조회 ──────────────────────────────────── */

export async function listExercises(filter: ExerciseFilter = {}): Promise<Exercise[]> {
  const conditions = [VISIBLE];
  const params: SQLParam[] = [currentUserId(), GLOBAL_OWNER];

  const query = filter.query?.trim();
  if (query) {
    const like = likeParam(query);
    // 한글 이름과 영어 이름 둘 다 본다. LOWER 는 ASCII 만 바꾸지만 한글은 대소문자가 없어 문제없다.
    conditions.push(`(LOWER(name) LIKE ? ESCAPE '\\' OR LOWER(IFNULL(name_en, '')) LIKE ? ESCAPE '\\')`);
    params.push(like, like);
  }

  if (filter.group) {
    const parts = PARTS_BY_GROUP.get(filter.group) ?? [];
    if (parts.length === 0) return [];
    conditions.push(`body_part IN (${parts.map(() => '?').join(', ')})`);
    params.push(...parts);
  }

  if (filter.equipment) {
    conditions.push('equipment = ?');
    params.push(filter.equipment);
  }

  if (filter.favoriteOnly) conditions.push('is_favorite = 1');
  if (filter.customOnly) conditions.push('is_custom = 1');

  const rows = await all<ExerciseRow>(
    `SELECT ${COLS} FROM exercises WHERE ${conditions.join(' AND ')} ORDER BY ${ORDER}`,
    params,
  );
  return rows.map(mapRow);
}

export async function getExercise(id: string): Promise<Exercise | null> {
  const row = await first<ExerciseRow>(
    `SELECT ${COLS} FROM exercises WHERE id = ? AND ${VISIBLE}`,
    [id, currentUserId(), GLOBAL_OWNER],
  );
  return row ? mapRow(row) : null;
}

/** 넘긴 id 순서를 유지해서 돌려준다(운동 선택 화면이 고른 순서대로 붙이기 때문). */
export async function getExercises(ids: string[]): Promise<Exercise[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];

  const placeholders = unique.map(() => '?').join(', ');
  const rows = await all<ExerciseRow>(
    `SELECT ${COLS} FROM exercises WHERE id IN (${placeholders}) AND ${VISIBLE}`,
    [...unique, currentUserId(), GLOBAL_OWNER],
  );

  const byId = new Map(rows.map((row) => [row.id, mapRow(row)]));
  const result: Exercise[] = [];
  for (const id of unique) {
    const found = byId.get(id);
    if (found) result.push(found);
  }
  return result;
}

/**
 * 최근에 실제로 수행한 운동 순. 운동 선택 화면 상단 '최근' 섹션용.
 * 진행 중 세션도 포함한다(방금 한 운동을 다시 담는 흐름이 가장 흔하다).
 */
export async function listRecentExercises(limit = 12): Promise<Exercise[]> {
  const userId = currentUserId();
  const rows = await all<ExerciseRow>(
    `SELECT ${prefixed('e')}, MAX(s.started_at) AS last_at
     FROM exercises e
     JOIN session_exercises se ON se.exercise_id = e.id AND se.deleted_at IS NULL
     JOIN sessions s ON s.id = se.session_id AND s.deleted_at IS NULL AND s.user_id = ?
     WHERE e.deleted_at IS NULL AND (e.user_id = ? OR e.user_id = ?)
     GROUP BY e.id
     ORDER BY last_at DESC
     LIMIT ?`,
    [userId, userId, GLOBAL_OWNER, Math.max(1, Math.trunc(limit))],
  );
  return rows.map(mapRow);
}

/** 조인 쿼리에서 exercises 컬럼을 별칭 없이 그대로 뽑기 위한 접두사 붙이기. */
function prefixed(alias: string): string {
  return COLS.split(', ')
    .map((col) => `${alias}.${col}`)
    .join(', ');
}

/* ─────────────────────────────── 쓰기 ──────────────────────────────────── */

/** 새 커스텀 운동이 목록 맨 뒤로 가도록 (내 운동의 최대 sort_order + 1) 을 구한다. */
async function nextSortOrder(userId: string): Promise<number> {
  const row = await first<{ mx: number | null }>(
    'SELECT MAX(sort_order) AS mx FROM exercises WHERE user_id = ? AND is_custom = 1',
    [userId],
  );
  return (row?.mx ?? -1) + 1;
}

function clampFactor(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.min(BODYWEIGHT_FACTOR_MAX, Math.max(0, value));
}

function trimmedOrNull(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text.length > 0 ? text : null;
}

export async function createExercise(input: {
  name: string;
  nameEn?: string | null;
  bodyPart: BodyPart;
  secondary?: BodyPart[];
  equipment: Equipment;
  trackType: TrackType;
  bodyweightFactor?: number | null;
  instructions?: string | null;
}): Promise<Exercise> {
  const userId = currentUserId();
  // 협응근에 주동근이 섞이면 볼륨이 이중으로 잡힌다.
  const secondary = (input.secondary ?? []).filter(
    (part, index, list) => part !== input.bodyPart && list.indexOf(part) === index,
  );

  const exercise: Exercise = {
    id: newId(),
    userId,
    name: input.name.trim() || '새 운동',
    nameEn: trimmedOrNull(input.nameEn),
    bodyPart: input.bodyPart,
    secondary,
    equipment: input.equipment,
    trackType: input.trackType,
    // 맨몸 종목이 아니면 체중 비율은 의미가 없다.
    bodyweightFactor:
      input.trackType === 'bodyweightReps' ? (clampFactor(input.bodyweightFactor) ?? 1) : null,
    isCustom: true,
    isFavorite: false,
    instructions: trimmedOrNull(input.instructions),
    sortOrder: await nextSortOrder(userId),
    updatedAt: nowMs(),
    deletedAt: null,
    dirty: true,
  };

  const { sql, params } = buildInsert('exercises', {
    id: exercise.id,
    user_id: exercise.userId,
    name: exercise.name,
    name_en: exercise.nameEn,
    body_part: exercise.bodyPart,
    secondary: JSON.stringify(exercise.secondary),
    equipment: exercise.equipment,
    track_type: exercise.trackType,
    bodyweight_factor: exercise.bodyweightFactor,
    is_custom: fromBool(exercise.isCustom),
    is_favorite: fromBool(exercise.isFavorite),
    instructions: exercise.instructions,
    sort_order: exercise.sortOrder,
    updated_at: exercise.updatedAt,
    deleted_at: null,
    dirty: fromBool(exercise.dirty),
  });
  await run(sql, params);
  return exercise;
}

const PATCH_COLUMNS: Partial<Record<keyof Exercise, string>> = {
  name: 'name',
  nameEn: 'name_en',
  bodyPart: 'body_part',
  secondary: 'secondary',
  equipment: 'equipment',
  trackType: 'track_type',
  bodyweightFactor: 'bodyweight_factor',
  isFavorite: 'is_favorite',
  instructions: 'instructions',
  sortOrder: 'sort_order',
};

function patchValue(key: keyof Exercise, value: unknown): SQLParam {
  switch (key) {
    case 'name':
      return typeof value === 'string' && value.trim().length > 0 ? value.trim() : '새 운동';
    case 'nameEn':
    case 'instructions':
      return trimmedOrNull(value as string | null | undefined);
    case 'secondary':
      return JSON.stringify(Array.isArray(value) ? value : []);
    case 'bodyweightFactor':
      return clampFactor(value as number | null | undefined);
    case 'isFavorite':
      return fromBool(Boolean(value));
    case 'sortOrder':
      return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : 0;
    default:
      // bodyPart/equipment/trackType 은 유니언 리터럴이라 그대로 저장한다.
      return typeof value === 'string' ? value : null;
  }
}

/** 기본 운동은 편집 대상이 아니다(WHERE 에 소유자 조건을 붙여 조용히 무시된다). */
export async function updateExercise(id: string, patch: Partial<Exercise>): Promise<void> {
  const data: Record<string, SQLParam> = {};
  for (const key of Object.keys(patch) as (keyof Exercise)[]) {
    const column = PATCH_COLUMNS[key];
    if (!column) continue; // id/is_custom/동기화 메타는 여기서 건드리지 않는다.
    if (patch[key] === undefined) continue;
    data[column] = patchValue(key, patch[key]);
  }
  if (Object.keys(data).length === 0) return;

  const { sql, params } = buildUpdate('exercises', id, data);
  await run(`${sql} AND user_id = ?`, [...params, currentUserId()]);
}

/**
 * 즐겨찾기 토글. 기본 운동에도 동작해야 하므로 소유자 조건에 'global' 을 포함한다.
 * is_favorite 만 바꾸고 dirty/updated_at 은 건드리지 않는다 — 서버로 밀 값이 아니라
 * 이 기기에서의 정렬 취향이기 때문이다(기본 운동은 애초에 동기화 대상이 아니다).
 */
export async function toggleFavorite(id: string): Promise<void> {
  await run(
    `UPDATE exercises SET is_favorite = CASE WHEN is_favorite = 1 THEN 0 ELSE 1 END
     WHERE id = ? AND ${VISIBLE}`,
    [id, currentUserId(), GLOBAL_OWNER],
  );
}

export async function deleteExercise(id: string): Promise<void> {
  const userId = currentUserId();
  const row = await first<{ user_id: string }>('SELECT user_id FROM exercises WHERE id = ?', [id]);
  // 기본 운동은 지울 수 없다(다음 시드에서 되살아난다). 조용히 반환한다.
  if (!row || row.user_id !== userId) return;

  const now = nowMs();
  // 과거 기록은 삭제된 운동도 계속 참조한다(통계가 뒤로 줄어들지 않도록). 그래서 tombstone 만 남긴다.
  await run(
    'UPDATE exercises SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [now, now, id, userId],
  );
}

/* ────────────────────── 기록 조회(PR / 이력 / 1RM 추이) ────────────────── */

/**
 * 완료된 세션의 완료된 세트만 뽑는 공통 조인. 웜업 제외는 JS 의 countsForVolume 이 판정한다
 * (기준이 한 곳에만 있어야 화면마다 숫자가 달라지지 않는다).
 */
const PERFORMED_SETS = /* sql */ `
SELECT ss.id, ss.user_id, ss.session_exercise_id, ss.set_no, ss.set_type, ss.weight, ss.reps,
       ss.duration_sec, ss.distance_m, ss.kcal, ss.rpe, ss.done, ss.completed_at,
       ss.updated_at, ss.deleted_at, ss.dirty,
       s.id AS session_id, s.name AS session_name, s.started_at, s.body_weight
FROM session_sets ss
JOIN session_exercises se ON se.id = ss.session_exercise_id AND se.deleted_at IS NULL
JOIN sessions s ON s.id = se.session_id
WHERE ss.deleted_at IS NULL AND ss.done = 1 AND se.exercise_id = ?
  AND s.user_id = ? AND s.status = 'done' AND s.deleted_at IS NULL`;

type PerformedRow = {
  id: string;
  user_id: string;
  session_exercise_id: string;
  set_no: number;
  set_type: string;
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
  session_id: string;
  session_name: string;
  started_at: number;
  body_weight: number | null;
};

function mapSet(r: PerformedRow): SessionSet {
  return {
    id: r.id,
    userId: r.user_id,
    sessionExerciseId: r.session_exercise_id,
    setNo: r.set_no,
    setType: r.set_type as SetType,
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

/**
 * 계산용 운동 정보. 삭제된 운동도 읽는다 — 운동을 지웠다고 과거 볼륨이 0 이 되면 안 된다.
 * 볼륨 계산에 trackType/bodyweightFactor 가 필요해서 별도로 한 번 읽는다.
 */
async function loadForCalc(id: string): Promise<Exercise | null> {
  const row = await first<ExerciseRow>(`SELECT ${COLS} FROM exercises WHERE id = ?`, [id]);
  return row ? mapRow(row) : null;
}

function emptyPR(exerciseId: string): ExercisePR {
  return {
    exerciseId,
    maxWeight: null,
    maxWeightReps: null,
    maxWeightAt: null,
    best1RM: null,
    best1RMAt: null,
    maxSessionVolume: null,
    maxSetVolume: null,
    maxReps: null,
    totalSessions: 0,
    lastPerformedAt: null,
  };
}

/** 세트가 '언제' 세워진 기록인지. 완료 시각이 남아 있으면 그것을, 없으면 세션 시작 시각을 쓴다. */
function setAt(row: PerformedRow): number {
  return row.completed_at ?? row.started_at;
}

/** 운동별 개인 기록. 기록이 없으면 모든 값이 null 인 객체를 반환한다. */
export async function getExercisePR(exerciseId: string): Promise<ExercisePR> {
  const exercise = await loadForCalc(exerciseId);
  if (!exercise) return emptyPR(exerciseId);

  const rows = await all<PerformedRow>(
    `${PERFORMED_SETS} ORDER BY s.started_at ASC, ss.set_no ASC`,
    [exerciseId, currentUserId()],
  );

  const pr = emptyPR(exerciseId);
  /** 세션별 볼륨 합. 한 세션 최고 볼륨을 구하려면 세트를 다 더한 뒤 비교해야 한다. */
  const sessionVolume = new Map<string, number>();

  for (const row of rows) {
    const set = mapSet(row);
    // 웜업/미완료는 기록으로 세지 않는다. `@/lib/strength` 의 기준을 그대로 쓴다.
    if (!countsForVolume(set)) continue;

    const at = setAt(row);
    sessionVolume.set(row.session_id, sessionVolume.get(row.session_id) ?? 0);
    if (pr.lastPerformedAt === null || row.started_at > pr.lastPerformedAt) {
      pr.lastPerformedAt = row.started_at;
    }

    if (set.weight != null && set.weight > 0) {
      if (pr.maxWeight === null || set.weight > pr.maxWeight + EPSILON) {
        pr.maxWeight = set.weight;
        pr.maxWeightReps = set.reps;
        pr.maxWeightAt = at;
      } else if (
        // 같은 무게라면 더 많이 든 세트가 더 좋은 기록이다.
        Math.abs(set.weight - pr.maxWeight) <= EPSILON &&
        (set.reps ?? 0) > (pr.maxWeightReps ?? 0)
      ) {
        pr.maxWeightReps = set.reps;
        pr.maxWeightAt = at;
      }
    }

    const oneRM = estimate1RM(set.weight, set.reps);
    if (oneRM !== null && (pr.best1RM === null || oneRM > pr.best1RM + EPSILON)) {
      pr.best1RM = oneRM;
      pr.best1RMAt = at;
    }

    // 세션 체중이 비어 있으면 맨몸 부하는 0 으로 본다(통계 화면과 같은 처리).
    const volume = setVolume(set, exercise, row.body_weight);
    if (volume > 0) {
      sessionVolume.set(row.session_id, (sessionVolume.get(row.session_id) ?? 0) + volume);
      if (pr.maxSetVolume === null || volume > pr.maxSetVolume + EPSILON) pr.maxSetVolume = volume;
    }

    if (set.reps != null && set.reps > 0 && (pr.maxReps === null || set.reps > pr.maxReps)) {
      pr.maxReps = set.reps;
    }
  }

  pr.totalSessions = sessionVolume.size;
  for (const volume of sessionVolume.values()) {
    if (volume <= 0) continue;
    if (pr.maxSessionVolume === null || volume > pr.maxSessionVolume + EPSILON) {
      pr.maxSessionVolume = volume;
    }
  }

  return pr;
}

/** 운동 상세 화면의 세션별 이력. 최신순. */
export async function listExerciseHistory(
  exerciseId: string,
  limit = 20,
): Promise<ExerciseHistoryEntry[]> {
  const exercise = await loadForCalc(exerciseId);
  if (!exercise) return [];

  const userId = currentUserId();
  // 세션 목록도 '기록으로 세는 세트가 하나라도 있는' 세션으로 좁힌다. 그렇지 않으면 웜업만 남은
  // 세션이 limit 을 잡아먹고 실제 보여줄 이력이 줄어든다.
  const sessions = await all<{ id: string; name: string; started_at: number }>(
    `SELECT DISTINCT s.id, s.name, s.started_at
     FROM sessions s
     JOIN session_exercises se ON se.session_id = s.id AND se.deleted_at IS NULL
     JOIN session_sets ss ON ss.session_exercise_id = se.id AND ss.deleted_at IS NULL
       AND ss.done = 1 AND ss.set_type <> 'warmup'
     WHERE se.exercise_id = ? AND s.user_id = ? AND s.status = 'done' AND s.deleted_at IS NULL
     ORDER BY s.started_at DESC
     LIMIT ?`,
    [exerciseId, userId, Math.max(1, Math.trunc(limit))],
  );
  if (sessions.length === 0) return [];

  const placeholders = sessions.map(() => '?').join(', ');
  const rows = await all<PerformedRow>(
    `${PERFORMED_SETS} AND s.id IN (${placeholders}) ORDER BY ss.set_no ASC`,
    [exerciseId, userId, ...sessions.map((s) => s.id)],
  );

  const entries = new Map<string, ExerciseHistoryEntry>();
  for (const session of sessions) {
    entries.set(session.id, {
      sessionId: session.id,
      startedAt: session.started_at,
      sessionName: session.name,
      sets: [],
      volume: 0,
      best1RM: null,
      topWeight: null,
    });
  }

  for (const row of rows) {
    const entry = entries.get(row.session_id);
    if (!entry) continue;
    const set = mapSet(row);
    if (!countsForVolume(set)) continue;

    entry.sets.push({
      setNo: set.setNo,
      setType: set.setType,
      weight: set.weight,
      reps: set.reps,
      durationSec: set.durationSec,
      rpe: set.rpe,
    });
    entry.volume += setVolume(set, exercise, row.body_weight);

    if (set.weight != null && (entry.topWeight === null || set.weight > entry.topWeight)) {
      entry.topWeight = set.weight;
    }
    const oneRM = estimate1RM(set.weight, set.reps);
    if (oneRM !== null && (entry.best1RM === null || oneRM > entry.best1RM)) {
      entry.best1RM = oneRM;
    }
  }

  // 세션 목록이 이미 최신순이므로 그 순서를 유지한다. 세트가 없는 세션은 보여줄 것이 없어 뺀다.
  return [...entries.values()].filter((entry) => entry.sets.length > 0);
}

/** 1RM 추이 그래프용. 세션 단위 최고 추정 1RM. 오래된 것부터. */
export async function listExercise1RMTrend(
  exerciseId: string,
): Promise<{ t: number; value: number }[]> {
  const rows = await all<PerformedRow>(
    `${PERFORMED_SETS} ORDER BY s.started_at ASC, ss.set_no ASC`,
    [exerciseId, currentUserId()],
  );

  const points: { t: number; value: number }[] = [];
  const indexBySession = new Map<string, number>();

  for (const row of rows) {
    const set = mapSet(row);
    if (!countsForVolume(set)) continue;
    const oneRM = estimate1RM(set.weight, set.reps);
    if (oneRM === null) continue;

    const index = indexBySession.get(row.session_id);
    if (index === undefined) {
      indexBySession.set(row.session_id, points.length);
      points.push({ t: row.started_at, value: oneRM });
      continue;
    }
    const point = points[index];
    if (point && oneRM > point.value) point.value = oneRM;
  }

  return points;
}
