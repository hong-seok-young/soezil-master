/**
 * 버튼 프리미티브.
 *
 * 색 조합은 variant 표 한 곳에서만 정한다. 채워진 버튼(primary/danger)은 눌렀을 때 투명도를
 * 낮추고, 비어 있는 버튼(secondary/ghost/outline)은 배경을 surfaceActive 로 바꿔 눌림을 알린다.
 * 모든 터치 영역은 최소 높이 36(sm) 이상이며 sm 은 hitSlop 으로 44 를 확보한다.
 */
import { Ionicons } from '@expo/vector-icons';
import type { ReactElement } from 'react';
import {
  ActivityIndicator,
  Pressable,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { Text, type TextVariant } from '@/components/ui/text';
import { Radius, Spacing, useColors, type Colors } from '@/theme';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
export type ButtonSize = 'sm' | 'md' | 'lg';

export type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: string;
  disabled?: boolean;
  loading?: boolean;
  full?: boolean;
  style?: StyleProp<ViewStyle>;
};

type SizeSpec = {
  height: number;
  paddingH: number;
  iconSize: number;
  text: TextVariant;
  gap: number;
};

const SIZES: Record<ButtonSize, SizeSpec> = {
  sm: { height: 36, paddingH: Spacing.md, iconSize: 15, text: 'footnote', gap: Spacing.xs },
  md: { height: 48, paddingH: Spacing.lg, iconSize: 18, text: 'body', gap: Spacing.sm },
  lg: { height: 56, paddingH: Spacing.xl, iconSize: 20, text: 'headline', gap: Spacing.sm },
};

type Tone = {
  bg: string;
  fg: string;
  border: string;
  /** 채워진 버튼이면 눌림을 투명도로 표현한다. */
  filled: boolean;
};

function toneFor(variant: ButtonVariant, colors: Colors): Tone {
  switch (variant) {
    case 'primary':
      return { bg: colors.primary, fg: colors.onPrimary, border: colors.primary, filled: true };
    case 'danger':
      return { bg: colors.danger, fg: colors.onPrimary, border: colors.danger, filled: true };
    case 'secondary':
      return { bg: colors.surfaceAlt, fg: colors.text, border: colors.border, filled: false };
    case 'ghost':
      return { bg: 'transparent', fg: colors.primary, border: 'transparent', filled: false };
    case 'outline':
      return { bg: 'transparent', fg: colors.text, border: colors.borderStrong, filled: false };
  }
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  icon,
  disabled = false,
  loading = false,
  full = false,
  style,
}: ButtonProps): ReactElement {
  const colors = useColors();
  const spec = SIZES[size];
  const tone = toneFor(variant, colors);
  const blocked = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: blocked, busy: loading }}
      accessibilityLabel={label}
      disabled={blocked}
      onPress={onPress}
      hitSlop={size === 'sm' ? 6 : 0}
      style={({ pressed }) => [
        {
          height: spec.height,
          paddingHorizontal: spec.paddingH,
          borderRadius: Radius.md,
          borderWidth: 1,
          borderColor: tone.border,
          backgroundColor:
            !tone.filled && pressed && !blocked ? colors.surfaceActive : tone.bg,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spec.gap,
          alignSelf: full ? 'stretch' : 'flex-start',
          width: full ? '100%' : undefined,
          opacity: blocked ? 0.45 : tone.filled && pressed ? 0.78 : 1,
        },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator size="small" color={tone.fg} />
      ) : (
        <>
          {icon ? (
            <Ionicons name={icon as never} size={spec.iconSize} color={tone.fg} />
          ) : null}
          <Text variant={spec.text} weight="bold" style={{ color: tone.fg }} numberOfLines={1}>
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

export type IconButtonVariant = 'plain' | 'filled' | 'tinted';

export type IconButtonProps = {
  icon: string;
  onPress: () => void;
  /** 아이콘 글리프 크기. 터치 영역은 최소 44 로 자동 확보된다. */
  size?: number;
  color?: string;
  variant?: IconButtonVariant;
  disabled?: boolean;
};

export function IconButton({
  icon,
  onPress,
  size = 20,
  color,
  variant = 'plain',
  disabled = false,
}: IconButtonProps): ReactElement {
  const colors = useColors();
  const box = Math.max(44, size + 20);

  const bg =
    variant === 'filled' ? colors.surfaceAlt : variant === 'tinted' ? colors.primaryWash : 'transparent';
  const fg = color ?? (variant === 'tinted' ? colors.primary : colors.text);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: box,
        height: box,
        borderRadius: Radius.pill,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed && !disabled ? colors.surfaceActive : bg,
        opacity: disabled ? 0.45 : 1,
      })}>
      <Ionicons name={icon as never} size={size} color={fg} />
    </Pressable>
  );
}

/** 여러 버튼을 한 줄에 균등 배치할 때 쓰는 얇은 래퍼. */
export function ButtonRow({ children }: { children: React.ReactNode }): ReactElement {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>{children}</View>
  );
}
