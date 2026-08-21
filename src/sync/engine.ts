/**
 * Supabase 동기화 엔진.
 *
 * 설계 원칙
 * - 로컬 SQLite 가 단일 원본. 서버는 백업소이고, 서버가 죽어도 앱은 그대로 돌아간다.
 * - 충돌은 last-write-wins(updated_at 이 큰 쪽이 이긴다). 시계 오차보다 구현 단순함을 택했다.
 * - 삭제는 tombstone(`deleted_at`)이므로 삭제도 그냥 "행 하나 올리기"다. 하드 삭제는 하지 않는다.
 * - push 를 먼저, pull 을 나중에 한다. 그래서 pull 시점에는 로컬 변경분이 이미 서버에 반영돼 있고,
 *   그때도 로컬이 더 최신이면(= push 중에 또 고쳤다면) 덮어쓰지 않는다.
 * - 네트워크/권한 오류는 throw 한다. 조용히 삼키면 "동기화된 줄 알았는데 아니었다"가 되므로,
 *   호출자(`@/store/auth`)가 받아서 syncStatus 를 'error' 로 만든다.
 */
import { SYNC_TABLES, type SyncTable } from '@/db/schema';
import { all, buildUpsert, first, run, tx, type SQLParam } from '@/db/sql';
import { getSupabase } from '@/lib/supabase';
import {
  hasValidId,
  isPushable,
  selectColumns,
  toLocalRow,
  toServerRow,
  type Row,
} from '@/sync/mapping';
import type { SupabaseClient } from '@supabase/supabase-js';

export type SyncStatus = 'idle' | 'syncing' | 'error' | 'offline' | 'disabled';

/** 한 번의 upsert 에 담는 행 수. 너무 크면 요청이 실패하고, 너무 작으면 왕복이 늘어난다. */
const PUSH_BATCH = 200;
/** pull 한 페이지 크기. */
const PULL_PAGE = 500;
/** 폭주 방어용 상한. 정상 동작에서는 절대 걸리지 않는다. */
const MAX_LOOPS = 10_000;

const CURSOR_PREFIX = 'pull:';

/** 동기화 실패를 한글 메시지로 감싼 오류. store 가 그대로 사용자에게 보여줄 수 있다. */
export class SyncError extends Error {
  readonly table: SyncTable | null;
  readonly detail: string | null;

  constructor(message: string, table: SyncTable | null = null, detail: string | null = null) {
    super(message);
    this.name = 'SyncError';
    this.table = table;
    this.detail = detail;
  }
}

function pushFailed(table: SyncTable, detail: string): SyncError {
  return new SyncError(`서버에 변경 내용을 올리지 못했습니다. (${table})`, table, detail);
}

function pullFailed(table: SyncTable, detail: string): SyncError {
  return new SyncError(`서버에서 변경 내용을 받지 못했습니다. (${table})`, table, detail);
}

/* ─────────────────────────── 동기화 커서(sync_state) ─────────────────────── */

async function getCursor(table: SyncTable): Promise<number> {
  const row = await first<{ value: string | null }>('SELECT value FROM sync_state WHERE key = ?', [
    `${CURSOR_PREFIX}${table}`,
  ]);
  if (row?.value == null) return 0;
  const n = Number(row.value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

async function setCursor(table: SyncTable, value: number): Promise<void> {
  await run(
    'INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [`${CURSOR_PREFIX}${table}`, String(value)],
  );
}

/**
 * pull 커서를 전부 지운다. 계정이 바뀌면 이전 계정의 커서 때문에 새 계정 데이터가
 * 하나도 안 내려오므로, 로그인/로그아웃 시 반드시 호출한다.
 */
export async function resetSyncState(): Promise<void> {
  await run('DELETE FROM sync_state WHERE key LIKE ?', [`${CURSOR_PREFIX}%`]);
}

/** 테이블별 마지막 pull 시각. 설정 화면의 진단 정보용. */
export async function getSyncCursors(): Promise<Record<SyncTable, number>> {
  const out = {} as Record<SyncTable, number>;
  for (const table of SYNC_TABLES) {
    out[table] = await getCursor(table);
  }
  return out;
}

/* ─────────────────────────────── 세션 컨텍스트 ───────────────────────────── */

type SyncContext = { client: SupabaseClient; userId: string };

/**
 * 동기화 가능한 상태인지 확인한다.
 * - 키가 없으면(로컬 모드) null
 * - 로그인 안 됐으면 null
 * 세션 조회 자체가 실패하면(토큰 갱신 중 네트워크 단절 등) throw 한다.
 */
async function syncContext(): Promise<SyncContext | null> {
  const client = getSupabase();
  if (!client) return null;
  const { data, error } = await client.auth.getSession();
  if (error) throw new SyncError('로그인 정보를 확인할 수 없습니다.', null, error.message);
  const userId = data.session?.user.id;
  if (!userId) return null;
  return { client, userId };
}

/** 지금 동기화가 가능한지(설정 + 로그인). UI 배지 표시에 쓴다. */
export async function isSyncReady(): Promise<boolean> {
  try {
    return (await syncContext()) !== null;
  } catch {
    return false;
  }
}

/* ──────────────────────────────────── push ───────────────────────────────── */

async function pushTable(ctx: SyncContext, table: SyncTable): Promise<number> {
  const columns = selectColumns(table);
  let pushed = 0;

  for (let loop = 0; loop < MAX_LOOPS; loop += 1) {
    const rows = await all<Row>(
      `SELECT ${columns} FROM ${table} WHERE dirty = 1 AND user_id = ? ` +
        'ORDER BY updated_at ASC, id ASC LIMIT ?',
      [ctx.userId, PUSH_BATCH],
    );
    if (rows.length === 0) break;

    const sendable = rows.filter((row) => isPushable(table, row));
    if (sendable.length > 0) {
      const payload = sendable.map((row) => toServerRow(table, row));
      const { error } = await ctx.client.from(table).upsert(payload, { onConflict: 'id' });
      if (error) throw pushFailed(table, error.message);
    }

    // 성공한 배치만 dirty 를 내린다. push 하는 동안 사용자가 같은 행을 또 고쳤다면
    // updated_at 이 올라가 있으므로 조건에 걸리지 않고 dirty 로 남아 다음 배치에 다시 포함된다.
    await tx(async () => {
      for (const row of rows) {
        const id = typeof row.id === 'string' ? row.id : '';
        if (id.length === 0) continue;
        const updatedAt = typeof row.updated_at === 'number' ? row.updated_at : 0;
        await run(`UPDATE ${table} SET dirty = 0 WHERE id = ? AND updated_at <= ?`, [id, updatedAt]);
      }
    });

    pushed += sendable.length;
    if (rows.length < PUSH_BATCH) break;
  }

  return pushed;
}

/** dirty = 1 인 로컬 변경을 부모 → 자식 순서로 서버에 올린다. */
export async function pushChanges(): Promise<{ pushed: number }> {
  const ctx = await syncContext();
  if (!ctx) return { pushed: 0 };

  let pushed = 0;
  for (const table of SYNC_TABLES) {
    pushed += await pushTable(ctx, table);
  }
  return { pushed };
}

/* ──────────────────────────────────── pull ───────────────────────────────── */

/**
 * 서버에서 받은 페이지를 로컬에 반영한다.
 * 로컬이 더 최신이면(로컬 updated_at > 서버 updated_at) 건너뛴다 — last-write-wins.
 * 반영한 행 수를 반환.
 */
async function applyServerRows(table: SyncTable, rows: Row[]): Promise<number> {
  if (rows.length === 0) return 0;

  const ids = rows.map((row) => String(row.id));
  const placeholders = ids.map(() => '?').join(', ');
  const existing = await all<{ id: string; updated_at: number }>(
    `SELECT id, updated_at FROM ${table} WHERE id IN (${placeholders})`,
    ids as SQLParam[],
  );
  const localUpdatedAt = new Map(existing.map((row) => [row.id, row.updated_at]));

  const writes: { sql: string; params: SQLParam[] }[] = [];
  for (const row of rows) {
    const id = String(row.id);
    const serverUpdatedAt = typeof row.updated_at === 'number' ? row.updated_at : 0;
    const local = localUpdatedAt.get(id);
    if (local !== undefined && local > serverUpdatedAt) continue;
    // 받은 행은 dirty = 0. 1 로 넣으면 다음 push 가 그대로 되돌려 보내는 무한 루프가 된다.
    writes.push(buildUpsert(table, toLocalRow(table, row, { dirty: 0 })));
  }
  if (writes.length === 0) return 0;

  await tx(async () => {
    for (const write of writes) {
      await run(write.sql, write.params);
    }
  });
  return writes.length;
}

async function pullTable(ctx: SyncContext, table: SyncTable): Promise<number> {
  const cursor = await getCursor(table);
  const columns = selectColumns(table);
  let offset = 0;
  let pulled = 0;
  let maxSeen = cursor;

  for (let loop = 0; loop < MAX_LOOPS; loop += 1) {
    // 커서를 고정한 채 offset 으로 페이지를 넘긴다. `updated_at` 만으로 페이지를 넘기면
    // 같은 시각(같은 트랜잭션에서 저장된 세트들)이 페이지 경계에 걸릴 때 일부가 누락된다.
    const { data, error } = await ctx.client
      .from(table)
      .select(columns)
      .eq('user_id', ctx.userId)
      .gt('updated_at', cursor)
      .order('updated_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + PULL_PAGE - 1);
    if (error) throw pullFailed(table, error.message);

    const page = (data ?? []) as unknown as Row[];
    if (page.length === 0) break;

    const valid = page.filter(hasValidId);
    pulled += await applyServerRows(table, valid);
    for (const row of valid) {
      const updatedAt = typeof row.updated_at === 'number' ? row.updated_at : 0;
      if (updatedAt > maxSeen) maxSeen = updatedAt;
    }

    offset += page.length;
    if (page.length < PULL_PAGE) break;
  }

  // 페이지를 전부 처리한 뒤에 커서를 옮긴다. 중간에 실패하면 커서가 그대로여서 다음에 다시 받는다.
  if (maxSeen > cursor) await setCursor(table, maxSeen);
  return pulled;
}

/** 마지막 커서 이후 서버 변경분을 받아 로컬에 반영한다. */
export async function pullChanges(): Promise<{ pulled: number }> {
  const ctx = await syncContext();
  if (!ctx) return { pulled: 0 };

  let pulled = 0;
  for (const table of SYNC_TABLES) {
    pulled += await pullTable(ctx, table);
  }
  return { pulled };
}

/* ────────────────────────────────── fullSync ─────────────────────────────── */

/**
 * push → pull 전체 동기화. 미설정이거나 로그아웃 상태면 아무것도 하지 않는다.
 * 같은 컨텍스트를 두 번 조회하지 않도록 여기서 한 번만 확인하고 테이블 루프를 직접 돈다.
 */
export async function fullSync(): Promise<{ pushed: number; pulled: number }> {
  const ctx = await syncContext();
  if (!ctx) return { pushed: 0, pulled: 0 };

  let pushed = 0;
  for (const table of SYNC_TABLES) {
    pushed += await pushTable(ctx, table);
  }

  let pulled = 0;
  for (const table of SYNC_TABLES) {
    pulled += await pullTable(ctx, table);
  }

  return { pushed, pulled };
}

/** 아직 서버로 올리지 못한 변경 수. "저장 안 된 변경 N개" 같은 표시에 쓴다. */
export async function countPendingChanges(userId: string): Promise<number> {
  let total = 0;
  for (const table of SYNC_TABLES) {
    const row = await first<{ n: number }>(
      `SELECT COUNT(*) AS n FROM ${table} WHERE dirty = 1 AND user_id = ?`,
      [userId],
    );
    total += row?.n ?? 0;
  }
  return total;
}
