/** 작은 상태 표시(신기록·부위·세트 타입 등). tone 별로 wash 배경 + 같은 계열 글자색. */
import type { ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { Radius, Spacing, useColors, type Colors } from '@/theme';

export type BadgeTone = 'primary' | 'success' | 'warn' | 'danger' | 'info' | 'muted';

export type BadgeProps = {
  label: string;
  tone?: BadgeTone;
  small?: boolean;
};

function paint(tone: BadgeTone, colors: Colors): { bg: string; fg: string } {
  switch (tone) {
    case 'primary':
      return { bg: colors.primaryWash, fg: colors.primary };
    case 'success':
      return { bg: colors.successWash, fg: colors.success };
    case 'warn':
      return { bg: colors.warnWash, fg: colors.warn };
    case 'danger':
      return { bg: colors.dangerWash, fg: colors.danger };
    case 'info':
      return { bg: colors.infoWash, fg: colors.info };
    case 'muted':
      return { bg: colors.surfaceAlt, fg: colors.textDim };
  }
}

export function Badge({ label, tone = 'primary', small = false }: BadgeProps): ReactElement {
  const colors = useColors();
  const { bg, fg } = paint(tone, colors);

  return (
    <View style={[small ? styles.small : styles.normal, { backgroundColor: bg }]}>
      <Text variant={small ? 'micro' : 'caption'} weight="bold" style={{ color: fg }} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  normal: {
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: 3,
    alignSelf: 'flex-start',
  },
  small: {
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 1,
    alignSelf: 'flex-start',
  },
});
