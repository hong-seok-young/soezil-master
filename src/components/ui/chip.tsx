/**
 * 필터·태그용 알약 버튼과, 그것을 가로 스크롤로 늘어놓는 행.
 * 높이는 36 이지만 hitSlop 으로 실제 터치 영역을 44 이상으로 넓힌다.
 */
import { Ionicons } from '@expo/vector-icons';
import type { ReactElement, ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { Radius, Spacing, useColors } from '@/theme';

export type ChipTone = 'default' | 'primary' | 'muted';

export type ChipProps = {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: string;
  tone?: ChipTone;
};

export function Chip({
  label,
  selected = false,
  onPress,
  icon,
  tone = 'default',
}: ChipProps): ReactElement {
  const colors = useColors();

  // 선택된 칩은 tone 과 무관하게 액센트로 채운다(무엇이 켜져 있는지가 가장 중요한 정보).
  const bg = selected
    ? colors.primary
    : tone === 'primary'
      ? colors.primaryWash
      : tone === 'muted'
        ? 'transparent'
        : colors.surfaceAlt;
  const fg = selected
    ? colors.onPrimary
    : tone === 'primary'
      ? colors.primary
      : tone === 'muted'
        ? colors.textDim
        : colors.text;
  const border = selected ? colors.primary : tone === 'primary' ? 'transparent' : colors.border;

  const inner = (
    <>
      {icon ? <Ionicons name={icon as never} size={14} color={fg} /> : null}
      <Text variant="footnote" weight={selected ? 'bold' : 'medium'} style={{ color: fg }} numberOfLines={1}>
        {label}
      </Text>
    </>
  );

  const base = [styles.chip, { backgroundColor: bg, borderColor: border }];

  if (!onPress) return <View style={base}>{inner}</View>;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
      style={({ pressed }) => [
        base,
        pressed && !selected && { backgroundColor: colors.surfaceActive },
        pressed && selected && { opacity: 0.8 },
      ]}>
      {inner}
    </Pressable>
  );
}

export type ChipRowProps = { children: ReactNode };

export function ChipRow({ children }: ChipRowProps): ReactElement {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.row}>
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  chip: {
    height: 36,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
});
