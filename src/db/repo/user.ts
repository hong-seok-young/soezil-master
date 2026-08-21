/**
 * 현재 데이터 소유자(user_id) 관리.
 *
 * 모든 repo 가 쿼리를 만들 때마다 이 값을 읽으므로 비동기가 되면 안 된다. kv(expo-sqlite/kv-store)의
 * 동기 API 로 한 번 읽어 모듈 스코프에 캐시하고, 이후에는 setCurrentUserId() 로만 바뀐다.
 */
import { SYNC_TABLES } from '@/db/schema';
import { first, nowMs, run, tx } from '@/db/sql';
import { getItem, removeItem, setItem } from '@/lib/kv';
import { LOCAL_USER } from '@/types/models';

const KV_KEY = 'auth.userId';

/** null = 아직 kv 를 읽지 않음. 'local' 도 정상적인 캐시 값이라 별도 플래그가 필요하다. */
let cached: string | null = null;

/** 현재 데이터 소유자. 로그인 전엔 'local'. */
export function currentUserId(): string {
  if (cached === null) {
    const stored = getItem(KV_KEY);
    cached = stored != null && stored.length > 0 ? stored : LOCAL_USER;
  }
  return cached;
}

/** 로그인/로그아웃 시 sync 계층이 호출한다. kv 에 저장해 재시작 후에도 유지된다. */
export function setCurrentUserId(id: string): void {
  const next = id.trim();
  const value = next.length > 0 ? next : LOCAL_USER;
  cached = value;
  // 로그아웃(=local)은 키를 지워 둔다. 다음 실행에서 기본값 경로를 그대로 타게 하기 위함.
  if (value === LOCAL_USER) removeItem(KV_KEY);
  else setItem(KV_KEY, value);
}

/** 로그인 상태인지(= 클라우드 동기화 대상인지). */
export function isLocalOnly(): boolean {
  return currentUserId() === LOCAL_USER;
}

/**
 * 테이블별 추가 조건.
 * exercises 는 커스텀 운동만 승격시킨다. 기본 운동은 user_id 가 'global' 이라 어차피 걸리지 않지만,
 * 조건을 명시해 두면 나중에 로컬에서 만든 기본 운동 변형이 섞여도 안전하다.
 */
const EXTRA_WHERE: Partial<Record<(typeof SYNC_TABLES)[number], string>> = {
  exercises: 'AND is_custom = 1',
};

/**
 * 'local' 로 쌓인 행을 실제 user id 로 승격시키고 전부 dirty 로 만든다. 옮긴 행 수를 반환.
 *
 * UNIQUE 인덱스가 걸린 두 테이블은 단순 UPDATE 로 옮길 수 없어 따로 처리한다.
 * - profile: UNIQUE(user_id). 계정 쪽 프로필이 이미 있으면 그것을 정본으로 두고 로컬 행은 지운다.
 * - body_logs: UNIQUE(user_id, date). 같은 날짜가 겹치면 계정 쪽 기록을 남기고 로컬 행만 tombstone.
 */
export async function claimLocalRows(userId: string): Promise<number> {
  const target = userId.trim();
  // 자기 자신으로의 승격은 의미가 없고, 'local' 로 되돌리는 것도 이 함수의 일이 아니다.
  if (target.length === 0 || target === LOCAL_USER) return 0;

  const now = nowMs();
  let moved = 0;

  await tx(async () => {
    for (const table of SYNC_TABLES) {
      if (table === 'profile') {
        moved += await claimProfile(target, now);
        continue;
      }
      if (table === 'body_logs') {
        moved += await claimBodyLogs(target, now);
        continue;
      }
      // 테이블명은 SYNC_TABLES 의 리터럴만 들어오므로 보간에 주입 위험이 없다(SQLite 는 테이블명 바인딩 불가).
      const result = await run(
        `UPDATE ${table} SET user_id = ?, dirty = 1, updated_at = ? WHERE user_id = ? ${EXTRA_WHERE[table] ?? ''}`,
        [target, now, LOCAL_USER],
      );
      moved += result.changes;
    }
  });

  return moved;
}

/**
 * 프로필 승격. UNIQUE 인덱스가 deleted_at 을 보지 않으므로 tombstone 된 행도 자리를 차지한다.
 * 그래서 충돌하는 로컬 행은 tombstone 대신 완전히 지운다(서버에 올라간 적이 없어 잃을 것이 없다).
 */
async function claimProfile(target: string, now: number): Promise<number> {
  const occupied = await first<{ one: number }>('SELECT 1 AS one FROM profile WHERE user_id = ?', [
    target,
  ]);
  if (occupied) {
    await run('DELETE FROM profile WHERE user_id = ?', [LOCAL_USER]);
    return 0;
  }
  const result = await run(
    'UPDATE profile SET user_id = ?, dirty = 1, updated_at = ? WHERE user_id = ?',
    [target, now, LOCAL_USER],
  );
  return result.changes;
}

/**
 * 체중/체성분 기록 승격. 같은 날짜가 계정 쪽에 이미 있으면(tombstone 된 행 포함) 옮길 수 없으므로
 * 로컬 행을 tombstone 해서 목록에서만 감춘다. user_id 는 'local' 로 남으니 서버로 올라가지 않는다.
 */
async function claimBodyLogs(target: string, now: number): Promise<number> {
  await run(
    `UPDATE body_logs SET deleted_at = ?, updated_at = ?, dirty = 1
     WHERE user_id = ? AND deleted_at IS NULL
       AND date IN (SELECT date FROM body_logs WHERE user_id = ?)`,
    [now, now, LOCAL_USER, target],
  );
  const result = await run(
    `UPDATE body_logs SET user_id = ?, dirty = 1, updated_at = ?
     WHERE user_id = ? AND deleted_at IS NULL`,
    [target, now, LOCAL_USER],
  );
  return result.changes;
}
