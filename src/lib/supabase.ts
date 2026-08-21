/**
 * Supabase 클라이언트 (선택 기능).
 *
 * 이 앱의 단일 원본은 로컬 SQLite 다. 클라우드는 "있으면 좋은" 백업/동기화 계층이라서
 * 키가 없어도 앱은 100% 동작해야 한다. 그래서 여기서는 절대 throw 하지 않고,
 * 설정이 없으면 `getSupabase()` 가 조용히 null 을 돌려준다. 호출하는 쪽(sync/store)은
 * null 이면 클라우드 기능만 끄고 나머지는 그대로 진행한다.
 *
 * `EXPO_PUBLIC_` 접두어가 붙은 환경변수는 Expo 가 번들 시점에 문자열로 인라인한다.
 * 따라서 `process.env.EXPO_PUBLIC_...` 를 변수로 우회해 읽으면 값이 사라진다.
 * 반드시 아래처럼 프로퍼티 접근을 그대로 써야 한다.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { asyncStorageAdapter } from '@/lib/kv';

/** 빈 문자열/공백만 있는 값은 '설정 안 됨'으로 취급한다. */
function readEnv(value: string | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

const SUPABASE_URL = readEnv(process.env.EXPO_PUBLIC_SUPABASE_URL);
const SUPABASE_ANON_KEY = readEnv(process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY);

/** 클라이언트는 세션 상태(토큰 갱신 타이머)를 들고 있으므로 앱 전체에서 하나만 만든다. */
let client: SupabaseClient | null = null;

/** .env 에 URL 과 anon key 가 모두 있으면 true. false 면 앱은 완전 로컬 모드. */
export function isCloudConfigured(): boolean {
  return SUPABASE_URL !== null && SUPABASE_ANON_KEY !== null;
}

/** 설정이 없으면 null. 이 값이 null 이면 로그인·동기화 기능만 비활성화된다. */
export function getSupabase(): SupabaseClient | null {
  if (SUPABASE_URL === null || SUPABASE_ANON_KEY === null) return null;
  client ??= createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      // React Native 에는 localStorage 가 없으므로 kv(expo-sqlite/kv-store)를 세션 저장소로 쓴다.
      storage: asyncStorageAdapter,
      autoRefreshToken: true,
      persistSession: true,
      // 딥링크 URL 에서 토큰을 찾는 웹 전용 동작. 네이티브에서는 꺼야 한다.
      detectSessionInUrl: false,
    },
  });
  return client;
}

/** 설정 화면에서 "어느 프로젝트에 붙어 있는지" 보여줄 때 쓴다. 키는 노출하지 않는다. */
export function cloudProjectUrl(): string | null {
  return SUPABASE_URL;
}
