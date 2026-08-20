/**
 * 앱 루트. 순서가 중요하다.
 * 1) SQLite 스키마 적용 → 2) 기본 운동 시드 → 3) 설정/인증 복원 → 4) 진행 중 세션 복구
 * 이게 끝나기 전에는 스플래시를 유지한다(테이블 없는 상태로 화면이 뜨면 전부 에러가 난다).
 */
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Text as RNText, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ConfirmProvider, ToastProvider } from '@/components/ui';
import { initDatabase } from '@/db/client';
import { seedExercises, seedStarterRoutines } from '@/db/seed';
import { useAuth } from '@/store/auth';
import { useSessionStore } from '@/store/session';
import { useSettings } from '@/store/settings';
import { Palette, ThemeProvider as AppThemeProvider, useThemeMode } from '@/theme';

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AppThemeProvider>
          <ToastProvider>
            <ConfirmProvider>
              <Bootstrap />
            </ConfirmProvider>
          </ToastProvider>
        </AppThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Bootstrap() {
  const { scheme } = useThemeMode();
  const [ready, setReady] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        await initDatabase();
        await seedExercises();
        await seedStarterRoutines();
        useSettings.getState().hydrate();
        await useSessionStore.getState().restore();
        // 인증/동기화는 실패해도 앱을 막지 않는다(오프라인이 기본 동작).
        void useAuth.getState().init();
      } catch (e) {
        if (!cancelled) setFatal(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  const navTheme = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const colors = Palette[scheme];

  return (
    <ThemeProvider
      value={{
        ...navTheme,
        colors: { ...navTheme.colors, background: colors.bg, card: colors.surface },
      }}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      {fatal ? (
        <StartupError message={fatal} />
      ) : (
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.bg },
            animation: 'slide_from_right',
          }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="workout/[id]" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="workout/summary/[id]" options={{ animation: 'fade' }} />
          <Stack.Screen name="exercise/picker" options={{ presentation: 'modal' }} />
          <Stack.Screen name="exercise/new" options={{ presentation: 'modal' }} />
        </Stack>
      )}
    </ThemeProvider>
  );
}

/** 스키마 적용이 실패한 극단적 상황. 흰 화면 대신 원인을 보여준다. */
function StartupError({ message }: { message: string }) {
  const { scheme } = useThemeMode();
  const colors = Palette[scheme];
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.bg,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        gap: 12,
      }}>
      <RNText style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>
        앱을 시작할 수 없어요
      </RNText>
      <RNText style={{ color: colors.textDim, fontSize: 14, textAlign: 'center' }}>
        데이터베이스를 준비하는 중 문제가 생겼습니다.{'\n'}앱을 완전히 종료한 뒤 다시 열어주세요.
      </RNText>
      <RNText style={{ color: colors.textFaint, fontSize: 12, textAlign: 'center' }}>{message}</RNText>
    </View>
  );
}
