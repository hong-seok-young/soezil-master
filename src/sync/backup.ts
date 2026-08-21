/**
 * 계정 없이 쓰는 JSON 파일 백업.
 *
 * Supabase 를 안 붙였거나 로그인하지 않은 사용자도 기기를 바꿀 때 기록을 옮길 수 있어야 한다.
 * 그래서 동기화와 완전히 독립적인 "파일 한 개" 백업을 제공한다.
 *
 * 파일 형식은 서버 표현(boolean, jsonb 배열)과 같게 맞춰 두었다. 같은 mapping 코드를 재사용해
 * 변환 규칙이 두 곳으로 갈라지지 않게 하려는 의도다.
 *
 * SDK 57 의 expo-file-system 은 File/Directory/Paths 클래스 API 다.
 * 옛 `FileSystem.writeAsStringAsync` 계열은 `expo-file-system/legacy` 로 옮겨졌고,
 * 기본 경로에서 호출하면 런타임에 throw 하므로 쓰지 않는다.
 */
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { currentUserId } from '@/db/repo/user';
import { SYNC_TABLES, type SyncTable } from '@/db/schema';
import { all, buildUpsert, run, tx, type SQLParam } from '@/db/sql';
import { format } from '@/lib/date';
import { hasValidId, selectColumns, toLocalRow, toServerRow, type Row } from '@/sync/mapping';
import { GLOBAL_OWNER } from '@/types/models';

/** 백업 파일 포맷 버전. 형식이 바뀌면 올린다(읽을 때 하위 호환을 확인한다). */
export const BACKUP_VERSION = 1;

const APP_NAME = '쇠질 마스터';
/** IN (...) 파라미터 개수 상한을 넘지 않도록 나눠서 조회한다. */
const ID_CHUNK = 400;

export type BackupFile = {
  version: number;
  exportedAt: number;
  app: string;
  tables: Partial<Record<SyncTable, Record<string, unknown>[]>>;
};

/* ─────────────────────────────── 내보내기 ────────────────────────────────── */

/**
 * 모든 사용자 데이터를 JSON 한 파일로 만들어 캐시 디렉터리에 쓰고 공유 시트를 띄운다.
 * 기본 제공 운동(`user_id = 'global'`)은 앱이 어디서든 다시 만들어 주므로 제외한다.
 * @returns 만들어진 파일의 경로(file:// URI)
 */
export async function exportBackup(): Promise<string> {
  const tables: Partial<Record<SyncTable, Record<string, unknown>[]>> = {};

  for (const table of SYNC_TABLES) {
    const rows =
      table === 'exercises'
        ? await all<Row>(`SELECT ${selectColumns(table)} FROM exercises WHERE user_id <> ?`, [
            GLOBAL_OWNER,
          ])
        : await all<Row>(`SELECT ${selectColumns(table)} FROM ${table}`);
    tables[table] = rows.map((row) => toServerRow(table, row));
  }

  const payload: BackupFile = {
    version: BACKUP_VERSION,
    exportedAt: Date.now(),
    app: APP_NAME,
    tables,
  };

  const fileName = `쇠질마스터-백업-${format(Date.now(), 'yyyyMMdd-HHmm')}.json`;
  const file = new File(Paths.cache, fileName);
  // 같은 분(minute)에 두 번 내보내면 이름이 겹친다. 남아 있는 파일은 지우고 새로 만든다.
  if (file.exists) file.delete();
  file.create({ intermediates: true, overwrite: true });
  // 들여쓰기 없이 쓴다. 기록이 몇 년 쌓이면 파일이 커지고, 사람이 읽을 파일도 아니다.
  file.write(JSON.stringify(payload));

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, {
      mimeType: 'application/json',
      UTI: 'public.json',
      dialogTitle: '쇠질 마스터 백업 내보내기',
    });
  }

  return file.uri;
}

/* ─────────────────────────────── 가져오기 ────────────────────────────────── */

type ParsedBackup = { version: number; tables: Record<string, unknown> };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 사용자가 아무 파일이나 고를 수 있으므로, 쓰기 전에 형식을 꼼꼼히 확인한다. */
function parseBackup(raw: string): ParsedBackup {
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch {
    throw new Error('JSON 파일이 아닙니다. 쇠질 마스터에서 내보낸 백업 파일을 선택해 주세요.');
  }

  if (!isPlainObject(decoded)) {
    throw new Error('백업 파일 형식이 올바르지 않습니다.');
  }

  const version = decoded.version;
  if (typeof version !== 'number' || !Number.isFinite(version)) {
    throw new Error('쇠질 마스터 백업 파일이 아닙니다. (버전 정보 없음)');
  }
  if (version > BACKUP_VERSION) {
    throw new Error('앱보다 새로운 버전의 백업 파일입니다. 앱을 최신 버전으로 업데이트해 주세요.');
  }
  if (!isPlainObject(decoded.tables)) {
    throw new Error('백업 파일에 복원할 데이터가 없습니다.');
  }

  return { version, tables: decoded.tables };
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** 백업에 들어 있는 id 들의 현재 로컬 updated_at 을 모아 온다. */
async function localUpdatedAtMap(table: SyncTable, ids: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  for (const part of chunk(ids, ID_CHUNK)) {
    const placeholders = part.map(() => '?').join(', ');
    const rows = await all<{ id: string; updated_at: number }>(
      `SELECT id, updated_at FROM ${table} WHERE id IN (${placeholders})`,
      part as SQLParam[],
    );
    for (const row of rows) map.set(row.id, row.updated_at);
  }
  return map;
}

/**
 * 백업 파일을 골라 로컬에 병합한다.
 *
 * - id 가 겹치면 `updated_at` 이 큰 쪽을 남긴다(기존 기록을 통째로 날리지 않는다).
 * - 가져온 행의 소유자는 **현재 사용자**로 다시 쓴다. 로그아웃 상태에서 내보낸 파일('local')을
 *   로그인한 기기에서 가져와도 목록에 보여야 하기 때문이다.
 * - `dirty = 1` 로 넣어서 다음 동기화 때 서버로도 올라가게 한다.
 *
 * @returns 실제로 반영한 행 수. 사용자가 취소하면 0.
 */
export async function importBackup(): Promise<{ imported: number }> {
  const picked = await DocumentPicker.getDocumentAsync({
    // Android 기기/파일앱에 따라 .json 의 MIME 이 비어 있거나 octet-stream 인 경우가 있어
    // 와일드카드를 함께 넣어 두고, 내용은 parseBackup 에서 검증한다.
    type: ['application/json', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (picked.canceled) return { imported: 0 };

  const asset = picked.assets[0];
  if (!asset) return { imported: 0 };

  let raw: string;
  try {
    raw = await new File(asset.uri).text();
  } catch {
    throw new Error('파일을 읽을 수 없습니다. 다른 위치에 복사한 뒤 다시 시도해 주세요.');
  }

  const backup = parseBackup(raw);
  const userId = currentUserId();

  const writes: { sql: string; params: SQLParam[] }[] = [];
  for (const table of SYNC_TABLES) {
    const rows = backup.tables[table];
    if (!Array.isArray(rows)) continue;

    const candidates = rows.filter(isPlainObject).filter(hasValidId);
    if (candidates.length === 0) continue;

    const existing = await localUpdatedAtMap(
      table,
      candidates.map((row) => String(row.id)),
    );

    for (const row of candidates) {
      const incoming = typeof row.updated_at === 'number' ? row.updated_at : 0;
      const local = existing.get(String(row.id));
      if (local !== undefined && local >= incoming) continue;
      writes.push(buildUpsert(table, toLocalRow(table, row, { dirty: 1, userId })));
    }
  }

  if (writes.length === 0) return { imported: 0 };

  // 한 트랜잭션으로 넣는다. 중간에 실패하면 절반만 복원된 상태로 남지 않는다.
  await tx(async () => {
    for (const write of writes) {
      await run(write.sql, write.params);
    }
  });

  return { imported: writes.length };
}
