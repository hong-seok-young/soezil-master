/**
 * DB 싱글턴. React 밖(스토어/동기화 엔진)에서도 써야 하므로 모듈 스코프에 둔다.
 * openDatabaseSync 로 핸들만 즉시 만들고, 스키마 적용은 initDatabase() 에서 한다.
 */
import * as SQLite from 'expo-sqlite';

import { DATABASE_NAME, DATABASE_VERSION, MIGRATIONS } from './schema';

let handle: SQLite.SQLiteDatabase | null = null;
let initPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/** 열려 있는 DB 핸들. initDatabase() 이전에도 쿼리는 가능하지만 테이블이 없을 수 있다. */
export function db(): SQLite.SQLiteDatabase {
  handle ??= SQLite.openDatabaseSync(DATABASE_NAME);
  return handle;
}

/** 앱 시작 시 한 번 호출. 두 번 이상 불려도 같은 Promise 를 돌려준다. */
export function initDatabase(): Promise<SQLite.SQLiteDatabase> {
  initPromise ??= (async () => {
    const database = db();
    await database.execAsync(`PRAGMA journal_mode = 'wal';`);
    await database.execAsync('PRAGMA foreign_keys = ON;');

    const row = await database.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    let current = row?.user_version ?? 0;

    while (current < DATABASE_VERSION) {
      const sql = MIGRATIONS[current];
      if (!sql) break;
      await database.execAsync(sql);
      current += 1;
      // PRAGMA 는 파라미터 바인딩을 지원하지 않아 문자열 보간이 불가피하다.
      // current 는 위 루프에서만 증가하는 정수이므로 주입 위험은 없다.
      await database.execAsync(`PRAGMA user_version = ${current}`);
    }

    return database;
  })();
  return initPromise;
}

/** 테스트/초기화용. 모든 사용자 데이터를 지운다(기본 운동 목록은 남긴다). */
export async function wipeUserData(): Promise<void> {
  const database = db();
  await database.withExclusiveTransactionAsync(async (txn) => {
    await txn.execAsync(`
      DELETE FROM session_sets;
      DELETE FROM session_exercises;
      DELETE FROM sessions;
      DELETE FROM routine_items;
      DELETE FROM routines;
      DELETE FROM routine_folders;
      DELETE FROM body_logs;
      DELETE FROM profile;
      DELETE FROM exercises WHERE is_custom = 1;
      DELETE FROM sync_state;
    `);
  });
}
