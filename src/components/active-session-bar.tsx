/**
 * 진행 중인 운동이 있을 때 탭바 바로 위에 뜨는 "계속하기" 배너.
 * 앱을 껐다 켜도 SQLite 에 active 세션이 남아 있으므로 여기서 다시 들어갈 수 있다.
 */
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/ui';
import { formatDuration } from '@/lib/format';
import { useSessionStore } from '@/store/session';
import { Radius, Spacing, TabBarHeight, useColors } from '@/theme';

export function ActiveSessionBar() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const detail = useSessionStore((s) => s.detail);
  const elapsedSec = useSessionStore((s) => s.elapsedSec);

  if (!detail || detail.status !== 'active') return null;

  const doneSets = detail.exercises.reduce(
    (acc, ex) => acc + ex.sets.filter((s) => s.done).length,
    0,
  );

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrap, { bottom: TabBarHeight + insets.bottom + Spacing.sm }]}>
      <Pressable
        onPress={() => router.push(`/workout/${detail.id}`)}
        accessibilityRole="button"
        accessibilityLabel={`진행 중인 운동 ${detail.name} 이어서 하기`}
        style={({ pressed }) => [
          styles.pill,
          {
            backgroundColor: colors.primary,
            shadowColor: '#000',
            opacity: pressed ? 0.85 : 1,
          },
        ]}>
        <View style={[styles.dot, { backgroundColor: colors.onPrimary }]} />
        <View style={{ flex: 1 }}>
          <Text variant="footnote" weight="bold" style={{ color: colors.onPrimary }}>
            운동 중 · {detail.name}
          </Text>
          <Text variant="micro" tabular style={{ color: colors.onPrimary, opacity: 0.8 }}>
            {formatDuration(elapsedSec)} · {doneSets}세트 완료
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.onPrimary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: Spacing.lg,
    right: Spacing.lg,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderRadius: Radius.pill,
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
});
