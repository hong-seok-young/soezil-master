/** 목록이 비었을 때 보여주는 안내. 아이콘 원 + 제목 + 설명 + (선택) 액션 버튼. */
import { Ionicons } from '@expo/vector-icons';
import type { ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { Radius, Spacing, useColors } from '@/theme';

export type EmptyStateProps = {
  icon?: string;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
};

export function EmptyState({
  icon = 'barbell-outline',
  title,
  description,
  actionLabel,
  onAction,
}: EmptyStateProps): ReactElement {
  const colors = useColors();

  return (
    <View style={styles.wrap}>
      <View style={[styles.iconCircle, { backgroundColor: colors.surfaceAlt }]}>
        <Ionicons name={icon as never} size={32} color={colors.textFaint} />
      </View>

      <View style={styles.texts}>
        <Text variant="headline" center>
          {title}
        </Text>
        {description ? (
          <Text variant="footnote" color="textDim" center>
            {description}
          </Text>
        ) : null}
      </View>

      {actionLabel && onAction ? (
        <Button label={actionLabel} onPress={onAction} variant="secondary" size="md" />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.huge,
    paddingHorizontal: Spacing.xl,
    gap: Spacing.lg,
  },
  iconCircle: {
    width: 72,
    height: 72,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  texts: {
    gap: Spacing.xs,
    alignItems: 'center',
  },
});
