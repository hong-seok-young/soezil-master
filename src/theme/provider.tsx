import { createContext, use, useCallback, useMemo, useState } from 'react';
import { useColorScheme as useRNColorScheme } from 'react-native';

import { getItem, setItem } from '@/lib/kv';
import { Palette, type Colors } from './tokens';

export type ThemeMode = 'system' | 'dark' | 'light';

type ThemeCtxValue = {
  mode: ThemeMode;
  /** 실제로 적용된 스킴 */
  scheme: 'dark' | 'light';
  colors: Colors;
  setMode: (m: ThemeMode) => void;
};

const KV_KEY = 'theme.mode';

export const ThemeCtx = createContext<ThemeCtxValue>({
  mode: 'system',
  scheme: 'dark',
  colors: Palette.dark,
  setMode: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const system = useRNColorScheme();
  // kv 는 동기 API 이므로 초기값에서 바로 읽는다. effect 로 미루면 첫 프레임이 잘못된
  // 테마로 그려지고(깜빡임), React Compiler 의 "effect 안 동기 setState" 규칙도 위반한다.
  const [mode, setModeState] = useState<ThemeMode>(() => {
    const saved = getItem(KV_KEY);
    return saved === 'dark' || saved === 'light' || saved === 'system' ? saved : 'system';
  });

  const setMode = useCallback((m: ThemeMode) => {
    setModeState(m);
    setItem(KV_KEY, m);
  }, []);

  const scheme: 'dark' | 'light' =
    mode === 'system' ? (system === 'light' ? 'light' : 'dark') : mode;

  const value = useMemo<ThemeCtxValue>(
    () => ({ mode, scheme, colors: Palette[scheme], setMode }),
    [mode, scheme, setMode],
  );

  return <ThemeCtx value={value}>{children}</ThemeCtx>;
}

/** 화면/컴포넌트에서 색을 꺼내 쓰는 기본 훅. */
export function useColors(): Colors {
  return use(ThemeCtx).colors;
}

export function useThemeMode() {
  const { mode, scheme, setMode } = use(ThemeCtx);
  return { mode, scheme, setMode };
}

export function usePrefersDark(): boolean {
  return use(ThemeCtx).scheme === 'dark';
}
