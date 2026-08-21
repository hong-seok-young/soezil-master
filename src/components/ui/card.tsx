/**
 * 카드와 카드 안의 한 줄(설정/목록 항목).
 *
 * 카드는 surface + 1px border + Radius.lg 로 앱 전체에서 동일하게 생긴다.
 * onPress 가 있으면 Pressable 로 바뀌고 눌림 배경(surfaceActive)이 붙는다.
 */
import { Ionicons } from '@expo/vector-icons';
import type { ReactElement, ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Text } from '@/components/ui/text';
import { Radius, Spacing, useColors } from '@/theme';

export type CardTone = 'surface' | 'alt';

export type CardProps = {
  children: ReactNode;
  onPress?: () => void;
  padded?: boolean;
  style?: StyleProp<ViewStyle>;
  tone?: CardTone;
};

export function Card({
  children,
  onPress,
  padded = true,
  style,
  tone = 'surface',
}: CardProps): ReactElement {
  const colors = useColors();
  const bg = tone === 'alt' ? colors.surfaceAlt : colors.surface;

  const base: ViewStyle = {
    backgroundColor: bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: Radius.lg,
    padding: padded ? Spacing.lg : 0,
    overflow: 'hidden',
  };

  if (!onPress) return <View style={[base, style]}>{children}</View>;

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        base,
        pressed && { backgroundColor: colors.surfaceActive },
        style,
      ]}>
      {children}
    </Pressable>
  );
}

export type CardRowProps = {
  icon?: string;
  title: string;
  subtitle?: string;
  value?: string;
  onPress?: () => void;
  right?: ReactNode;
  destructive?: boolean;
};

/**
 * 설정 화면·목록에서 쓰는 한 줄. 최소 높이 52 로 터치 영역을 보장한다.
 * right 를 주지 않고 onPress 만 주면 오른쪽에 chevron 을 자동으로 붙인다.
 */
export function CardRow({
  icon,
  title,
  subtitle,
  value,
  onPress,
  right,
  destructive = false,
}: CardRowProps): ReactElement {
  const colors = useColors();
  const titleColor = destructive ? colors.danger : colors.text;

  const content = (
    <>
      {icon ? (
        <View style={[styles.iconBox, { backgroundColor: colors.surfaceAlt }]}>
          <Ionicons
            name={icon as never}
            size={17}
            color={destructive ? colors.danger : colors.textDim}
          />
        </View>
      ) : null}

      <View style={styles.texts}>
        <Text variant="body" weight="medium" numberOfLines={1} style={{ color: titleColor }}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" color="textDim" numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>

      {value ? (
        <Text variant="footnote" color="textDim" tabular numberOfLines={1}>
          {value}
        </Text>
      ) : null}
      {right ?? (onPress ? <Ionicons name={'chevron-forward' as never} size={16} color={colors.textFaint} /> : null)}
    </>
  );

  if (!onPress) return <View style={styles.row}>{content}</View>;

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceActive }]}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  iconBox: {
    width: 32,
    height: 32,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  texts: {
    flex: 1,
    gap: 2,
  },
});
