# 클라우드 백업·로그인 붙이기 (무료, 5분)

앱은 **키가 없어도 완전히 동작한다.** 운동 기록·루틴·통계는 전부 기기 안 SQLite 에 저장된다.
아래 설정은 "로그인하면 어느 기기에서든 내 기록이 보이는" 기능을 켜기 위한 것이다.

비용: Supabase 무료 티어(Postgres 500MB, 인증 월 5만 MAU)로 충분하다. 카드 등록도 필요 없다.
운동 기록은 한 사람이 10년을 써도 수십 MB 수준이다.

---

## 1. Supabase 프로젝트 만들기

1. https://supabase.com 에서 GitHub 계정으로 가입 → **New project**
2. 입력할 것
   - **Name**: `soezil-master` (아무 이름이나 무관)
   - **Database Password**: 아무 값. 이 앱에서는 쓰지 않지만 분실하면 복구가 번거로우니 저장해 둘 것
   - **Region**: `Northeast Asia (Seoul)` — 가까울수록 동기화가 빠르다
3. 프로비저닝에 1~2분 걸린다.

## 2. 테이블 만들기

1. 왼쪽 메뉴 **SQL Editor** → **New query**
2. 이 저장소의 [`supabase/schema.sql`](../supabase/schema.sql) **전체를 복사해 붙여넣고 Run**
3. `Success. No rows returned` 가 나오면 끝이다.

이 스크립트는 테이블 9개, 동기화용 인덱스, 그리고 **RLS 정책**을 만든다.
RLS 덕분에 `auth.uid() = user_id` 인 행만 접근 가능하므로, anon key 가 앱 번들에 들어가도
남의 기록은 읽히지 않는다. 스크립트는 멱등이라 여러 번 실행해도 안전하다.

## 3. 이메일 확인 끄기 (권장)

기본 설정에서는 회원가입 후 메일함의 확인 링크를 눌러야 로그인이 된다. 혼자 쓸 거면 꺼두는 게 편하다.

**Authentication → Sign In / Providers → Email** 에서 **Confirm email** 을 **끈다**.

## 4. 키 복사해서 `.env` 만들기

1. **Project Settings → API**
2. 두 값을 복사
   - **Project URL** → `EXPO_PUBLIC_SUPABASE_URL`
   - **API Keys** 의 `anon` / `public` 키 → `EXPO_PUBLIC_SUPABASE_ANON_KEY`
     (⚠️ `service_role` 키는 절대 쓰지 말 것. RLS 를 무시하는 관리자 키다.)
3. 프로젝트 루트에 `.env` 파일을 만든다 (`.env.example` 을 복사하면 된다):

```
EXPO_PUBLIC_SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOi...
```

`.env` 는 `.gitignore` 에 등록되어 있어 GitHub 에 올라가지 않는다.

## 5. 캐시 지우고 재시작

`EXPO_PUBLIC_*` 변수는 **번들 시점에 문자열로 박히기 때문에**, 서버를 그냥 재시작하면 예전 값이
남아 있다. 반드시 `-c` 로 캐시를 비운다:

```bash
npx expo start -c
```

## 6. 앱에서 가입

**마이 → 계정 · 동기화 → 회원가입**. 이메일/비밀번호(6자 이상)를 넣으면 된다.

가입 직후 **로그아웃 상태로 쌓아둔 기록이 그대로 내 계정으로 승격**된다
(`user_id = 'local'` 인 행을 실제 user id 로 바꾼 뒤 서버로 push). 그래서 "일단 써보다가
나중에 로그인"해도 데이터가 사라지지 않는다.

---

## 동작 방식 (요약)

- **로컬 SQLite 가 단일 원본.** 화면은 항상 로컬만 읽는다 → 비행기 모드에서도 100% 동작.
- **push**: `dirty = 1` 인 행을 200개씩 배치 upsert → 성공한 배치만 `dirty = 0` 으로 내린다.
- **pull**: 테이블별 `updated_at` 커서 이후 행을 500개씩 페이지네이션. **로컬이 더 최신이면
  덮어쓰지 않는다**(last-write-wins).
- **삭제**는 `deleted_at` tombstone 으로 전파한다. 실제 DELETE 를 하면 다른 기기가 삭제를 모른다.
- **기본 제공 운동 276개**는 `user_id = 'global'` 이라 서버로 올라가지 않는다. 직접 만든 운동만 동기화된다.

## 자주 겪는 문제

| 증상 | 원인 / 해결 |
| --- | --- |
| 앱에 로그인 화면이 아예 없다 | `.env` 가 없거나 값이 비어 있다. 4~5단계를 다시 확인하고 `npx expo start -c` |
| `.env` 를 만들었는데도 로컬 모드 | 캐시. **반드시 `-c`** 로 재시작 |
| 가입은 되는데 로그인이 안 된다 | 이메일 확인이 켜져 있다. 3단계로 끄거나 메일함의 링크를 누른다 |
| 동기화가 `error` 로 뜬다 | 2단계 SQL 을 실행하지 않았을 가능성이 크다. SQL Editor 에서 다시 Run |
| 다른 기기에 기록이 안 보인다 | 두 기기 모두 **같은 계정**으로 로그인했는지, 마이 화면에서 동기화를 한 번 눌렀는지 확인 |

## 클라우드 없이 백업만 하고 싶다면

**마이 → 데이터 → 백업 파일 내보내기** 를 쓰면 계정 없이도 전체 기록을 JSON 파일로 저장·공유할 수
있다. 새 기기에서 **백업 파일 불러오기** 로 복원한다.
