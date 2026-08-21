-- ============================================================================
-- 쇠질 마스터 — Supabase(Postgres) 스키마
--
-- 사용법: Supabase 대시보드 > SQL Editor 에 이 파일 전체를 붙여넣고 실행한다.
--         두 번 실행해도 안전하다(모든 구문이 멱등).
--
-- 설계 메모
-- - id 는 클라이언트(SQLite)가 만든 uuid 문자열을 그대로 쓴다. 그래서 text PK.
--   서버가 id 를 새로 발급하면 오프라인에서 만든 행과 짝을 맞출 수 없다.
-- - 시각은 전부 bigint(epoch milliseconds). 클라이언트와 단위를 하나로 맞춘다.
-- - 삭제는 deleted_at tombstone. 실제 DELETE 는 하지 않는다(다른 기기가 삭제를 못 알아챈다).
-- - dirty 컬럼은 로컬 전용이므로 서버에는 없다.
-- - 모든 테이블에 RLS 를 켜고 auth.uid() = user_id 로 잠근다. anon key 가 노출돼도
--   남의 데이터는 못 읽는다.
-- ============================================================================

-- ── 프로필 ───────────────────────────────────────────────────────────────────
create table if not exists public.profile (
  id                text primary key,
  user_id           uuid not null references auth.users (id) on delete cascade,
  nickname          text not null default '',
  gender            text,
  birth_year        integer,
  height_cm         real,
  unit              text not null default 'kg',
  goal              text,
  weekly_goal_days  integer not null default 4,
  avatar_emoji      text,
  updated_at        bigint not null,
  deleted_at        bigint
);
create unique index if not exists ux_profile_user on public.profile (user_id);

-- ── 운동 종목(사용자가 직접 만든 것만 올라온다) ───────────────────────────────
create table if not exists public.exercises (
  id                 text primary key,
  user_id            uuid not null references auth.users (id) on delete cascade,
  name               text not null,
  name_en            text,
  body_part          text not null,
  secondary          jsonb not null default '[]'::jsonb,
  equipment          text not null,
  track_type         text not null default 'weightReps',
  bodyweight_factor  real,
  is_custom          boolean not null default true,
  is_favorite        boolean not null default false,
  instructions       text,
  sort_order         integer not null default 0,
  updated_at         bigint not null,
  deleted_at         bigint
);

-- ── 루틴 ─────────────────────────────────────────────────────────────────────
create table if not exists public.routine_folders (
  id          text primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  name        text not null,
  sort_order  integer not null default 0,
  updated_at  bigint not null,
  deleted_at  bigint
);

create table if not exists public.routines (
  id                 text primary key,
  user_id            uuid not null references auth.users (id) on delete cascade,
  folder_id          text,
  name               text not null,
  memo               text,
  color              text,
  sort_order         integer not null default 0,
  last_performed_at  bigint,
  updated_at         bigint not null,
  deleted_at         bigint
);

create table if not exists public.routine_items (
  id              text primary key,
  user_id         uuid not null references auth.users (id) on delete cascade,
  routine_id      text not null,
  exercise_id     text not null,
  sort_order      integer not null default 0,
  target_sets     integer not null default 3,
  target_reps     text,
  target_weight   real,
  rest_sec        integer not null default 90,
  memo            text,
  superset_group  integer,
  updated_at      bigint not null,
  deleted_at      bigint
);

-- ── 운동 세션 ────────────────────────────────────────────────────────────────
-- 주의: routine_id / exercise_id 에 FK 를 걸지 않는다. 동기화 순서가 어긋나
-- 자식이 부모보다 먼저 도착하면 FK 위반으로 배치 전체가 실패하기 때문이다.
create table if not exists public.sessions (
  id            text primary key,
  user_id       uuid not null references auth.users (id) on delete cascade,
  routine_id    text,
  name          text not null,
  started_at    bigint not null,
  ended_at      bigint,
  duration_sec  integer not null default 0,
  memo          text,
  feeling       integer,
  body_weight   real,
  total_volume  real not null default 0,
  total_sets    integer not null default 0,
  total_reps    integer not null default 0,
  status        text not null default 'done',
  updated_at    bigint not null,
  deleted_at    bigint
);

create table if not exists public.session_exercises (
  id              text primary key,
  user_id         uuid not null references auth.users (id) on delete cascade,
  session_id      text not null,
  exercise_id     text not null,
  sort_order      integer not null default 0,
  memo            text,
  rest_sec        integer not null default 90,
  superset_group  integer,
  updated_at      bigint not null,
  deleted_at      bigint
);

create table if not exists public.session_sets (
  id                   text primary key,
  user_id              uuid not null references auth.users (id) on delete cascade,
  session_exercise_id  text not null,
  set_no               integer not null default 1,
  set_type             text not null default 'normal',
  weight               real,
  reps                 integer,
  duration_sec         integer,
  distance_m           real,
  kcal                 real,
  rpe                  real,
  done                 boolean not null default false,
  completed_at         bigint,
  updated_at           bigint not null,
  deleted_at           bigint
);

-- ── 신체 기록 ────────────────────────────────────────────────────────────────
create table if not exists public.body_logs (
  id           text primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  date         text not null,
  weight       real,
  body_fat     real,
  muscle_mass  real,
  memo         text,
  updated_at   bigint not null,
  deleted_at   bigint
);
create unique index if not exists ux_body_user_date on public.body_logs (user_id, date);

-- ── 동기화용 인덱스 ──────────────────────────────────────────────────────────
-- pull 은 항상 "내 행 중 updated_at 이 커서보다 큰 것"을 오름차순으로 읽는다.
create index if not exists ix_exercises_sync         on public.exercises (user_id, updated_at);
create index if not exists ix_folders_sync           on public.routine_folders (user_id, updated_at);
create index if not exists ix_routines_sync          on public.routines (user_id, updated_at);
create index if not exists ix_routine_items_sync     on public.routine_items (user_id, updated_at);
create index if not exists ix_sessions_sync          on public.sessions (user_id, updated_at);
create index if not exists ix_session_ex_sync        on public.session_exercises (user_id, updated_at);
create index if not exists ix_session_sets_sync      on public.session_sets (user_id, updated_at);
create index if not exists ix_body_logs_sync         on public.body_logs (user_id, updated_at);
create index if not exists ix_profile_sync           on public.profile (user_id, updated_at);

-- 조회 편의용
create index if not exists ix_routine_items_routine  on public.routine_items (routine_id);
create index if not exists ix_session_ex_session     on public.session_exercises (session_id);
create index if not exists ix_session_sets_parent    on public.session_sets (session_exercise_id);
create index if not exists ix_sessions_started       on public.sessions (user_id, started_at desc);

-- ============================================================================
-- RLS: 내 행만 읽고 쓴다.
--
-- do 블록으로 감싼 이유: create policy 에는 if not exists 가 없어서, 이 파일을
-- 다시 실행하면 "policy already exists" 로 죽는다. 먼저 drop 하고 다시 만든다.
-- ============================================================================
do $$
declare
  t text;
begin
  foreach t in array array[
    'profile', 'exercises', 'routine_folders', 'routines', 'routine_items',
    'sessions', 'session_exercises', 'session_sets', 'body_logs'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);

    execute format('drop policy if exists %I on public.%I', t || '_select_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete_own', t);

    execute format(
      'create policy %I on public.%I for select using (auth.uid() = user_id)',
      t || '_select_own', t
    );
    execute format(
      'create policy %I on public.%I for insert with check (auth.uid() = user_id)',
      t || '_insert_own', t
    );
    execute format(
      'create policy %I on public.%I for update using (auth.uid() = user_id) with check (auth.uid() = user_id)',
      t || '_update_own', t
    );
    execute format(
      'create policy %I on public.%I for delete using (auth.uid() = user_id)',
      t || '_delete_own', t
    );
  end loop;
end
$$;
