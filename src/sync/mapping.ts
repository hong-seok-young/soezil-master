/**
 * 로컬 SQLite 행 ↔ Supabase(Postgres) 행 변환.
 *
 * 두 스키마는 컬럼 이름을 일부러 똑같이(snake_case) 맞춰 놨기 때문에 대부분 그대로 통과시킨다.
 * 실제로 손봐야 하는 곳은 세 가지뿐이다.
 *
 * 1. `dirty` — 로컬 전용 플래그. 서버에는 컬럼 자체가 없으므로 절대 보내지 않는다.
 * 2. boolean — SQLite 는 0/1 정수, Postgres 는 boolean.
 * 3. `secondary` — SQLite 는 JSON 문자열, Postgres 는 jsonb 배열.
 *
 * 값 검증도 여기서 한다. 서버/백업 파일에서 온 값이 이상해도 SQLite 의 NOT NULL 제약을
 * 깨뜨리지 않도록, NOT NULL 컬럼에는 스키마와 같은 기본값(fallback)을 채워 넣는다.
 */
import { SYNC_TABLES, type SyncTable } from '@/db/schema';
import { fromBool, parseJsonArray, toBool, type SQLParam } from '@/db/sql';
import { GLOBAL_OWNER, LOCAL_USER } from '@/types/models';

export type Row = Record<string, unknown>;

export type ColumnKind = 'text' | 'int' | 'real' | 'bool' | 'json';

export type ColumnSpec = {
  name: string;
  kind: ColumnKind;
  /** NOT NULL 컬럼의 기본값. undefined 면 null 을 허용한다. */
  fallback?: SQLParam;
};

export type TableMapping = {
  table: SyncTable;
  /** 서버와 주고받는 컬럼 목록. `dirty` 는 여기에 없다(로컬 전용). */
  columns: readonly ColumnSpec[];
};

/* ───────────────────────── 컬럼 스펙 헬퍼(선언을 짧게) ────────────────────── */

const text = (name: string, fallback?: string): ColumnSpec => ({ name, kind: 'text', fallback });
const int = (name: string, fallback?: number): ColumnSpec => ({ name, kind: 'int', fallback });
const real = (name: string, fallback?: number): ColumnSpec => ({ name, kind: 'real', fallback });
const bool = (name: string): ColumnSpec => ({ name, kind: 'bool', fallback: 0 });
const json = (name: string): ColumnSpec => ({ name, kind: 'json', fallback: '[]' });

/** 모든 동기화 테이블이 공유하는 앞머리 컬럼. */
const idAndOwner: readonly ColumnSpec[] = [text('id', ''), text('user_id', LOCAL_USER)];
/** 모든 동기화 테이블이 공유하는 꼬리 컬럼. deleted_at 은 tombstone 이라 null 허용. */
const stamps: readonly ColumnSpec[] = [int('updated_at', 0), int('deleted_at')];

function mapping(table: SyncTable, middle: readonly ColumnSpec[]): TableMapping {
  return { table, columns: [...idAndOwner, ...middle, ...stamps] };
}

/* ─────────────────────────────── 테이블별 정의 ────────────────────────────── */

export const TABLE_MAPPINGS: Record<SyncTable, TableMapping> = {
  profile: mapping('profile', [
    text('nickname', ''),
    text('gender'),
    int('birth_year'),
    real('height_cm'),
    text('unit', 'kg'),
    text('goal'),
    int('weekly_goal_days', 4),
    text('avatar_emoji'),
  ]),
  exercises: mapping('exercises', [
    text('name', ''),
    text('name_en'),
    text('body_part', 'fullBody'),
    json('secondary'),
    text('equipment', 'other'),
    text('track_type', 'weightReps'),
    real('bodyweight_factor'),
    bool('is_custom'),
    bool('is_favorite'),
    text('instructions'),
    int('sort_order', 0),
  ]),
  routine_folders: mapping('routine_folders', [text('name', ''), int('sort_order', 0)]),
  routines: mapping('routines', [
    text('folder_id'),
    text('name', ''),
    text('memo'),
    text('color'),
    int('sort_order', 0),
    int('last_performed_at'),
  ]),
  routine_items: mapping('routine_items', [
    text('routine_id', ''),
    text('exercise_id', ''),
    int('sort_order', 0),
    int('target_sets', 3),
    text('target_reps'),
    real('target_weight'),
    int('rest_sec', 90),
    text('memo'),
    int('superset_group'),
  ]),
  sessions: mapping('sessions', [
    text('routine_id'),
    text('name', ''),
    int('started_at', 0),
    int('ended_at'),
    int('duration_sec', 0),
    text('memo'),
    int('feeling'),
    real('body_weight'),
    real('total_volume', 0),
    int('total_sets', 0),
    int('total_reps', 0),
    text('status', 'done'),
  ]),
  session_exercises: mapping('session_exercises', [
    text('session_id', ''),
    text('exercise_id', ''),
    int('sort_order', 0),
    text('memo'),
    int('rest_sec', 90),
    int('superset_group'),
  ]),
  session_sets: mapping('session_sets', [
    text('session_exercise_id', ''),
    int('set_no', 1),
    text('set_type', 'normal'),
    real('weight'),
    int('reps'),
    int('duration_sec'),
    real('distance_m'),
    real('kcal'),
    real('rpe'),
    bool('done'),
    int('completed_at'),
  ]),
  body_logs: mapping('body_logs', [
    text('date', ''),
    real('weight'),
    real('body_fat'),
    real('muscle_mass'),
    text('memo'),
  ]),
};

/* ─────────────────────────────── 값 변환 ─────────────────────────────────── */

function asNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string' && v.trim().length > 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function asText(v: unknown): string | null {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v === 'boolean') return v ? '1' : '0';
  return null;
}

/** 로컬 값 → 서버로 보낼 값. jsonb 는 배열로, boolean 은 true/false 로 바꾼다. */
function toServerValue(spec: ColumnSpec, raw: unknown): unknown {
  switch (spec.kind) {
    case 'json':
      // 로컬에는 '["lat","trap"]' 같은 문자열로 들어 있다. 서버 jsonb 에는 배열로 넣는다.
      return Array.isArray(raw) ? raw : parseJsonArray<string>(raw);
    case 'bool':
      return toBool(raw);
    case 'int': {
      const n = asNumber(raw);
      if (n === null) return spec.fallback ?? null;
      return Math.round(n);
    }
    case 'real': {
      const n = asNumber(raw);
      return n === null ? (spec.fallback ?? null) : n;
    }
    case 'text': {
      const s = asText(raw);
      return s === null ? (spec.fallback ?? null) : s;
    }
  }
}

/** 서버(또는 백업 파일) 값 → SQLite 에 바인딩할 값. */
function toLocalValue(spec: ColumnSpec, raw: unknown): SQLParam {
  switch (spec.kind) {
    case 'json': {
      // jsonb 배열이 오면 문자열로 굳힌다. 이미 문자열이면 배열인지 확인하고 정규화한다.
      const arr = Array.isArray(raw) ? raw : parseJsonArray<unknown>(raw);
      return JSON.stringify(arr);
    }
    case 'bool':
      return fromBool(toBool(raw));
    case 'int': {
      const n = asNumber(raw);
      if (n === null) return spec.fallback ?? null;
      return Math.round(n);
    }
    case 'real': {
      const n = asNumber(raw);
      return n === null ? (spec.fallback ?? null) : n;
    }
    case 'text': {
      const s = asText(raw);
      return s === null ? (spec.fallback ?? null) : s;
    }
  }
}

/* ─────────────────────────────── 공개 API ────────────────────────────────── */

export function tableMapping(table: SyncTable): TableMapping {
  return TABLE_MAPPINGS[table];
}

export function columnNames(table: SyncTable): string[] {
  return TABLE_MAPPINGS[table].columns.map((c) => c.name);
}

/** `SELECT` 절과 Supabase `.select()` 에 그대로 넣는 문자열. */
export function selectColumns(table: SyncTable): string {
  return columnNames(table).join(', ');
}

/** 로컬 행 → 서버 upsert payload. `dirty` 는 목록에 없으므로 자동으로 빠진다. */
export function toServerRow(table: SyncTable, row: Row): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const spec of TABLE_MAPPINGS[table].columns) {
    out[spec.name] = toServerValue(spec, row[spec.name]);
  }
  return out;
}

/**
 * 서버 행 → 로컬 upsert 파라미터.
 * pull 로 받은 행은 이미 서버에 있는 내용이므로 `dirty = 0` 으로 넣는다.
 * (1 로 넣으면 다음 push 에서 그대로 되돌려 보내는 무한 루프가 된다.)
 */
export function toLocalRow(
  table: SyncTable,
  row: Row,
  opts?: { dirty?: 0 | 1; userId?: string },
): Record<string, SQLParam> {
  const out: Record<string, SQLParam> = {};
  for (const spec of TABLE_MAPPINGS[table].columns) {
    out[spec.name] = toLocalValue(spec, row[spec.name]);
  }
  if (opts?.userId !== undefined) out.user_id = opts.userId;
  out.dirty = opts?.dirty ?? 0;
  return out;
}

/** 행 식별자가 쓸 만한지. id 없는 행은 upsert 대상에서 조용히 버린다. */
export function hasValidId(row: Row): boolean {
  return typeof row.id === 'string' && row.id.length > 0;
}

/**
 * 서버로 올려도 되는 행인지.
 * - 기본 제공 운동(`user_id = 'global'`)은 모든 기기에서 로컬 시드로 재생성되므로 올리지 않는다.
 * - 아직 승격되지 않은 로컬 데이터(`user_id = 'local'`)는 uuid 가 아니라서 서버 FK 를 위반한다.
 */
export function isPushable(table: SyncTable, row: Row): boolean {
  if (!hasValidId(row)) return false;
  const owner = row.user_id;
  if (typeof owner !== 'string' || owner.length === 0) return false;
  if (owner === LOCAL_USER) return false;
  if (table === 'exercises' && owner === GLOBAL_OWNER) return false;
  return true;
}

/** 백업/동기화가 훑는 테이블 순서(부모 → 자식). */
export const MAPPED_TABLES: readonly SyncTable[] = SYNC_TABLES;

/** 백업 파일이나 서버 응답의 테이블 이름이 우리가 아는 것인지 확인한다. */
export function isSyncTable(name: string): name is SyncTable {
  return (SYNC_TABLES as readonly string[]).includes(name);
}
