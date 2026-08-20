/**
 * repo 계층이 공유하는 얇은 쿼리 헬퍼.
 * - 컬럼명(snake_case) ↔ 모델 필드(camelCase) 변환
 * - boolean ↔ 0/1 변환
 * - tombstone/dirty 기본 처리
 */
import { db } from './client';

export type Row = Record<string, unknown>;

export function nowMs(): number {
  return Date.now();
}

export function toBool(v: unknown): boolean {
  return v === 1 || v === true;
}

export function fromBool(v: boolean | undefined | null): number {
  return v ? 1 : 0;
}

export function parseJsonArray<T>(v: unknown): T[] {
  if (typeof v !== 'string' || v.length === 0) return [];
  try {
    const parsed = JSON.parse(v);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

export async function all<T = Row>(sql: string, params: SQLParam[] = []): Promise<T[]> {
  return db().getAllAsync<T>(sql, params as never);
}

export async function first<T = Row>(sql: string, params: SQLParam[] = []): Promise<T | null> {
  return db().getFirstAsync<T>(sql, params as never);
}

export async function run(sql: string, params: SQLParam[] = []) {
  return db().runAsync(sql, params as never);
}

export async function tx(fn: () => Promise<void>): Promise<void> {
  await db().withTransactionAsync(fn);
}

export type SQLParam = string | number | null;

/** `INSERT INTO t (a,b) VALUES (?,?)` 를 객체로부터 만든다. */
export function buildInsert(table: string, data: Record<string, SQLParam>) {
  const keys = Object.keys(data);
  const sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`;
  return { sql, params: keys.map((k) => data[k]) };
}

/** `INSERT ... ON CONFLICT(id) DO UPDATE SET ...` (동기화 pull 에서 사용). */
export function buildUpsert(table: string, data: Record<string, SQLParam>, conflictKey = 'id') {
  const keys = Object.keys(data);
  const assignments = keys
    .filter((k) => k !== conflictKey)
    .map((k) => `${k} = excluded.${k}`)
    .join(', ');
  const sql =
    `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')}) ` +
    `ON CONFLICT(${conflictKey}) DO UPDATE SET ${assignments}`;
  return { sql, params: keys.map((k) => data[k]) };
}

/** `UPDATE t SET a=?, b=? WHERE id=?`. updated_at/dirty 를 자동으로 붙인다. */
export function buildUpdate(table: string, id: string, data: Record<string, SQLParam>) {
  const payload: Record<string, SQLParam> = { ...data, updated_at: nowMs(), dirty: 1 };
  const keys = Object.keys(payload);
  const sql = `UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`;
  return { sql, params: [...keys.map((k) => payload[k]), id] };
}
