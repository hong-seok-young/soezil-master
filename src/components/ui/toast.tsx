/**
 * 토스트(스낵바). 루트 레이아웃에서 ToastProvider 로 한 번 감싸고, 화면에서는 useToast() 로 부른다.
 *
 * 여러 번 연달아 호출되면 큐에 쌓아 하나씩 보여준다(겹쳐서 읽을 수 없게 되는 것을 막는다).
 * 위치는 커스텀 탭바 위. 진행 중 배너("운동 중")와 겹치지 않게 한 칸 더 띄운다.
 * Provider 가 없어도 앱이 죽지 않도록 기본값은 아무 일도 하지 않는 함수다.
 */
import { Ionicons } from '@expo/vector-icons';
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/ui/text';
import { Radius, Spacing, TabBarHeight, useColors } from '@/theme';

export type ToastTone = 'default' | 'success' | 'danger';
export type ShowToast = (message: string, tone?: ToastTone) => void;

type ToastItem = { id: number; message: string; tone: ToastTone };

/** 자동 소멸까지의 시간(ms). */
const TOAST_DURATION = 2200;
/** 큐가 무한정 늘어나지 않게 제한. 넘치면 오래된 것을 버린다. */
const MAX_QUEUE = 4;

const ToastCtx = createContext<ShowToast>(() => {});

export function ToastProvider({ children }: { children: ReactNode }): ReactElement {
  const insets = useSafeAreaInsets();
  const [queue, setQueue] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const show = useCallback<ShowToast>((message, tone = 'default') => {
    if (!message) return;
    seq.current += 1;
    const item: ToastItem = { id: seq.current, message, tone };
    setQueue((prev) => [...prev, item].slice(-MAX_QUEUE));
  }, []);

  const current = queue[0] ?? null;

  // 큐의 첫 항목이 바뀔 때마다 새 타이머를 건다(항목 객체는 큐가 줄어도 같은 참조를 유지한다).
  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(() => setQueue((prev) => prev.slice(1)), TOAST_DURATION);
    return () => clearTimeout(timer);
  }, [current]);

  const dismiss = useCallback(() => setQueue((prev) => prev.slice(1)), []);

  return (
    <ToastCtx value={show}>
      <View style={styles.root}>
        {children}
        <View
          pointerEvents="box-none"
          style={[styles.layer, { bottom: TabBarHeight + insets.bottom + Spacing.huge }]}>
          {current ? <ToastBubble key={current.id} item={current} onPress={dismiss} /> : null}
        </View>
      </View>
    </ToastCtx>
  );
}

export function useToast(): ShowToast {
  return use(ToastCtx);
}

function ToastBubble({ item, onPress }: { item: ToastItem; onPress: () => void }): ReactElement {
  const colors = useColors();

  const accent =
    item.tone === 'success' ? colors.success : item.tone === 'danger' ? colors.danger : colors.primary;
  const icon =
    item.tone === 'success'
      ? 'checkmark-circle'
      : item.tone === 'danger'
        ? 'alert-circle'
        : 'information-circle';

  return (
    <Animated.View entering={FadeInDown.duration(220)} exiting={FadeOutDown.duration(180)}>
      <Pressable
        accessibilityRole="alert"
        accessibilityLabel={item.message}
        onPress={onPress}
        style={({ pressed }) => [
          styles.bubble,
          {
            backgroundColor: colors.surface,
            borderColor: colors.borderStrong,
            // 그림자는 표면색이 아니라 빛의 부재이므로 팔레트 대신 검정을 쓴다.
            shadowColor: '#000',
            opacity: pressed ? 0.85 : 1,
          },
        ]}>
        <Ionicons name={icon as never} size={19} color={accent} />
        <Text variant="footnote" weight="medium" style={styles.message}>
          {item.message}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  layer: {
    position: 'absolute',
    left: Spacing.lg,
    right: Spacing.lg,
    alignItems: 'center',
  },
  bubble: {
    maxWidth: 480,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
    shadowOpacity: 0.32,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  message: { flexShrink: 1 },
});
