/**
 * 신체 기록(체중·체지방·골격근량) repo.
 *
 * `body_logs` 는 (user_id, date) 가 UNIQUE 다. 하루에 두 번 재도 한 행만 남는다.
 * 그래서 저장은 항상 `ON CONFLICT(user_id, date) DO UPDATE` 로 처리하고,
 * **인자로 준 필드만** 갱신한다(체중만 입력했을 때 어제 적어둔 체지방이 지워지면 안 된다).
 */
import { currentUserId } from '@/db/repo/user';
import { all, first, nowMs, run, toBool, type SQLParam } from '@/db/sql';
import { addDays, dateKey, fromDateKey } from '@/lib/date';
import { newId } from '@/lib/id';
import type { BodyLog } from '@/types/models';

const BODY_COLS =
  'id, user_id, date, weight, body_fat, muscle_mass, memo, updated_at, deleted_at, dirty';

/** 부분 갱신 대상 컬럼. id/user_id/date 와 동기화 컬럼은 따로 다룬다. */
const VALUE_COLUMNS = ['weight', 'body_fat', 'muscle_mass', 'memo'] as const;
type ValueColumn = (typeof VALUE_COLUMNS)[number];

/** 체중 추이 기본 조회 범위(일). */
const DEFAULT_TREND_DAYS = 90;

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

type BodyLogRow = {
  id: string;
  user_id: string;
  date: string;
  weight: number | null;
  body_fat: number | null;
  muscle_mass: number | null;
  memo: string | null;
  updated_at: number;
  deleted_at: number | null;
  dirty: number;
};

function mapRow(r: BodyLogRow): BodyLog {
  return {
    id: r.id,
    userId: r.user_id,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
    dirty: toBool(r.dirty),
    date: r.date,
    weight: r.weight,
    bodyFat: r.body_fat,
    muscleMass: r.muscle_mass,
    memo: r.memo,
  };
}

/**
 * 'YYYY-MM-DD' 만 허용한다. 형식이 틀린 값을 그대로 저장하면 UNIQUE 인덱스가 같은 날을
 * 다른 날로 취급하고, 문자열 비교로 도는 기간 조회(`date >= ?`)까지 조용히 망가진다.
 */
function assertDateKey(date: string): string {
  const trimmed = date.trim();
  if (!DATE_KEY_PATTERN.test(trimmed)) {
    throw new Error(`날짜 형식이 올바르지 않습니다: ${date} ('YYYY-MM-DD' 이어야 합니다)`);
  }
  return trimmed;
}

/** 0 이하·NaN 은 '값 없음'으로 본다. 0kg 체중이 그래프에 찍히면 추이가 무너진다. */
function positiveOrNull(v: number | null | undefined): number | null {
  if (v == null || !Number.isFinite(v) || v <= 0) return null;
  return v;
}

function memoOrNull(v: string | null | undefined): string | null {
  if (v == null) return null;
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/* ────────────────────────────────── 조회 ────────────────────────────────── */

/** 최신 날짜부터. limit 을 주지 않으면 전부 반환한다(하루 한 행이라 양이 크지 않다). */
export async function listBodyLogs(limit?: number): Promise<BodyLog[]> {
  const params: SQLParam[] = [currentUserId()];
  let limitClause = '';
  if (limit != null && Number.isFinite(limit) && limit > 0) {
    limitClause = ' LIMIT ?';
    params.push(Math.floor(limit));
  }

  const rows = await all<BodyLogRow>(
    `SELECT ${BODY_COLS} FROM body_logs
     WHERE user_id = ? AND deleted_at IS NULL
     ORDER BY date DESC${limitClause}`,
    params,
  );
  return rows.map(mapRow);
}

export async function getBodyLog(date: string): Promise<BodyLog | null> {
  const row = await first<BodyLogRow>(
    `SELECT ${BODY_COLS} FROM body_logs
     WHERE user_id = ? AND date = ? AND deleted_at IS NULL`,
    [currentUserId(), assertDateKey(date)],
  );
  return row ? mapRow(row) : null;
}

/* ────────────────────────────────── 저장 ────────────────────────────────── */

/**
 * 같은 날짜면 덮어쓴다(unique index (user_id, date)).
 *
 * 부분 갱신이다. `undefined` 인 필드는 기존 값을 그대로 두고, 명시적으로 `null` 을 준 필드만 비운다.
 */
export async function upsertBodyLog(input: {
  date: string;
  weight?: number | null;
  bodyFat?: number | null;
  muscleMass?: number | null;
  memo?: string | null;
}): Promise<BodyLog> {
  const userId = currentUserId();
  const date = assertDateKey(input.date);
  const now = nowMs();

  // undefined = 건드리지 않음, null = 비움. 둘을 구분해야 하므로 Map 으로 '준 것'만 모은다.
  const provided = new Map<ValueColumn, SQLParam>();
  if (input.weight !== undefined) provided.set('weight', positiveOrNull(input.weight));
  if (input.bodyFat !== undefined) provided.set('body_fat', positiveOrNull(input.bodyFat));
  if (input.muscleMass !== undefined) {
    provided.set('muscle_mass', positiveOrNull(input.muscleMass));
  }
  if (input.memo !== undefined) provided.set('memo', memoOrNull(input.memo));

  const assignments = VALUE_COLUMNS.map((col) => {
    if (provided.has(col)) return `${col} = excluded.${col}`;
    // 안 준 필드는 유지. 단 tombstone 을 되살리는 경우엔 지운 기록의 잔값을 물려주지 않는다.
    return `${col} = CASE WHEN body_logs.deleted_at IS NULL THEN body_logs.${col} ELSE NULL END`;
  });
  assignments.push('updated_at = excluded.updated_at', 'deleted_at = NULL', 'dirty = 1');

  const insertParams: SQLParam[] = [
    newId(),
    userId,
    date,
    ...VALUE_COLUMNS.map((col) => provided.get(col) ?? null),
    now,
  ];

  await run(
    `INSERT INTO body_logs (id, user_id, date, ${VALUE_COLUMNS.join(', ')}, updated_at, deleted_at, dirty)
     VALUES (?, ?, ?, ${VALUE_COLUMNS.map(() => '?').join(', ')}, ?, NULL, 1)
     ON CONFLICT(user_id, date) DO UPDATE SET ${assignments.join(', ')}`,
    insertParams,
  );

  // 충돌이 났으면 기존 행 id 가 유지되므로, 방금 만든 id 를 믿지 않고 다시 읽어서 돌려준다.
  const saved = await first<BodyLogRow>(
    `SELECT ${BODY_COLS} FROM body_logs WHERE user_id = ? AND date = ?`,
    [userId, date],
  );
  if (!saved) throw new Error('신체 기록을 저장하지 못했습니다.');
  return mapRow(saved);
}

export async function deleteBodyLog(id: string): Promise<void> {
  const now = nowMs();
  await run(
    `UPDATE body_logs SET deleted_at = ?, updated_at = ?, dirty = 1
     WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
    [now, now, id, currentUserId()],
  );
}

/* ─────────────────────────────── 파생 조회 ──────────────────────────────── */

/** 가장 최근 체중(kg). 맨몸 볼륨 계산 기본값. */
export async function getLatestBodyWeight(): Promise<number | null> {
  const row = await first<{ weight: number | null }>(
    `SELECT weight FROM body_logs
     WHERE user_id = ? AND deleted_at IS NULL AND weight IS NOT NULL
     ORDER BY date DESC
     LIMIT 1`,
    [currentUserId()],
  );
  return row?.weight ?? null;
}

/** 체중 추이 그래프용. 체중이 비어 있는 기록은 제외하고, 오래된 것부터 반환한다. */
export async function getWeightTrend(
  days = DEFAULT_TREND_DAYS,
): Promise<{ t: number; value: number }[]> {
  const span = Number.isFinite(days) && days > 0 ? Math.floor(days) : DEFAULT_TREND_DAYS;
  // 오늘을 포함해 span 일. date 는 'YYYY-MM-DD' 라 문자열 비교로 그대로 범위 조회가 된다.
  const since = dateKey(addDays(new Date(), -(span - 1)));

  const rows = await all<{ date: string; weight: number }>(
    `SELECT date, weight FROM body_logs
     WHERE user_id = ? AND deleted_at IS NULL AND weight IS NOT NULL AND date >= ?
     ORDER BY date ASC`,
    [currentUserId(), since],
  );

  return rows.map((row) => ({ t: fromDateKey(row.date).getTime(), value: row.weight }));
}
