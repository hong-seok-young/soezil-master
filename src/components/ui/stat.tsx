/**
 * 요약 숫자 한 칸. 홈/통계 화면에서 2~3개를 한 줄에 나란히 놓는다(flex: 1).
 *
 * 값은 이미 포맷된 문자열을 받는다(계산·포맷은 @/lib/format, @/lib/strength 담당).
 * delta 는 formatDelta() 의 반환값을 그대로 넣으면 된다.
 */
import { Ionicons } from '@expo/vector-icons';
import type { ReactElement } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { Radius, Spacing, useColors } from '@/theme';

export type StatDelta = { text: string; sign: -1 | 0 | 1 };

export type StatTileProps = {
  label: string;
  value: string;
  unit?: string;
  delta?: StatDelta;
  icon?: string;
  onPress?: () => void;
};

export function StatTile({
  label,
  value,
  unit,
  delta,
  icon,
  onPress,
}: StatTileProps): ReactElement {
  const colors = useColors();

  const deltaColor =
    delta == null
      ? colors.textFaint
      : delta.sign > 0
        ? colors.success
        : delta.sign < 0
          ? colors.danger
          : colors.textFaint;
  const deltaIcon =
    delta == null || delta.sign === 0 ? 'remove' : delta.sign > 0 ? 'arrow-up' : 'arrow-down';

  const base = {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: Radius.lg,
  };

  const content = (
    <>
      <View style={styles.head}>
        <Text variant="caption" color="textDim" numberOfLines={1} style={styles.label}>
          {label}
        </Text>
        {icon ? <Ionicons name={icon as never} size={15} color={colors.textFaint} /> : null}
      </View>

      <View style={styles.valueRow}>
        <Text variant="title2" weight="bold" tabular numberOfLines={1}>
          {value}
        </Text>
        {unit ? (
          <Text variant="footnote" color="textDim" style={styles.unit}>
            {unit}
          </Text>
        ) : null}
      </View>

      {delta ? (
        <View style={styles.deltaRow}>
          <Ionicons name={deltaIcon as never} size={11} color={deltaColor} />
          <Text variant="micro" weight="semibold" tabular style={{ color: deltaColor }}>
            {delta.text}
          </Text>
        </View>
      ) : null}
    </>
  );

  if (!onPress) return <View style={[styles.tile, base]}>{content}</View>;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} ${value}${unit ?? ''}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        base,
        pressed && { backgroundColor: colors.surfaceActive },
      ]}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: {
    flex: 1,
    minWidth: 0,
    padding: Spacing.md,
    gap: Spacing.xs,
    justifyContent: 'space-between',
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  label: { flex: 1 },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 2,
  },
  // baseline 정렬만으로는 단위가 붙어 보여서 살짝 띄운다.
  unit: { marginLeft: 1 },
  deltaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
});
