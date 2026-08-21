/** 제목 + (선택) 우측 액션을 가진 묶음. 스크롤 화면의 문단 단위로 쓴다. */
import { Ionicons } from '@expo/vector-icons';
import type { ReactElement, ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { Radius, Spacing, useColors } from '@/theme';

export type SectionProps = {
  title: string;
  action?: { label: string; onPress: () => void };
  children: ReactNode;
  /** 제목과 내용 사이 간격을 좁힌다. */
  dense?: boolean;
};

export function Section({ title, action, children, dense = false }: SectionProps): ReactElement {
  const colors = useColors();

  return (
    <View style={{ gap: dense ? Spacing.sm : Spacing.md }}>
      <View style={styles.head}>
        <Text variant="headline" numberOfLines={1} style={styles.title}>
          {title}
        </Text>
        {action ? (
          <Pressable
            accessibilityRole="button"
            onPress={action.onPress}
            hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
            style={({ pressed }) => [
              styles.action,
              pressed && { backgroundColor: colors.surfaceActive },
            ]}>
            <Text variant="footnote" weight="semibold" color="primary">
              {action.label}
            </Text>
            <Ionicons name={'chevron-forward' as never} size={13} color={colors.primary} />
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 28,
  },
  title: { flex: 1 },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    marginRight: -Spacing.sm,
    borderRadius: Radius.sm,
  },
});
