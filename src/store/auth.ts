/**
 * 로그인/동기화 상태 스토어.
 *
 * 클라우드는 부가 기능이다. `.env` 에 Supabase 키가 없으면 `cloudEnabled = false`,
 * `syncStatus = 'disabled'` 로 두고 아무것도 시도하지 않는다. 화면은 이 두 값만 보고
 * "클라우드 백업" 섹션을 숨기거나 잠그면 된다.
 *
 * Supabase 가 돌려주는 오류 메시지는 영어라 그대로 보여줄 수 없다. 코드(code)를 우선으로,
 * 없으면 메시지 문구로 판단해 한국어로 바꿔 준다.
 */
import { create } from 'zustand';

import { claimLocalRows, setCurrentUserId } from '@/db/repo/user';
import { getJSON, removeItem, setJSON } from '@/lib/kv';
import { getSupabase, isCloudConfigured } from '@/lib/supabase';
import { SyncError, fullSync, resetSyncState, type SyncStatus } from '@/sync/engine';
import { LOCAL_USER } from '@/types/models';

const KV_LAST_SYNCED = 'sync.lastSyncedAt';
/** Supabase 기본 정책과 같은 값. 서버까지 갔다 오지 않고 미리 걸러 준다. */
const MIN_PASSWORD_LENGTH = 6;

const NETWORK_MESSAGE = '네트워크에 연결할 수 없습니다. 연결 상태를 확인한 뒤 다시 시도해 주세요.';
const CLOUD_DISABLED_MESSAGE =
  '클라우드 백업이 설정되지 않았습니다. docs/SUPABASE.md 를 참고해 .env 를 채워 주세요.';

export type AuthState = {
  userId: string | null;
  email: string | null;
  loading: boolean;
  syncStatus: SyncStatus;
  lastSyncedAt: number | null;
  cloudEnabled: boolean;
  errorMessage: string | null;
  init: () => Promise<void>;
  signUp: (email: string, password: string) => Promise<{ error: string | null }>;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  sync: () => Promise<void>;
};

/* ────────────────────────────── 오류 문구 변환 ───────────────────────────── */

const NETWORK_HINTS = [
  'network request failed',
  'failed to fetch',
  'fetch failed',
  'network error',
  'timeout',
  'timed out',
  'unable to resolve host',
  'connection',
];

function isNetworkFailure(text: string): boolean {
  const lower = text.toLowerCase();
  return NETWORK_HINTS.some((hint) => lower.includes(hint));
}

/** Supabase auth 오류 → 사용자에게 보여줄 한국어 문구. */
function translateAuthError(code: string | undefined, message: string): string {
  switch (code) {
    case 'invalid_credentials':
      return '이메일 또는 비밀번호가 올바르지 않습니다.';
    case 'user_already_exists':
    case 'email_exists':
      return '이미 등록된 이메일입니다. 로그인해 주세요.';
    case 'weak_password':
      return `비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상이어야 합니다.`;
    case 'email_not_confirmed':
      return '이메일 확인이 필요합니다. 받은 메일의 링크를 눌러 인증한 뒤 다시 시도해 주세요.';
    case 'email_address_invalid':
    case 'validation_failed':
      return '이메일 주소 형식이 올바르지 않습니다.';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.';
    case 'signup_disabled':
    case 'email_provider_disabled':
      return '이 프로젝트는 이메일 회원가입이 꺼져 있습니다. Supabase 설정을 확인해 주세요.';
    case 'user_not_found':
      return '등록되지 않은 계정입니다. 먼저 회원가입해 주세요.';
    default:
      break;
  }

  const lower = message.toLowerCase();
  if (isNetworkFailure(lower)) return NETWORK_MESSAGE;
  if (lower.includes('invalid login credentials')) return '이메일 또는 비밀번호가 올바르지 않습니다.';
  if (lower.includes('already registered') || lower.includes('already been registered')) {
    return '이미 등록된 이메일입니다. 로그인해 주세요.';
  }
  const lengthHint = /at least (\d+) characters/.exec(lower);
  if (lengthHint) return `비밀번호는 ${lengthHint[1]}자 이상이어야 합니다.`;
  if (lower.includes('email not confirmed')) {
    return '이메일 확인이 필요합니다. 받은 메일의 링크를 눌러 인증한 뒤 다시 시도해 주세요.';
  }
  if (lower.includes('unable to validate email address') || lower.includes('invalid email')) {
    return '이메일 주소 형식이 올바르지 않습니다.';
  }
  if (lower.includes('rate limit') || lower.includes('for security purposes')) {
    return '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.';
  }
  if (lower.includes('signups not allowed') || lower.includes('signup is disabled')) {
    return '이 프로젝트는 이메일 회원가입이 꺼져 있습니다. Supabase 설정을 확인해 주세요.';
  }
  return `로그인 처리 중 문제가 발생했습니다. (${message})`;
}

/** signIn/signUp 이 예외를 던진 경우(대부분 네트워크). */
function translateThrown(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (isNetworkFailure(raw)) return NETWORK_MESSAGE;
  return translateAuthError(undefined, raw);
}

/** 동기화 실패 → 표시 문구 + 오프라인 여부. */
function describeSyncFailure(error: unknown): { message: string; offline: boolean } {
  if (error instanceof SyncError) {
    if (isNetworkFailure(`${error.message} ${error.detail ?? ''}`)) {
      return { message: NETWORK_MESSAGE, offline: true };
    }
    return { message: error.detail ? `${error.message} ${error.detail}` : error.message, offline: false };
  }
  const raw = error instanceof Error ? error.message : String(error);
  if (isNetworkFailure(raw)) return { message: NETWORK_MESSAGE, offline: true };
  return { message: `동기화에 실패했습니다. (${raw})`, offline: false };
}

/* ────────────────────────────── 입력값 사전 검증 ─────────────────────────── */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateEmail(email: string): string | null {
  if (email.length === 0) return '이메일을 입력해 주세요.';
  if (!EMAIL_PATTERN.test(email)) return '이메일 주소 형식이 올바르지 않습니다.';
  return null;
}

/* ──────────────────────────────── 저장된 값 ──────────────────────────────── */

function readLastSyncedAt(): number | null {
  const raw = getJSON<unknown>(KV_LAST_SYNCED, null);
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

/** onAuthStateChange 구독은 앱 생애주기에 한 번만. init() 이 두 번 불려도 중복되지 않게 한다. */
let authSubscription: { unsubscribe: () => void } | null = null;

export const useAuth = create<AuthState>((set, get) => {
  /**
   * 로그인 성공 직후 공통 처리.
   * 1. 로그아웃 상태에서 쌓인 'local' 행을 이 계정으로 승격(claim)시킨다.
   * 2. 이후 repo 가 새로 만드는 행도 이 계정 소유가 되게 현재 사용자를 바꾼다.
   * 3. 이전 계정의 pull 커서가 남아 있으면 첫 동기화가 텅 비므로 커서를 초기화한다.
   * 4. 그 다음 전체 동기화. (claim → setCurrentUserId → fullSync 순서가 중요하다)
   */
  async function adoptSession(userId: string, email: string | null): Promise<void> {
    await claimLocalRows(userId);
    setCurrentUserId(userId);
    await resetSyncState();
    set({ userId, email, syncStatus: 'idle', errorMessage: null });
    await get().sync();
  }

  return {
    userId: null,
    email: null,
    loading: true,
    syncStatus: isCloudConfigured() ? 'idle' : 'disabled',
    lastSyncedAt: readLastSyncedAt(),
    cloudEnabled: isCloudConfigured(),
    errorMessage: null,

    init: async () => {
      const client = getSupabase();
      if (!client) {
        // 완전 로컬 모드. 로그인 UI 자체를 잠그면 되므로 오류로 취급하지 않는다.
        set({
          cloudEnabled: false,
          loading: false,
          syncStatus: 'disabled',
          userId: null,
          email: null,
          errorMessage: null,
        });
        return;
      }

      set({ cloudEnabled: true, loading: true, errorMessage: null });

      if (!authSubscription) {
        const { data } = client.auth.onAuthStateChange((event, session) => {
          // 콜백 안에서는 supabase 를 다시 호출하지 않는다(auth-js 가 데드락을 경고한다).
          // 로컬 상태만 갱신하고, 무거운 동기화는 사용자 행동/앱 시작 시점에만 한다.
          const nextId = session?.user.id ?? null;
          if (event === 'SIGNED_OUT' || nextId === null) {
            if (get().userId !== null) {
              setCurrentUserId(LOCAL_USER);
              set({ userId: null, email: null, syncStatus: 'disabled', lastSyncedAt: null });
            }
            return;
          }
          if (nextId !== get().userId) {
            setCurrentUserId(nextId);
            set({ userId: nextId, email: session?.user.email ?? null, syncStatus: 'idle' });
            return;
          }
          const email = session?.user.email ?? null;
          if (email !== get().email) set({ email });
        });
        authSubscription = data.subscription;
      }

      try {
        const { data, error } = await client.auth.getSession();
        if (error) {
          set({
            loading: false,
            syncStatus: 'error',
            errorMessage: translateAuthError(error.code, error.message),
          });
          return;
        }

        const session = data.session;
        if (!session) {
          set({ loading: false, userId: null, email: null, syncStatus: 'disabled' });
          return;
        }

        setCurrentUserId(session.user.id);
        set({
          userId: session.user.id,
          email: session.user.email ?? null,
          loading: false,
          syncStatus: 'idle',
          lastSyncedAt: readLastSyncedAt(),
        });
        // 앱을 켤 때 한 번 맞춘다. sync() 는 스스로 오류를 흡수하므로 await 하지 않아도 안전하다.
        void get().sync();
      } catch (error) {
        set({ loading: false, syncStatus: 'error', errorMessage: translateThrown(error) });
      }
    },

    signUp: async (email, password) => {
      const client = getSupabase();
      if (!client) {
        set({ errorMessage: CLOUD_DISABLED_MESSAGE });
        return { error: CLOUD_DISABLED_MESSAGE };
      }

      const trimmed = email.trim();
      const invalid =
        validateEmail(trimmed) ??
        (password.length < MIN_PASSWORD_LENGTH
          ? `비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상이어야 합니다.`
          : null);
      if (invalid) {
        set({ errorMessage: invalid });
        return { error: invalid };
      }

      set({ loading: true, errorMessage: null });
      try {
        const { data, error } = await client.auth.signUp({ email: trimmed, password });
        if (error) {
          const message = translateAuthError(error.code, error.message);
          set({ errorMessage: message });
          return { error: message };
        }
        if (!data.session) {
          // Supabase 의 "Confirm email" 이 켜져 있으면 세션 없이 성공한다.
          const message = '확인 메일을 보냈습니다. 메일의 링크를 눌러 인증한 뒤 로그인해 주세요.';
          set({ errorMessage: message });
          return { error: message };
        }
        await adoptSession(data.session.user.id, data.session.user.email ?? trimmed);
        return { error: null };
      } catch (error) {
        const message = translateThrown(error);
        set({ errorMessage: message });
        return { error: message };
      } finally {
        set({ loading: false });
      }
    },

    signIn: async (email, password) => {
      const client = getSupabase();
      if (!client) {
        set({ errorMessage: CLOUD_DISABLED_MESSAGE });
        return { error: CLOUD_DISABLED_MESSAGE };
      }

      const trimmed = email.trim();
      const invalid =
        validateEmail(trimmed) ?? (password.length === 0 ? '비밀번호를 입력해 주세요.' : null);
      if (invalid) {
        set({ errorMessage: invalid });
        return { error: invalid };
      }

      set({ loading: true, errorMessage: null });
      try {
        const { data, error } = await client.auth.signInWithPassword({
          email: trimmed,
          password,
        });
        if (error) {
          const message = translateAuthError(error.code, error.message);
          set({ errorMessage: message });
          return { error: message };
        }
        if (!data.session) {
          const message = '로그인 세션을 만들 수 없습니다. 잠시 후 다시 시도해 주세요.';
          set({ errorMessage: message });
          return { error: message };
        }
        await adoptSession(data.session.user.id, data.session.user.email ?? trimmed);
        return { error: null };
      } catch (error) {
        const message = translateThrown(error);
        set({ errorMessage: message });
        return { error: message };
      } finally {
        set({ loading: false });
      }
    },

    signOut: async () => {
      const client = getSupabase();
      set({ loading: true });
      try {
        await client?.auth.signOut();
      } catch {
        // 서버 세션 폐기가 실패해도(네트워크 등) 로컬 로그아웃은 계속 진행한다.
      }

      // 로컬 데이터는 절대 지우지 않는다. 이 기기의 기록은 user_id = <계정 uuid> 로 그대로 남고,
      // 소유자만 'local' 로 되돌린다. 그래서 로그아웃 상태에서는 그 기록이 목록에 보이지 않지만
      // 같은 계정으로 다시 로그인하면 그 계정 소유 행이 다시 보이고, 로그아웃 뒤에 새로 쌓인
      // 'local' 행은 claimLocalRows() 가 계정으로 승격시켜 합쳐 준다(유실 없음).
      setCurrentUserId(LOCAL_USER);
      await resetSyncState();
      removeItem(KV_LAST_SYNCED);
      set({
        userId: null,
        email: null,
        loading: false,
        syncStatus: 'disabled',
        lastSyncedAt: null,
        errorMessage: null,
      });
    },

    sync: async () => {
      const { cloudEnabled, userId, syncStatus } = get();
      if (!cloudEnabled || !userId) {
        set({ syncStatus: 'disabled' });
        return;
      }
      // 이미 돌고 있으면 겹쳐 돌리지 않는다(같은 행을 두 번 push 하는 일 방지).
      if (syncStatus === 'syncing') return;

      set({ syncStatus: 'syncing', errorMessage: null });
      try {
        await fullSync();
        const at = Date.now();
        setJSON(KV_LAST_SYNCED, at);
        set({ syncStatus: 'idle', lastSyncedAt: at, errorMessage: null });
      } catch (error) {
        const { message, offline } = describeSyncFailure(error);
        set({ syncStatus: offline ? 'offline' : 'error', errorMessage: message });
      }
    },
  };
});
