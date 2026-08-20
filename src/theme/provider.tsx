import { createContext, use, useCallback, useEffect, useMemo, useState } from 'react';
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
  const [mode, setModeState] = useState<ThemeMode>('system');

  useEffect(() => {
    const saved = getItem(KV_KEY);
    if (saved === 'dark' || saved === 'light' || saved === 'system') setModeState(saved);
  }, []);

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
