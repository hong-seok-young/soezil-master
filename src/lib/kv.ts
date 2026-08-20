/**
 * 동기 key-value 저장소. expo-sqlite/kv-store 는 AsyncStorage 의 드롭인 대체이며
 * 동기 API(getItemSync)를 제공하므로 첫 렌더에서 바로 값을 읽을 수 있다.
 */
import Storage from 'expo-sqlite/kv-store';

export function getItem(key: string): string | null {
  try {
    return Storage.getItemSync(key);
  } catch {
    return null;
  }
}

export function setItem(key: string, value: string): void {
  try {
    Storage.setItemSync(key, value);
  } catch {
    // 저장 실패는 치명적이지 않다(설정값 유실만 발생).
  }
}

export function removeItem(key: string): void {
  try {
    Storage.removeItemSync(key);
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

/** Supabase auth 가 요구하는 비동기 스토리지 어댑터. */
export const asyncStorageAdapter = {
  getItem: (key: string) => Storage.getItem(key),
  setItem: (key: string, value: string) => Storage.setItem(key, value),
  removeItem: (key: string) => Storage.removeItem(key),
};
