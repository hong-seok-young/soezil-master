/**
 * 진행률 표시. 막대(ProgressBar)와 링(RingProgress).
 *
 * 두 컴포넌트 모두 `value / max` 비율로 그리며 기본 max 는 1 이다(비율을 그대로 넘길 수 있게).
 * 링은 12시 방향에서 시작해 시계방향으로 채워지도록 -90도 회전시킨 뒤 strokeDasharray 로 잘라낸다.
 */
import { useEffect, type ReactElement, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, G } from 'react-native-svg';

import { Radius, useColors } from '@/theme';

function ratio(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.min(1, Math.max(0, value / max));
}

export type ProgressBarProps = {
  value: number;
  max?: number;
  height?: number;
  color?: string;
  track?: string;
};

export function ProgressBar({
  value,
  max = 1,
  height = 8,
  color,
  track,
}: ProgressBarProps): ReactElement {
  const colors = useColors();
  const pct = ratio(value, max);

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ now: Math.round(pct * 100), min: 0, max: 100 }}
      style={{
        height,
        borderRadius: Radius.pill,
        backgroundColor: track ?? colors.surfaceAlt,
        overflow: 'hidden',
      }}>
      <View
        style={{
          width: `${pct * 100}%`,
          height: '100%',
          borderRadius: Radius.pill,
          backgroundColor: color ?? colors.primary,
        }}
      />
    </View>
  );
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export type RingProgressProps = {
  value: number;
  max?: number;
  size?: number;
  thickness?: number;
  color?: string;
  children?: ReactNode;
};

export function RingProgress({
  value,
  max = 1,
  size = 120,
  thickness = 10,
  color,
  children,
}: RingProgressProps): ReactElement {
  const colors = useColors();
  const pct = ratio(value, max);

  const radius = Math.max(1, (size - thickness) / 2);
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;

  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withTiming(pct, { duration: 480 });
  }, [pct, progress]);

  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: circumference * (1 - progress.value),
  }));

  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        {/* -90도 회전으로 시작점을 3시 → 12시로 옮긴다. */}
        <G rotation={-90} origin={`${center}, ${center}`}>
          <Circle
            cx={center}
            cy={center}
            r={radius}
            stroke={colors.surfaceAlt}
            strokeWidth={thickness}
            fill="none"
          />
          <AnimatedCircle
            cx={center}
            cy={center}
            r={radius}
            stroke={color ?? colors.primary}
            strokeWidth={thickness}
            strokeLinecap="round"
            strokeDasharray={`${circumference} ${circumference}`}
            fill="none"
            animatedProps={animatedProps}
          />
        </G>
      </Svg>

      {children ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
          {children}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
});
