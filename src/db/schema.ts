/**
 * SQLite 스키마. 버전은 PRAGMA user_version 으로 관리한다.
 *
 * 규칙
 * - PK 는 항상 TEXT(uuid). 서버(Postgres)와 같은 id 를 쓰기 위해 정수 rowid 를 쓰지 않는다.
 * - 모든 동기화 대상 테이블은 user_id / updated_at / deleted_at / dirty 를 갖는다.
 * - 삭제는 tombstone(deleted_at) 이 기본. 하드 삭제는 동기화 완료 후 청소 단계에서만.
 * - boolean 은 INTEGER 0/1.
 */

export const DATABASE_NAME = 'soezil.db';
export const DATABASE_VERSION = 1;

/** 동기화 대상 테이블 목록. push/pull 이 이 순서대로 처리한다(부모 → 자식). */
export const SYNC_TABLES = [
  'profile',
  'exercises',
  'routine_folders',
  'routines',
  'routine_items',
  'sessions',
  'session_exercises',
  'session_sets',
  'body_logs',
] as const;

export type SyncTable = (typeof SYNC_TABLES)[number];

const V1 = /* sql */ `
CREATE TABLE IF NOT EXISTS profile (
  id                TEXT PRIMARY KEY NOT NULL,
  user_id           TEXT NOT NULL,
  nickname          TEXT NOT NULL DEFAULT '',
  gender            TEXT,
  birth_year        INTEGER,
  height_cm         REAL,
  unit              TEXT NOT NULL DEFAULT 'kg',
  goal              TEXT,
  weekly_goal_days  INTEGER NOT NULL DEFAULT 4,
  avatar_emoji      TEXT,
  updated_at        INTEGER NOT NULL,
  deleted_at        INTEGER,
  dirty             INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_profile_user ON profile(user_id);

CREATE TABLE IF NOT EXISTS exercises (
  id                 TEXT PRIMARY KEY NOT NULL,
  user_id            TEXT NOT NULL,
  name               TEXT NOT NULL,
  name_en            TEXT,
  body_part          TEXT NOT NULL,
  secondary          TEXT NOT NULL DEFAULT '[]',
  equipment          TEXT NOT NULL,
  track_type         TEXT NOT NULL DEFAULT 'weightReps',
  bodyweight_factor  REAL,
  is_custom          INTEGER NOT NULL DEFAULT 0,
  is_favorite        INTEGER NOT NULL DEFAULT 0,
  instructions       TEXT,
  sort_order         INTEGER NOT NULL DEFAULT 0,
  updated_at         INTEGER NOT NULL,
  deleted_at         INTEGER,
  dirty              INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_exercises_part ON exercises(body_part);
CREATE INDEX IF NOT EXISTS ix_exercises_user ON exercises(user_id);
CREATE INDEX IF NOT EXISTS ix_exercises_name ON exercises(name);
CREATE INDEX IF NOT EXISTS ix_exercises_dirty ON exercises(dirty);

CREATE TABLE IF NOT EXISTS routine_folders (
  id          TEXT PRIMARY KEY NOT NULL,
  user_id     TEXT NOT NULL,
  name        TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  updated_at  INTEGER NOT NULL,
  deleted_at  INTEGER,
  dirty       INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS ix_folders_user ON routine_folders(user_id);

CREATE TABLE IF NOT EXISTS routines (
  id                 TEXT PRIMARY KEY NOT NULL,
  user_id            TEXT NOT NULL,
  folder_id          TEXT,
  name               TEXT NOT NULL,
  memo               TEXT,
  color              TEXT,
  sort_order         INTEGER NOT NULL DEFAULT 0,
  last_performed_at  INTEGER,
  updated_at         INTEGER NOT NULL,
  deleted_at         INTEGER,
  dirty              INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS ix_routines_user ON routines(user_id, deleted_at);
CREATE INDEX IF NOT EXISTS ix_routines_folder ON routines(folder_id);

CREATE TABLE IF NOT EXISTS routine_items (
  id              TEXT PRIMARY KEY NOT NULL,
  user_id         TEXT NOT NULL,
  routine_id      TEXT NOT NULL,
  exercise_id     TEXT NOT NULL,
  sort_order      INTEGER NOT NULL DEFAULT 0,
  target_sets     INTEGER NOT NULL DEFAULT 3,
  target_reps     TEXT,
  target_weight   REAL,
  rest_sec        INTEGER NOT NULL DEFAULT 90,
  memo            TEXT,
  superset_group  INTEGER,
  updated_at      INTEGER NOT NULL,
  deleted_at      INTEGER,
  dirty           INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS ix_ritems_routine ON routine_items(routine_id, sort_order);

CREATE TABLE IF NOT EXISTS sessions (
  id            TEXT PRIMARY KEY NOT NULL,
  user_id       TEXT NOT NULL,
  routine_id    TEXT,
  name          TEXT NOT NULL,
  started_at    INTEGER NOT NULL,
  ended_at      INTEGER,
  duration_sec  INTEGER NOT NULL DEFAULT 0,
  memo          TEXT,
  feeling       INTEGER,
  body_weight   REAL,
  total_volume  REAL NOT NULL DEFAULT 0,
  total_sets    INTEGER NOT NULL DEFAULT 0,
  total_reps    INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'active',
  updated_at    INTEGER NOT NULL,
  deleted_at    INTEGER,
  dirty         INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS ix_sessions_user_time ON sessions(user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS ix_sessions_status ON sessions(status);

CREATE TABLE IF NOT EXISTS session_exercises (
  id              TEXT PRIMARY KEY NOT NULL,
  user_id         TEXT NOT NULL,
  session_id      TEXT NOT NULL,
  exercise_id     TEXT NOT NULL,
  sort_order      INTEGER NOT NULL DEFAULT 0,
  memo            TEXT,
  rest_sec        INTEGER NOT NULL DEFAULT 90,
  superset_group  INTEGER,
  updated_at      INTEGER NOT NULL,
  deleted_at      INTEGER,
  dirty           INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS ix_sex_session ON session_exercises(session_id, sort_order);
CREATE INDEX IF NOT EXISTS ix_sex_exercise ON session_exercises(exercise_id);

CREATE TABLE IF NOT EXISTS session_sets (
  id                   TEXT PRIMARY KEY NOT NULL,
  user_id              TEXT NOT NULL,
  session_exercise_id  TEXT NOT NULL,
  set_no               INTEGER NOT NULL DEFAULT 1,
  set_type             TEXT NOT NULL DEFAULT 'normal',
  weight               REAL,
  reps                 INTEGER,
  duration_sec         INTEGER,
  distance_m           REAL,
  kcal                 REAL,
  rpe                  REAL,
  done                 INTEGER NOT NULL DEFAULT 0,
  completed_at         INTEGER,
  updated_at           INTEGER NOT NULL,
  deleted_at           INTEGER,
  dirty                INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS ix_sets_sex ON session_sets(session_exercise_id, set_no);

CREATE TABLE IF NOT EXISTS body_logs (
  id           TEXT PRIMARY KEY NOT NULL,
  user_id      TEXT NOT NULL,
  date         TEXT NOT NULL,
  weight       REAL,
  body_fat     REAL,
  muscle_mass  REAL,
  memo         TEXT,
  updated_at   INTEGER NOT NULL,
  deleted_at   INTEGER,
  dirty        INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_body_user_date ON body_logs(user_id, date);

CREATE TABLE IF NOT EXISTS sync_state (
  key    TEXT PRIMARY KEY NOT NULL,
  value  TEXT
);
`;

/**
 * 버전별 마이그레이션. 인덱스 = 적용 후 도달하는 버전.
 * 새 버전 추가 시 배열 끝에 push 하고 DATABASE_VERSION 을 올린다.
 */
export const MIGRATIONS: readonly string[] = [V1];
