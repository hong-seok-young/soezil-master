/**
 * 차트가 채울 폭을 구한다.
 *
 * `onLayout` 이 가장 정확하지만, 플랫폼에 따라(특히 react-native-web) 초기 콜백이 전달되지
 * 않는 경우가 있다. 그때 폭을 0 으로 두면 차트가 **영구히 빈 칸**으로 남는다. 그래서
 * 창 크기에서 계산한 근사값을 기본으로 깔고, onLayout 이 오면 실제 값으로 교체한다.
 */
import { useCallback, useState } from 'react';
import { useWindowDimensions, type LayoutChangeEvent } from 'react-native';

import { MaxContentWidth, Spacing } from '@/theme';

/**
 * 화면 좌우 여백(Spacing.lg) + 카드 좌우 여백(Spacing.lg). 차트는 항상 Screen > Card 안에
 * 놓이므로 이 값이 실제 폭과 몇 px 이내로 맞는다. onLayout 이 오면 어차피 정확해진다.
 */
const CHART_INSET = Spacing.lg * 4;

export function useChartWidth(): { width: number; onLayout: (e: LayoutChangeEvent) => void } {
  const { width: windowWidth } = useWindowDimensions();
  const [measured, setMeasured] = useState(0);

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    setMeasured((prev) => (prev === w ? prev : w));
  }, []);

  const fallback = Math.max(160, Math.min(windowWidth, MaxContentWidth) - CHART_INSET);

  return { width: measured > 0 ? measured : fallback, onLayout };
}
