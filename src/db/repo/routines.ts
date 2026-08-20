/**
 * 루틴 · 루틴 폴더 repo.
 *
 * 루틴 목록 카드는 "운동 N개 + 부위 배지"를 함께 보여준다. 루틴마다 하위 쿼리를 돌리면 N+1 이 되므로
 * routines + routine_items + exercises 를 한 번에 JOIN 해서 받은 뒤 JS 에서 묶는다.
 * 삭제된 운동을 참조하는 항목은 목록의 개수/배지에서도, 상세의 items 에서도 빠진다(JOIN 조건으로 처리).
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
  tx,
  type SQLParam,
} from '@/db/sql';
import { newId } from '@/lib/id';
import { MUSCLE_GROUP_ORDER, groupOf } from '@/lib/labels';
import { countsForVolume } from '@/lib/strength';
import type {
  BodyPart,
  Equipment,
  Exercise,
  MuscleGroup,
  Routine,
  RoutineDetail,
  RoutineFolder,
  RoutineItem,
  RoutineItemDetail,
  SessionSet,
  SetType,
  TrackType,
} from '@/types/models';

export type RoutineListItem = Routine & { itemCount: number; groups: MuscleGroup[] };

/* ─────────────────────────────── 기본값 ─────────────────────────────────── */

const DEFAULT_TARGET_SETS = 3;
const DEFAULT_TARGET_REPS = '10';

/**
 * 부위별 기본 휴식 시간(초). 하체/등처럼 큰 근육을 쓰는 복합 운동은 길게, 팔/코어는 짧게 준다.
 * 유산소는 세트 사이 휴식 개념이 없으므로 0.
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

/* ───────────────────────────── 컬럼 목록 ────────────────────────────────── */

const FOLDER_COLS = 'id, user_id, name, sort_order, updated_at, deleted_at, dirty';

const ROUTINE_COLS =
  'id, user_id, folder_id, name, memo, color, sort_order, last_performed_at, ' +
  'updated_at, deleted_at, dirty';

const ITEM_COLS =
  'id, user_id, routine_id, exercise_id, sort_order, target_sets, target_reps, target_weight, ' +
  'rest_sec, memo, superset_group, updated_at, deleted_at, dirty';

/* ───────────────────────────── 행 → 모델 변환 ──────────────────────────── */

type FolderRow = {
  id: string;
  user_id: string;
  name: string;
  sort_order: number;
  updated_at: number;
  deleted_at: number | null;
  dirty: number;
};

type RoutineRow = {
  id: string;
  user_id: string;
  folder_id: string | null;
  name: string;
  memo: string | null;
  color: string | null;
  sort_order: number;
  last_performed_at: number | null;
  updated_at: number;
  deleted_at: number | null;
  dirty: number;
};

type ItemRow = {
  id: string;
  user_id: string;
  routine_id: string;
  exercise_id: string;
  sort_order: number;
  target_sets: number;
  target_reps: string | null;
  target_weight: number | null;
  rest_sec: number;
  memo: string | null;
  superset_group: number | null;
  updated_at: number;
  deleted_at: number | null;
  dirty: number;
};

/** 상세 조회에서 JOIN 한 운동 컬럼. routine_items 와 이름이 겹치지 않도록 ex_ 를 붙인다. */
type ExerciseJoinRow = {
  ex_id: string;
  ex_user_id: string;
  ex_name: string;
  ex_name_en: string | null;
  ex_body_part: string;
  ex_secondary: string;
  ex_equipment: string;
  ex_track_type: string;
  ex_bodyweight_factor: number | null;
  ex_is_custom: number;
  ex_is_favorite: number;
  ex_instructions: string | null;
  ex_sort_order: number;
  ex_updated_at: number;
  ex_deleted_at: number | null;
  ex_dirty: number;
};

function mapFolder(r: FolderRow): RoutineFolder {
  return {
    id: r.id,
    userId: r.user_id,
    name: r.name,
    sortOrder: r.sort_order,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
    dirty: toBool(r.dirty),
  };
}

function mapRoutine(r: RoutineRow): Routine {
  return {
    id: r.id,
    userId: r.user_id,
    folderId: r.folder_id,
    name: r.name,
    memo: r.memo,
    color: r.color,
    sortOrder: r.sort_order,
    lastPerformedAt: r.last_performed_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
    dirty: toBool(r.dirty),
  };
}

function mapItem(r: ItemRow): RoutineItem {
  return {
    id: r.id,
    userId: r.user_id,
    routineId: r.routine_id,
    exerciseId: r.exercise_id,
    sortOrder: r.sort_order,
    targetSets: r.target_sets,
    targetReps: r.target_reps,
    targetWeight: r.target_weight,
    restSec: r.rest_sec,
    memo: r.memo,
    supersetGroup: r.superset_group,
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
    bodyPart: r.ex_body_part as BodyPart,
    secondary: parseJsonArray<BodyPart>(r.ex_secondary),
    equipment: r.ex_equipment as Equipment,
    trackType: r.ex_track_type as TrackType,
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

function routineInsert(r: Routine) {
  return buildInsert('routines', {
    id: r.id,
    user_id: r.userId,
    folder_id: r.folderId,
    name: r.name,
    memo: r.memo,
    color: r.color,
    sort_order: r.sortOrder,
    last_performed_at: r.lastPerformedAt,
    updated_at: r.updatedAt,
    deleted_at: r.deletedAt,
    dirty: fromBool(r.dirty),
  });
}

function itemInsert(i: RoutineItem) {
  return buildInsert('routine_items', {
    id: i.id,
    user_id: i.userId,
    routine_id: i.routineId,
    exercise_id: i.exerciseId,
    sort_order: i.sortOrder,
    target_sets: i.targetSets,
    target_reps: i.targetReps,
    target_weight: i.targetWeight,
    rest_sec: i.restSec,
    memo: i.memo,
    superset_group: i.supersetGroup,
    updated_at: i.updatedAt,
    deleted_at: i.deletedAt,
    dirty: fromBool(i.dirty),
  });
}

/** patch 객체의 값을 SQLite 가 받는 스칼라로 좁힌다. */
function sqlValue(v: unknown): SQLParam {
  if (v === null || v === undefined) return null;
  if (typeof v === 'boolean') return fromBool(v);
  if (typeof v === 'number' || typeof v === 'string') return v;
  // secondary 처럼 배열/객체를 담는 컬럼은 JSON 문자열로 저장한다.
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

const ROUTINE_PATCH_COLUMNS: Partial<Record<keyof Routine, string>> = {
  folderId: 'folder_id',
  name: 'name',
  memo: 'memo',
  color: 'color',
  sortOrder: 'sort_order',
  lastPerformedAt: 'last_performed_at',
};

const ITEM_PATCH_COLUMNS: Partial<Record<keyof RoutineItem, string>> = {
  routineId: 'routine_id',
  exerciseId: 'exercise_id',
  sortOrder: 'sort_order',
  targetSets: 'target_sets',
  targetReps: 'target_reps',
  targetWeight: 'target_weight',
  restSec: 'rest_sec',
  memo: 'memo',
  supersetGroup: 'superset_group',
};

/* ───────────────────────────── 공통 헬퍼 ────────────────────────────────── */

/** 새로 만드는 행이 목록 맨 뒤로 가도록 (현재 최대 sort_order + 1) 을 구한다. */
async function nextSortOrder(table: 'routines' | 'routine_folders', userId: string): Promise<number> {
  // table 은 위 유니언 리터럴만 들어오므로 문자열 보간에 주입 위험이 없다(SQLite 는 테이블명 바인딩 불가).
  const row = await first<{ mx: number | null }>(
    `SELECT MAX(sort_order) AS mx FROM ${table} WHERE user_id = ? AND deleted_at IS NULL`,
    [userId],
  );
  return (row?.mx ?? -1) + 1;
}

/**
 * 루틴 존재 확인 + 항목을 붙일 시작 sort_order 를 한 번의 쿼리로 얻는다.
 * 루틴이 없으면(또는 남의 루틴이면) 던진다.
 */
async function itemTailOrder(routineId: string, userId: string): Promise<number> {
  const row = await first<{ mx: number | null }>(
    `SELECT (
       SELECT MAX(sort_order) FROM routine_items WHERE routine_id = r.id AND deleted_at IS NULL
     ) AS mx
     FROM routines r
     WHERE r.id = ? AND r.user_id = ? AND r.deleted_at IS NULL`,
    [routineId, userId],
  );
  if (!row) throw new Error('루틴을 찾을 수 없습니다.');
  return (row.mx ?? -1) + 1;
}

/** 여러 운동의 주동근을 한 번에 읽는다(항목 추가 시 기본 휴식 시간 계산용). */
async function bodyPartsOf(exerciseIds: string[]): Promise<Map<string, BodyPart>> {
  const unique = [...new Set(exerciseIds)];
  if (unique.length === 0) return new Map();
  const placeholders = unique.map(() => '?').join(', ');
  const rows = await all<{ id: string; body_part: string }>(
    `SELECT id, body_part FROM exercises WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
    unique,
  );
  return new Map(rows.map((r) => [r.id, r.body_part as BodyPart]));
}

function defaultRestSec(part: BodyPart): number {
  return REST_SEC_BY_GROUP[groupOf(part)];
}

/* ─────────────────────────────── 폴더 ───────────────────────────────────── */

export async function listFolders(): Promise<RoutineFolder[]> {
  const rows = await all<FolderRow>(
    `SELECT ${FOLDER_COLS} FROM routine_folders
     WHERE user_id = ? AND deleted_at IS NULL
     ORDER BY sort_order, name`,
    [currentUserId()],
  );
  return rows.map(mapFolder);
}

export async function createFolder(name: string): Promise<RoutineFolder> {
  const userId = currentUserId();
  const folder: RoutineFolder = {
    id: newId(),
    userId,
    name: name.trim() || '새 폴더',
    sortOrder: await nextSortOrder('routine_folders', userId),
    updatedAt: nowMs(),
    deletedAt: null,
    dirty: true,
  };
  const { sql, params } = buildInsert('routine_folders', {
    id: folder.id,
    user_id: folder.userId,
    name: folder.name,
    sort_order: folder.sortOrder,
    updated_at: folder.updatedAt,
    deleted_at: null,
    dirty: fromBool(folder.dirty),
  });
  await run(sql, params);
  return folder;
}

export async function renameFolder(id: string, name: string): Promise<void> {
  const { sql, params } = buildUpdate('routine_folders', id, { name: name.trim() || '새 폴더' });
  await run(sql, params);
}

/** 폴더만 지우고 안의 루틴은 미분류로 옮긴다. */
export async function deleteFolder(id: string): Promise<void> {
  const userId = currentUserId();
  const now = nowMs();
  await tx(async () => {
    await run(
      'UPDATE routine_folders SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ? AND user_id = ?',
      [now, now, id, userId],
    );
    await run(
      'UPDATE routines SET folder_id = NULL, updated_at = ?, dirty = 1 WHERE folder_id = ? AND deleted_at IS NULL',
      [now, id],
    );
  });
}

/** 폴더 순서 변경. 주어진 배열 순서대로 0..n-1 을 다시 매긴다. */
export async function reorderFolders(orderedIds: string[]): Promise<void> {
  if (orderedIds.length === 0) return;
  const userId = currentUserId();
  const now = nowMs();
  await tx(async () => {
    for (let i = 0; i < orderedIds.length; i += 1) {
      await run(
        'UPDATE routine_folders SET sort_order = ?, updated_at = ?, dirty = 1 WHERE id = ? AND user_id = ?',
        [i, now, orderedIds[i], userId],
      );
    }
  });
}

/* ─────────────────────────────── 루틴 목록 ─────────────────────────────── */

/**
 * 목록용 단일 쿼리. 루틴 하나가 항목 수만큼 여러 행으로 펼쳐져 나오므로 아래에서 다시 묶는다.
 * exercises 를 LEFT JOIN 으로 붙이고 body_part 가 null 인 행(= 삭제된 운동)은 집계에서 제외한다.
 */
const LIST_SQL = `
  SELECT r.id, r.user_id, r.folder_id, r.name, r.memo, r.color, r.sort_order,
         r.last_performed_at, r.updated_at, r.deleted_at, r.dirty,
         ri.id AS item_id, e.body_part AS item_body_part
  FROM routines r
  LEFT JOIN routine_items ri ON ri.routine_id = r.id AND ri.deleted_at IS NULL
  LEFT JOIN exercises e ON e.id = ri.exercise_id AND e.deleted_at IS NULL
  WHERE r.user_id = ? AND r.deleted_at IS NULL
  ORDER BY r.sort_order, r.updated_at DESC, ri.sort_order
`;

type ListRow = RoutineRow & { item_id: string | null; item_body_part: string | null };

async function queryRoutineList(): Promise<RoutineListItem[]> {
  const rows = await all<ListRow>(LIST_SQL, [currentUserId()]);

  const list: RoutineListItem[] = [];
  // 같은 루틴의 행이 떨어져 나와도 되도록 Map 으로 묶는다(정렬 키가 같은 루틴이 섞일 수 있다).
  const index = new Map<string, { item: RoutineListItem; groups: Set<MuscleGroup> }>();

  for (const row of rows) {
    let entry = index.get(row.id);
    if (!entry) {
      const item: RoutineListItem = { ...mapRoutine(row), itemCount: 0, groups: [] };
      entry = { item, groups: new Set<MuscleGroup>() };
      index.set(row.id, entry);
      list.push(item);
    }
    if (row.item_id === null || row.item_body_part === null) continue;
    entry.item.itemCount += 1;
    entry.groups.add(groupOf(row.item_body_part as BodyPart));
  }

  for (const entry of index.values()) {
    entry.item.groups = MUSCLE_GROUP_ORDER.filter((g) => entry.groups.has(g));
  }
  return list;
}

export async function listRoutines(): Promise<RoutineListItem[]> {
  return queryRoutineList();
}

/** 폴더별로 묶어 반환. folder 가 null 인 그룹(미분류)이 마지막. */
export async function listRoutinesGrouped(): Promise<
  { folder: RoutineFolder | null; routines: RoutineListItem[] }[]
> {
  const folders = await listFolders();
  const routines = await queryRoutineList();

  const buckets = new Map<string, RoutineListItem[]>();
  for (const folder of folders) buckets.set(folder.id, []);

  const unfiled: RoutineListItem[] = [];
  for (const routine of routines) {
    const bucket = routine.folderId === null ? undefined : buckets.get(routine.folderId);
    // 폴더가 지워진 뒤 남은 참조도 미분류로 보여준다.
    if (bucket) bucket.push(routine);
    else unfiled.push(routine);
  }

  const result: { folder: RoutineFolder | null; routines: RoutineListItem[] }[] = folders.map(
    (folder) => ({ folder, routines: buckets.get(folder.id) ?? [] }),
  );
  // 미분류 섹션은 내용이 있을 때만 붙인다(빈 섹션 헤더가 보이지 않도록).
  if (unfiled.length > 0) result.push({ folder: null, routines: unfiled });
  return result;
}

/* ─────────────────────────────── 루틴 상세 ─────────────────────────────── */

const DETAIL_ITEMS_SQL = `
  SELECT ri.id, ri.user_id, ri.routine_id, ri.exercise_id, ri.sort_order, ri.target_sets,
         ri.target_reps, ri.target_weight, ri.rest_sec, ri.memo, ri.superset_group,
         ri.updated_at, ri.deleted_at, ri.dirty,
         e.id AS ex_id, e.user_id AS ex_user_id, e.name AS ex_name, e.name_en AS ex_name_en,
         e.body_part AS ex_body_part, e.secondary AS ex_secondary, e.equipment AS ex_equipment,
         e.track_type AS ex_track_type, e.bodyweight_factor AS ex_bodyweight_factor,
         e.is_custom AS ex_is_custom, e.is_favorite AS ex_is_favorite,
         e.instructions AS ex_instructions, e.sort_order AS ex_sort_order,
         e.updated_at AS ex_updated_at, e.deleted_at AS ex_deleted_at, e.dirty AS ex_dirty
  FROM routine_items ri
  JOIN exercises e ON e.id = ri.exercise_id AND e.deleted_at IS NULL
  WHERE ri.routine_id = ? AND ri.deleted_at IS NULL
  ORDER BY ri.sort_order, ri.updated_at
`;

export async function getRoutineDetail(id: string): Promise<RoutineDetail | null> {
  const routineRow = await first<RoutineRow>(
    `SELECT ${ROUTINE_COLS} FROM routines WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
    [id, currentUserId()],
  );
  if (!routineRow) return null;

  // JOIN 이므로 삭제된 운동을 가리키는 항목은 자동으로 빠진다.
  const rows = await all<ItemRow & ExerciseJoinRow>(DETAIL_ITEMS_SQL, [id]);
  const items: RoutineItemDetail[] = rows.map((row) => ({
    ...mapItem(row),
    exercise: mapJoinedExercise(row),
  }));
  return { ...mapRoutine(routineRow), items };
}

/* ─────────────────────────────── 루틴 쓰기 ─────────────────────────────── */

export async function createRoutine(input: {
  name: string;
  folderId?: string | null;
  memo?: string | null;
  color?: string | null;
}): Promise<Routine> {
  const userId = currentUserId();
  const routine: Routine = {
    id: newId(),
    userId,
    folderId: input.folderId ?? null,
    name: input.name.trim() || '새 루틴',
    memo: input.memo ?? null,
    color: input.color ?? null,
    sortOrder: await nextSortOrder('routines', userId),
    lastPerformedAt: null,
    updatedAt: nowMs(),
    deletedAt: null,
    dirty: true,
  };
  const { sql, params } = routineInsert(routine);
  await run(sql, params);
  return routine;
}

export async function updateRoutine(id: string, patch: Partial<Routine>): Promise<void> {
  const data = toColumns(patch, ROUTINE_PATCH_COLUMNS);
  if (Object.keys(data).length === 0) return;
  const { sql, params } = buildUpdate('routines', id, data);
  await run(sql, params);
}

export async function deleteRoutine(id: string): Promise<void> {
  const userId = currentUserId();
  const now = nowMs();
  await tx(async () => {
    await run(
      'UPDATE routines SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ? AND user_id = ?',
      [now, now, id, userId],
    );
    // 자식 항목도 같이 tombstone 해야 서버에서도 사라진다.
    await run(
      'UPDATE routine_items SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE routine_id = ? AND deleted_at IS NULL',
      [now, now, id],
    );
  });
}

export async function duplicateRoutine(id: string): Promise<Routine> {
  const userId = currentUserId();
  const source = await first<RoutineRow>(
    `SELECT ${ROUTINE_COLS} FROM routines WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
    [id, userId],
  );
  if (!source) throw new Error('복제할 루틴을 찾을 수 없습니다.');

  const sourceItems = await all<ItemRow>(
    `SELECT ${ITEM_COLS} FROM routine_items
     WHERE routine_id = ? AND deleted_at IS NULL
     ORDER BY sort_order, updated_at`,
    [id],
  );

  const now = nowMs();
  const copy: Routine = {
    ...mapRoutine(source),
    id: newId(),
    userId,
    name: `${source.name} (복사)`,
    sortOrder: await nextSortOrder('routines', userId),
    lastPerformedAt: null, // 복사본은 아직 수행한 적이 없다.
    updatedAt: now,
    deletedAt: null,
    dirty: true,
  };

  const items: RoutineItem[] = sourceItems.map((row, i) => ({
    ...mapItem(row),
    id: newId(),
    userId,
    routineId: copy.id,
    sortOrder: i,
    updatedAt: now,
    deletedAt: null,
    dirty: true,
  }));

  await tx(async () => {
    const head = routineInsert(copy);
    await run(head.sql, head.params);
    for (const item of items) {
      const q = itemInsert(item);
      await run(q.sql, q.params);
    }
  });
  return copy;
}

export async function reorderRoutines(orderedIds: string[]): Promise<void> {
  if (orderedIds.length === 0) return;
  const userId = currentUserId();
  const now = nowMs();
  await tx(async () => {
    for (let i = 0; i < orderedIds.length; i += 1) {
      await run(
        'UPDATE routines SET sort_order = ?, updated_at = ?, dirty = 1 WHERE id = ? AND user_id = ?',
        [i, now, orderedIds[i], userId],
      );
    }
  });
}

/* ───────────────────────────── 루틴 항목 ──────────────────────────────── */

/** 기존 항목 뒤에 붙일 새 항목들을 만든다(삭제된 운동 id 는 건너뛴다). */
async function buildAppendItems(routineId: string, exerciseIds: string[]): Promise<RoutineItem[]> {
  const userId = currentUserId();
  const tail = await itemTailOrder(routineId, userId);
  const parts = await bodyPartsOf(exerciseIds);
  const now = nowMs();

  const items: RoutineItem[] = [];
  for (const exerciseId of exerciseIds) {
    const part = parts.get(exerciseId);
    if (part === undefined) continue;
    items.push({
      id: newId(),
      userId,
      routineId,
      exerciseId,
      sortOrder: tail + items.length,
      targetSets: DEFAULT_TARGET_SETS,
      targetReps: DEFAULT_TARGET_REPS,
      targetWeight: null,
      restSec: defaultRestSec(part),
      memo: null,
      supersetGroup: null,
      updatedAt: now,
      deletedAt: null,
      dirty: true,
    });
  }
  return items;
}

export async function addRoutineItem(routineId: string, exerciseId: string): Promise<RoutineItem> {
  const [item] = await buildAppendItems(routineId, [exerciseId]);
  if (!item) throw new Error('운동을 찾을 수 없습니다.');
  const { sql, params } = itemInsert(item);
  await run(sql, params);
  return item;
}

export async function addRoutineItems(routineId: string, exerciseIds: string[]): Promise<void> {
  if (exerciseIds.length === 0) return;
  const items = await buildAppendItems(routineId, exerciseIds);
  if (items.length === 0) return;
  await tx(async () => {
    for (const item of items) {
      const q = itemInsert(item);
      await run(q.sql, q.params);
    }
  });
}

export async function updateRoutineItem(id: string, patch: Partial<RoutineItem>): Promise<void> {
  const data = toColumns(patch, ITEM_PATCH_COLUMNS);
  if (Object.keys(data).length === 0) return;
  const { sql, params } = buildUpdate('routine_items', id, data);
  await run(sql, params);
}

export async function removeRoutineItem(id: string): Promise<void> {
  const now = nowMs();
  await run(
    'UPDATE routine_items SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ? AND deleted_at IS NULL',
    [now, now, id],
  );
}

export async function reorderRoutineItems(routineId: string, orderedIds: string[]): Promise<void> {
  if (orderedIds.length === 0) return;
  const now = nowMs();
  await tx(async () => {
    for (let i = 0; i < orderedIds.length; i += 1) {
      await run(
        'UPDATE routine_items SET sort_order = ?, updated_at = ?, dirty = 1 WHERE id = ? AND routine_id = ?',
        [i, now, orderedIds[i], routineId],
      );
    }
  });
}

/* ────────────────────── 세션 → 루틴 (그대로 저장) ─────────────────────── */

/**
 * 세션 구성 조회. session_exercises 를 기준으로 세트를 LEFT JOIN 한다.
 * 운동(exercises)은 INNER JOIN 이라 삭제된 운동은 루틴에 담기지 않는다.
 */
const SESSION_PLAN_SQL = `
  SELECT se.id AS se_id, se.exercise_id AS exercise_id, se.rest_sec AS se_rest_sec,
         se.memo AS se_memo, se.superset_group AS se_superset_group,
         s.id AS set_id, s.user_id AS set_user_id, s.set_no AS set_no, s.set_type AS set_type,
         s.weight AS weight, s.reps AS reps, s.duration_sec AS duration_sec,
         s.distance_m AS distance_m, s.kcal AS kcal, s.rpe AS rpe, s.done AS done,
         s.completed_at AS completed_at, s.updated_at AS set_updated_at, s.dirty AS set_dirty
  FROM session_exercises se
  JOIN exercises e ON e.id = se.exercise_id AND e.deleted_at IS NULL
  LEFT JOIN session_sets s ON s.session_exercise_id = se.id AND s.deleted_at IS NULL
  WHERE se.session_id = ? AND se.deleted_at IS NULL
  ORDER BY se.sort_order, s.set_no
`;

type PlanRow = {
  se_id: string;
  exercise_id: string;
  se_rest_sec: number;
  se_memo: string | null;
  se_superset_group: number | null;
  set_id: string | null;
  set_user_id: string | null;
  set_no: number | null;
  set_type: string | null;
  weight: number | null;
  reps: number | null;
  duration_sec: number | null;
  distance_m: number | null;
  kcal: number | null;
  rpe: number | null;
  done: number | null;
  completed_at: number | null;
  set_updated_at: number | null;
  set_dirty: number | null;
};

function mapPlanSet(row: PlanRow, setId: string): SessionSet {
  return {
    id: setId,
    userId: row.set_user_id ?? '',
    sessionExerciseId: row.se_id,
    setNo: row.set_no ?? 0,
    setType: (row.set_type ?? 'normal') as SetType,
    weight: row.weight,
    reps: row.reps,
    durationSec: row.duration_sec,
    distanceM: row.distance_m,
    kcal: row.kcal,
    rpe: row.rpe,
    done: toBool(row.done),
    completedAt: row.completed_at,
    deletedAt: null, // 쿼리에서 이미 살아있는 세트만 골랐다.
    updatedAt: row.set_updated_at ?? 0,
    dirty: toBool(row.set_dirty),
  };
}

/** 가장 많이 나온 횟수. 빈도가 같으면 더 많이 한 쪽을 목표로 잡는다. */
function modeReps(sets: SessionSet[]): string | null {
  const counts = new Map<number, number>();
  for (const set of sets) {
    if (set.reps === null || set.reps <= 0) continue;
    counts.set(set.reps, (counts.get(set.reps) ?? 0) + 1);
  }
  let bestReps: number | null = null;
  let bestCount = 0;
  for (const [reps, count] of counts) {
    if (count > bestCount || (count === bestCount && bestReps !== null && reps > bestReps)) {
      bestReps = reps;
      bestCount = count;
    }
  }
  return bestReps === null ? null : String(bestReps);
}

function maxWeight(sets: SessionSet[]): number | null {
  let best: number | null = null;
  for (const set of sets) {
    if (set.weight === null || set.weight <= 0) continue;
    if (best === null || set.weight > best) best = set.weight;
  }
  return best;
}

/** 완료된 세션을 그대로 루틴으로 저장. */
export async function routineFromSession(sessionId: string, name: string): Promise<Routine> {
  const userId = currentUserId();
  const session = await first<{ name: string }>(
    'SELECT name FROM sessions WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [sessionId, userId],
  );
  if (!session) throw new Error('세션을 찾을 수 없습니다.');

  const rows = await all<PlanRow>(SESSION_PLAN_SQL, [sessionId]);

  // 세션 운동 단위로 세트를 모은다. 쿼리가 sort_order 순이라 삽입 순서가 곧 루틴 순서다.
  const order: string[] = [];
  const grouped = new Map<string, { head: PlanRow; sets: SessionSet[] }>();
  for (const row of rows) {
    let entry = grouped.get(row.se_id);
    if (!entry) {
      entry = { head: row, sets: [] };
      grouped.set(row.se_id, entry);
      order.push(row.se_id);
    }
    if (row.set_id !== null) entry.sets.push(mapPlanSet(row, row.set_id));
  }

  const now = nowMs();
  const routine: Routine = {
    id: newId(),
    userId,
    folderId: null,
    name: name.trim() || session.name.trim() || '새 루틴',
    memo: null,
    color: null,
    sortOrder: await nextSortOrder('routines', userId),
    lastPerformedAt: null,
    updatedAt: now,
    deletedAt: null,
    dirty: true,
  };

  const items: RoutineItem[] = order.map((seId, index) => {
    const entry = grouped.get(seId);
    const sets = entry ? entry.sets : [];
    const head = entry ? entry.head : null;
    // 볼륨에 잡히는 세트(웜업 제외, 완료된 것)가 그 운동의 '실제로 한 만큼'이다.
    const counted = sets.filter(countsForVolume);
    // 완료 세트가 없으면 기록된 세트 수로, 그것도 없으면 기본값으로 채운다.
    const targetSets = counted.length || sets.length || DEFAULT_TARGET_SETS;
    const source = counted.length > 0 ? counted : sets;
    return {
      id: newId(),
      userId,
      routineId: routine.id,
      exerciseId: head ? head.exercise_id : '',
      sortOrder: index,
      targetSets,
      targetReps: modeReps(source),
      targetWeight: maxWeight(source),
      restSec: head ? head.se_rest_sec : REST_SEC_BY_GROUP.etc,
      memo: head ? head.se_memo : null,
      supersetGroup: head ? head.se_superset_group : null,
      updatedAt: now,
      deletedAt: null,
      dirty: true,
    };
  });

  await tx(async () => {
    const head = routineInsert(routine);
    await run(head.sql, head.params);
    for (const item of items) {
      const q = itemInsert(item);
      await run(q.sql, q.params);
    }
  });
  return routine;
}
