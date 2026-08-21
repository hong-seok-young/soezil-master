/**
 * 커스텀 상단바. expo-router 의 기본 헤더를 끄고(headerShown: false) 이걸 화면 안에 직접 놓는다.
 * 그래야 제목 폰트/뒤로가기 아이콘/우측 액션을 디자인 토큰에 맞춰 통제할 수 있다.
 *
 * - 기본형: 제목을 가운데 정렬(좌우 액션 폭에 관계없이 흔들리지 않게 절대 배치)
 * - large: 제목을 왼쪽에 크게(title1) — 탭 최상위 화면용
 */
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import type { ReactElement, ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { Radius, Spacing, useColors } from '@/theme';

/** 헤더 높이. 화면이 스크롤 오프셋을 계산할 때 참고한다. */
export const HeaderHeight = 52;

export type HeaderProps = {
  title?: string;
  subtitle?: string;
  back?: boolean;
  onBack?: () => void;
  right?: ReactNode;
  large?: boolean;
};

export function Header({
  title,
  subtitle,
  back = false,
  onBack,
  right,
  large = false,
}: HeaderProps): ReactElement {
  const colors = useColors();
  const router = useRouter();

  const handleBack = () => {
    if (onBack) onBack();
    else router.back();
  };

  const backButton = back ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="뒤로"
      onPress={handleBack}
      hitSlop={6}
      style={({ pressed }) => [
        styles.backButton,
        pressed && { backgroundColor: colors.surfaceActive },
      ]}>
      <Ionicons name={'chevron-back' as never} size={26} color={colors.text} />
    </Pressable>
  ) : null;

  if (large) {
    return (
      <View style={styles.largeWrap}>
        {backButton ? <View style={styles.largeBackSlot}>{backButton}</View> : null}
        <View style={styles.largeTitle}>
          {title ? (
            <Text variant="title1" numberOfLines={1}>
              {title}
            </Text>
          ) : null}
          {subtitle ? (
            <Text variant="footnote" color="textDim" numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {right ? <View style={styles.rightSlot}>{right}</View> : null}
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      {/* 제목은 좌우 액션 폭과 무관하게 항상 화면 정중앙에 오도록 겹쳐 놓는다. */}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.centerTitle]}>
        {title ? (
          <Text variant="headline" numberOfLines={1} center>
            {title}
          </Text>
        ) : null}
        {subtitle ? (
          <Text variant="micro" color="textDim" numberOfLines={1} center>
            {subtitle}
          </Text>
        ) : null}
      </View>

      <View style={styles.row}>
        <View style={styles.sideSlot}>{backButton}</View>
        <View style={styles.spacer} />
        <View style={[styles.sideSlot, styles.rightSlot]}>{right}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    height: HeaderHeight,
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    height: HeaderHeight,
    paddingHorizontal: Spacing.sm,
  },
  spacer: { flex: 1 },
  sideSlot: {
    minWidth: 44,
    minHeight: 44,
    justifyContent: 'center',
  },
  rightSlot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: Spacing.xs,
    paddingRight: Spacing.sm,
  },
  centerTitle: {
    alignItems: 'center',
    justifyContent: 'center',
    // 좌우 액션 영역(각 56)만큼 비워 긴 제목이 아이콘과 겹치지 않게 한다.
    paddingHorizontal: 56,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.pill,
  },
  largeWrap: {
    minHeight: HeaderHeight,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    gap: Spacing.sm,
  },
  largeBackSlot: {
    marginLeft: -Spacing.sm,
    justifyContent: 'center',
  },
  largeTitle: {
    flex: 1,
    gap: 2,
  },
});
