/**
 * 볼륨 추이 세로 막대 차트.
 *
 * width prop 을 받지 않고 스스로 폭을 정하는 이유: 카드 안쪽 여백이 화면마다 달라서 호출부가
 * 같은 계산을 매번 반복하게 된다. 폭은 useChartWidth() 가 담당한다(onLayout + 창 크기 폴백).
 *
 * y 눈금은 0/중간/최대 3개만 둔다. 헬스장에서 한 손으로 훑어보는 차트라 선이 많으면 오히려
 * 안 읽힌다. 값이 0인 날도 얇은 스텁으로 그려서 "쉰 날"이 눈에 보이게 했다.
 */
import * as Haptics from 'expo-haptics';
import { useCallback, useMemo, type ReactElement } from 'react';
import { View } from 'react-native';
import Svg, { G, Line, Rect, Text as SvgText } from 'react-native-svg';

import { Text } from '@/components/ui';
import { trimNum } from '@/lib/format';
import { useSettings } from '@/store/settings';
import { FontSize, FontWeight, useColors } from '@/theme';
import { useChartWidth } from './use-chart-width';

export type BarChartDatum = { label: string; value: number };

export type BarChartProps = {
  data: BarChartDatum[];
  height?: number;
  color?: string;
  /** 마지막 막대(= 보통 '이번 주/오늘')를 강조하고 값 라벨을 띄운다. */
  highlightLast?: boolean;
  valueFormatter?: (v: number) => string;
  onSelect?: (index: number) => void;
  selectedIndex?: number | null;
};

/** 값 라벨이 들어갈 위쪽 여백. */
const PAD_TOP = 20;
const PAD_RIGHT = 6;
/** x 라벨 줄 높이. */
const X_LABEL_H = 18;
const TICK_FONT = FontSize.micro;
const VALUE_FONT = FontSize.caption;
/** 막대가 아무리 얇아도 이 정도는 보이게. 0인 날의 스텁 높이도 같다. */
const MIN_BAR_H = 2;
const MAX_BAR_W = 26;

/** 한글은 정사각형에 가깝고 숫자·영문은 대략 절반 폭이라, 그 차이만 반영한 대략적인 폭 계산. */
const WIDE_CHAR = /[ᄀ-ᇿ㄰-㆏가-힯一-鿿]/;

function estimateTextWidth(s: string, fontSize: number): number {
  let w = 0;
  for (const ch of s) w += WIDE_CHAR.test(ch) ? fontSize : fontSize * 0.56;
  return w;
}

/** y 눈금은 자리수가 커지면 '만/천' 으로 접는다(왼쪽 여백을 잡아먹지 않게). */
function axisTick(v: number): string {
  if (v >= 100_000_000) return `${trimNum(v / 100_000_000, 1)}억`;
  if (v >= 10_000) return `${trimNum(v / 10_000, 1)}만`;
  if (v >= 1_000) return `${trimNum(v / 1_000, 1)}천`;
  return trimNum(v, 1);
}

function defaultValueFormat(v: number): string {
  return Number.isInteger(v) ? v.toLocaleString('ko-KR') : trimNum(v, 1);
}

/** 눈금 최대값을 사람이 읽기 좋은 수(1·1.5·2·2.5·3·4·5·8 x 10ⁿ)로 올린다. */
function niceCeil(v: number): number {
  if (v <= 0) return 0;
  const magnitude = 10 ** Math.floor(Math.log10(v));
  for (const step of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
    const candidate = step * magnitude;
    if (candidate >= v - 1e-9) return candidate;
  }
  return magnitude * 10;
}

export function BarChart({
  data,
  height = 180,
  color,
  highlightLast = false,
  valueFormatter,
  onSelect,
  selectedIndex = null,
}: BarChartProps): ReactElement {
  const colors = useColors();
  const hapticsEnabled = useSettings((s) => s.hapticsEnabled);
  const { width, onLayout } = useChartWidth();

  const handlePress = useCallback(
    (index: number) => {
      if (!onSelect) return;
      if (hapticsEnabled) void Haptics.selectionAsync();
      onSelect(index);
    },
    [hapticsEnabled, onSelect],
  );

  const format = valueFormatter ?? defaultValueFormat;

  const geom = useMemo(() => {
    if (data.length === 0) return null;

    const maxValue = data.reduce((acc, d) => Math.max(acc, d.value), 0);
    const top = niceCeil(maxValue);
    // 전부 0인 구간에서는 중간/최대 눈금 라벨이 거짓말이 되므로 0 하나만 그린다.
    const ticks = top > 0 ? [0, top / 2, top] : [0];

    const gutter = Math.min(
      56,
      Math.max(24, Math.max(...ticks.map((t) => estimateTextWidth(axisTick(t), TICK_FONT))) + 10),
    );

    const plotLeft = gutter;
    const plotRight = width - PAD_RIGHT;
    const plotTop = PAD_TOP;
    const plotBottom = height - X_LABEL_H;
    const plotW = plotRight - plotLeft;
    const plotH = plotBottom - plotTop;
    if (plotW <= 8 || plotH <= 8) return null;

    const slot = plotW / data.length;
    const barW = Math.max(2, Math.min(MAX_BAR_W, slot * 0.62));

    // x 라벨 하나가 차지하는 폭을 넉넉히 잡고, 들어갈 개수만큼만 건너뛰며 찍는다.
    const widestLabel = data.reduce(
      (acc, d) => Math.max(acc, estimateTextWidth(d.label, TICK_FONT)),
      12,
    );
    const maxLabels = Math.max(2, Math.floor(plotW / (widestLabel + 10)));
    const labelStep = Math.max(1, Math.ceil(data.length / maxLabels));

    const bars = data.map((d, i) => {
      const ratio = top > 0 ? Math.max(0, d.value) / top : 0;
      const h = d.value > 0 ? Math.max(MIN_BAR_H, ratio * plotH) : MIN_BAR_H;
      const cx = plotLeft + slot * i + slot / 2;
      return {
        ...d,
        index: i,
        x: cx - barW / 2,
        cx,
        y: plotBottom - h,
        h,
        hitX: plotLeft + slot * i,
      };
    });

    return {
      ticks,
      top,
      plotLeft,
      plotRight,
      plotTop,
      plotBottom,
      plotH,
      slot,
      barW,
      bars,
      labelStep,
    };
  }, [data, height, width]);

  if (data.length === 0) {
    return (
      <View style={{ height, alignItems: 'center', justifyContent: 'center' }} onLayout={onLayout}>
        <Text variant="footnote" color="textFaint" center>
          아직 기록이 없어요
        </Text>
      </View>
    );
  }

  if (!geom) return <View style={{ height }} onLayout={onLayout} />;

  const series = color ?? colors.primary;
  const hasSelection = selectedIndex != null && selectedIndex >= 0 && selectedIndex < data.length;
  const lastIndex = data.length - 1;

  return (
    <View style={{ height }} onLayout={onLayout}>
      <Svg width={width} height={height}>
        {geom.ticks.map((t) => {
          const y = geom.plotBottom - (geom.top > 0 ? (t / geom.top) * geom.plotH : 0);
          return (
            <G key={`tick-${t}`}>
              <Line
                x1={geom.plotLeft}
                y1={y}
                x2={geom.plotRight}
                y2={y}
                stroke={colors.border}
                strokeWidth={1}
              />
              <SvgText
                x={geom.plotLeft - 6}
                y={y + TICK_FONT * 0.36}
                fontSize={TICK_FONT}
                fill={colors.textFaint}
                textAnchor="end">
                {axisTick(t)}
              </SvgText>
            </G>
          );
        })}

        {geom.bars.map((bar) => {
          const isSelected = hasSelection && bar.index === selectedIndex;
          const isHighlighted = !hasSelection && highlightLast && bar.index === lastIndex;
          const opacity = isSelected || isHighlighted ? 1 : hasSelection ? 0.32 : 0.82;
          const empty = bar.value <= 0;
          return (
            <Rect
              key={`bar-${bar.index}`}
              x={bar.x}
              y={bar.y}
              width={geom.barW}
              height={bar.h}
              rx={Math.min(3, geom.barW / 2)}
              fill={empty ? colors.borderStrong : series}
              fillOpacity={empty ? 0.9 : opacity}
            />
          );
        })}

        {geom.bars.map((bar) => {
          const isSelected = hasSelection && bar.index === selectedIndex;
          const isHighlighted = !hasSelection && highlightLast && bar.index === lastIndex;
          if (!isSelected && !isHighlighted) return null;
          const label = format(bar.value);
          const half = estimateTextWidth(label, VALUE_FONT) / 2;
          const x = Math.min(
            Math.max(bar.cx, geom.plotLeft + half),
            Math.max(geom.plotLeft + half, geom.plotRight - half),
          );
          return (
            <SvgText
              key={`value-${bar.index}`}
              x={x}
              y={Math.max(VALUE_FONT, bar.y - 6)}
              fontSize={VALUE_FONT}
              fontWeight={FontWeight.semibold}
              fill={colors.text}
              textAnchor="middle">
              {label}
            </SvgText>
          );
        })}

        {geom.bars.map((bar) => {
          const isLast = bar.index === lastIndex;
          const stepped = bar.index % geom.labelStep === 0;
          // 마지막 라벨과 겹치기 직전의 눈금 라벨은 버린다(마지막은 항상 보여준다).
          const tooCloseToLast = lastIndex - bar.index < geom.labelStep * 0.5;
          const show =
            isLast || bar.index === selectedIndex || (stepped && !tooCloseToLast);
          if (!show) return null;
          const half = estimateTextWidth(bar.label, TICK_FONT) / 2;
          const x = Math.min(
            Math.max(bar.cx, geom.plotLeft + half),
            Math.max(geom.plotLeft + half, geom.plotRight - half),
          );
          return (
            <SvgText
              key={`xlabel-${bar.index}`}
              x={x}
              y={height - 5}
              fontSize={TICK_FONT}
              fill={bar.index === selectedIndex ? colors.text : colors.textFaint}
              textAnchor="middle">
              {bar.label}
            </SvgText>
          );
        })}

        {onSelect
          ? geom.bars.map((bar) => (
              // 막대가 얇아도 손가락으로 집을 수 있게 슬롯 전체를 히트영역으로 깐다.
              <Rect
                key={`hit-${bar.index}`}
                x={bar.hitX}
                y={geom.plotTop}
                width={geom.slot}
                height={geom.plotBottom - geom.plotTop + X_LABEL_H}
                fill="transparent"
                onPress={() => handlePress(bar.index)}
              />
            ))
          : null}
      </Svg>
    </View>
  );
}
