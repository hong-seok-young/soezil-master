/**
 * 동기 key-value 저장소 (테마·설정처럼 첫 렌더에서 바로 읽어야 하는 작은 값들).
 *
 * 네이티브에서는 `expo-sqlite/kv-store` 의 동기 API 를 쓴다(AsyncStorage 드롭인 대체).
 * 웹에서는 같은 모듈이 WASM 워커 위에서 돌아가서 동기 호출이 "Sync operation timeout" 으로
 * 죽기 때문에, 웹은 localStorage 를 쓴다 — 어차피 동기이고 항상 존재한다.
 *
 * Supabase auth 가 요구하는 비동기 어댑터도 같은 백엔드를 감싸서 내보낸다.
 */
import KvStore from 'expo-sqlite/kv-store';
import { Platform } from 'react-native';

const isWeb = Platform.OS === 'web';

/** 웹에서 localStorage 가 막혀 있을 수도 있다(프라이버시 모드). 그때는 메모리로 버틴다. */
const memory = new Map<string, string>();

/** 이름 충돌을 피하려고 최소 인터페이스만 직접 적는다(웹 전용 경로라 lib.dom 에 기대지 않는다). */
type WebStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

function webStore(): WebStorage | null {
  try {
    const ls = (globalThis as { localStorage?: WebStorage }).localStorage;
    return ls ?? null;
  } catch {
    return null;
  }
}

export function getItem(key: string): string | null {
  try {
    if (isWeb) {
      const store = webStore();
      return store ? store.getItem(key) : (memory.get(key) ?? null);
    }
    return KvStore.getItemSync(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

export function setItem(key: string, value: string): void {
  memory.set(key, value);
  try {
    if (isWeb) {
      webStore()?.setItem(key, value);
      return;
    }
    KvStore.setItemSync(key, value);
  } catch {
    // 저장 실패는 치명적이지 않다(설정값이 이번 실행에만 남는다).
  }
}

export function removeItem(key: string): void {
  memory.delete(key);
  try {
    if (isWeb) {
      webStore()?.removeItem(key);
      return;
    }
    KvStore.removeItemSync(key);
  } catch {
    /* noop */
  }
}

export function getJSON<T>(key: string, fallback: T): T {
  const raw = getItem(key);
  if (raw == null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function setJSON(key: string, value: unknown): void {
  setItem(key, JSON.stringify(value));
}

/**
 * Supabase auth 가 요구하는 비동기 스토리지 어댑터.
 * 위와 같은 백엔드를 쓰므로 로그인 세션도 플랫폼별로 알맞은 곳에 저장된다.
 */
export const asyncStorageAdapter = {
  getItem: async (key: string) => getItem(key),
  setItem: async (key: string, value: string) => {
    setItem(key, value);
  },
  removeItem: async (key: string) => {
    removeItem(key);
  },
};
