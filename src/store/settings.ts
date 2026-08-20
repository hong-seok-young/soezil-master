/**
 * 앱 설정 스토어.
 *
 * 값은 전부 `@/lib/kv`(expo-sqlite/kv-store) 에 즉시 저장한다. kv 는 동기 API 라서
 * 모듈 로드 시점에 바로 복원할 수 있고, 그래서 첫 렌더부터 저장된 값이 보인다
 * (hydrate() 를 기다리는 동안 기본값이 깜빡이는 일이 없다).
 * hydrate() 는 루트 레이아웃에서 한 번 부르며, 백업 복원처럼 kv 가 외부에서 바뀐 뒤
 * 다시 읽어야 할 때도 쓸 수 있게 idempotent 하게 만들었다.
 */
import { create } from 'zustand';

import { getJSON, setJSON } from '@/lib/kv';
import type { Unit } from '@/types/models';

/** 저장 대상이 되는 값 필드만 모은 형태(액션 제외). */
export type SettingsValues = {
  unit: Unit;
  /** 세트 완료 후 자동으로 시작할 휴식 기본값(초). 0 이면 자동 휴식 없음. */
  defaultRestSec: number;
  restAutoStart: boolean;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  keepAwake: boolean;
  /** 원판 계산기의 바 무게(kg). */
  plateBarWeight: number;
};

export type SettingsState = SettingsValues & {
  hydrate: () => void;
  set: <K extends keyof SettingsState>(key: K, value: SettingsState[K]) => void;
};

export const DEFAULT_SETTINGS: SettingsValues = {
  unit: 'kg',
  defaultRestSec: 90,
  restAutoStart: true,
  soundEnabled: true,
  hapticsEnabled: true,
  keepAwake: true,
  plateBarWeight: 20,
};

const VALUE_KEYS = [
  'unit',
  'defaultRestSec',
  'restAutoStart',
  'soundEnabled',
  'hapticsEnabled',
  'keepAwake',
  'plateBarWeight',
] as const satisfies readonly (keyof SettingsValues)[];

const KV_PREFIX = 'settings.';

function kvKey(key: keyof SettingsValues): string {
  return `${KV_PREFIX}${key}`;
}

function isValueKey(key: keyof SettingsState): key is keyof SettingsValues {
  return (VALUE_KEYS as readonly string[]).includes(key);
}

function asBool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function asNumber(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

/**
 * kv 나 화면에서 들어온 값을 정규화한다. 앱 버전이 바뀌며 저장된 값의 형태가 달라져도
 * 여기서 걸러내므로 스토어에 이상한 값이 들어가지 않는다.
 */
function coerce(key: keyof SettingsValues, value: unknown): Partial<SettingsValues> {
  switch (key) {
    case 'unit':
      return { unit: value === 'lb' ? 'lb' : 'kg' };
    case 'defaultRestSec':
      return {
        defaultRestSec: Math.round(asNumber(value, 0, 3600, DEFAULT_SETTINGS.defaultRestSec)),
      };
    case 'restAutoStart':
      return { restAutoStart: asBool(value, DEFAULT_SETTINGS.restAutoStart) };
    case 'soundEnabled':
      return { soundEnabled: asBool(value, DEFAULT_SETTINGS.soundEnabled) };
    case 'hapticsEnabled':
      return { hapticsEnabled: asBool(value, DEFAULT_SETTINGS.hapticsEnabled) };
    case 'keepAwake':
      return { keepAwake: asBool(value, DEFAULT_SETTINGS.keepAwake) };
    case 'plateBarWeight':
      return { plateBarWeight: asNumber(value, 0, 100, DEFAULT_SETTINGS.plateBarWeight) };
  }
}

/** kv 에 저장된 모든 설정을 읽어 기본값 위에 덮는다. */
function readAll(): SettingsValues {
  const out: SettingsValues = { ...DEFAULT_SETTINGS };
  for (const key of VALUE_KEYS) {
    const raw = getJSON<unknown>(kvKey(key), null);
    if (raw == null) continue;
    Object.assign(out, coerce(key, raw));
  }
  return out;
}

export const useSettings = create<SettingsState>((write) => ({
  ...readAll(),

  hydrate: () => {
    write(readAll());
  },

  set: (key, value) => {
    // 액션 키('hydrate'/'set')로 들어오면 무시한다. 계약상 시그니처가 keyof SettingsState 라
    // 타입만으로는 막을 수 없다.
    if (!isValueKey(key)) return;
    const patch = coerce(key, value);
    write(patch);
    setJSON(kvKey(key), patch[key]);
  },
}));

/** React 밖(스토어/동기화 엔진)에서 설정을 읽을 때 쓴다. */
export function settingsSnapshot(): SettingsValues {
  const { unit, defaultRestSec, restAutoStart, soundEnabled, hapticsEnabled, keepAwake, plateBarWeight } =
    useSettings.getState();
  return {
    unit,
    defaultRestSec,
    restAutoStart,
    soundEnabled,
    hapticsEnabled,
    keepAwake,
    plateBarWeight,
  };
}
