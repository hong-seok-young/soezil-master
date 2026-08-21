/**
 * 1RM·체중 추이 꺾은선 차트.
 *
 * x 는 데이터의 t(epoch ms) 기준이라 기록이 띄엄띄엄해도 간격이 실제 날짜 비율대로 벌어진다.
 * 점이 너무 많으면 선만 남기고(30개 초과) 점을 지운다 — 촘촘한 원이 겹쳐 선이 뭉개지기 때문.
 */
import { useId, useMemo, type ReactElement } from 'react';
import { View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Line,
  Path,
  Stop,
  Text as SvgText,
} from 'react-native-svg';

import { Text } from '@/components/ui';
import { format as formatDate } from '@/lib/date';
import { trimNum } from '@/lib/format';
import { FontSize, FontWeight, useColors } from '@/theme';
import { useChartWidth } from './use-chart-width';

export type LineChartPoint = { t: number; value: number };

export type LineChartProps = {
  data: LineChartPoint[];
  height?: number;
  color?: string;
  /** 선 아래를 선 색의 알파 그라디언트로 채운다. */
  area?: boolean;
  valueFormatter?: (v: number) => string;
};

const PAD_TOP = 14;
const PAD_LEFT = 6;
const X_LABEL_H = 18;
const LABEL_FONT = FontSize.micro;
const VALUE_FONT = FontSize.caption;
/** 점을 찍을 최대 개수. 넘으면 선만 그린다. */
const MAX_DOTS = 30;
const DAY_MS = 86_400_000;

const WIDE_CHAR = /[ᄀ-ᇿ㄰-㆏가-힯一-鿿]/;

function estimateTextWidth(s: string, fontSize: number): number {
  let w = 0;
  for (const ch of s) w += WIDE_CHAR.test(ch) ? fontSize : fontSize * 0.56;
  return w;
}

function defaultValueFormat(v: number): string {
  return Number.isInteger(v) ? v.toLocaleString('ko-KR') : trimNum(v, 1);
}

function round(v: number): string {
  return v.toFixed(2);
}

export function LineChart({
  data,
  height = 180,
  color,
  area = false,
  valueFormatter,
}: LineChartProps): ReactElement {
  const colors = useColors();
  const { width, onLayout } = useChartWidth();
  const rawId = useId();
  // useId 결과에는 ':' 같은 문자가 섞여서 url(#id) 참조가 깨질 수 있어 영숫자만 남긴다.
  const gradientId = `lc${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;

  const format = valueFormatter ?? defaultValueFormat;

  const geom = useMemo(() => {
    if (data.length === 0) return null;

    const sorted = [...data].sort((a, b) => a.t - b.t);
    const values = sorted.map((p) => p.value);
    const minValue = Math.min(...values);
    const maxValue = Math.max(...values);

    const minLabel = format(minValue);
    const maxLabel = format(maxValue);
    const gutter = Math.min(
      78,
      Math.max(
        30,
        Math.max(estimateTextWidth(minLabel, VALUE_FONT), estimateTextWidth(maxLabel, VALUE_FONT)) +
          10,
      ),
    );

    const plotLeft = PAD_LEFT;
    const plotRight = width - gutter;
    const plotTop = PAD_TOP;
    const plotBottom = height - X_LABEL_H;
    const plotW = plotRight - plotLeft;
    const plotH = plotBottom - plotTop;
    if (plotW <= 8 || plotH <= 8) return null;

    // 값이 하나뿐이거나 전부 같으면 0으로 나누게 되므로 위아래로 여유를 만들어 중앙에 놓는다.
    let lo = minValue;
    let hi = maxValue;
    if (hi - lo < 1e-9) {
      const pad = Math.max(Math.abs(hi) * 0.1, 1);
      lo = hi - pad;
      hi = hi + pad;
    } else {
      const pad = (hi - lo) * 0.14;
      lo -= pad;
      hi += pad;
    }

    const tFirst = sorted[0].t;
    const tLast = sorted[sorted.length - 1].t;
    const tSpan = tLast - tFirst;
    const single = sorted.length === 1;
    const yOf = (v: number) => plotBottom - ((v - lo) / (hi - lo)) * plotH;
    // 시각이 전부 같은 예외 상황(같은 ms 에 여러 기록)에서는 시간 대신 순서로 벌린다.
    const xOf = (t: number, i: number) => {
      if (tSpan > 0) return plotLeft + ((t - tFirst) / tSpan) * plotW;
      if (sorted.length > 1) return plotLeft + (plotW * i) / (sorted.length - 1);
      return plotLeft + plotW / 2;
    };

    const pts = sorted.map((p, i) => ({ ...p, x: xOf(p.t, i), y: yOf(p.value) }));

    const linePath = single
      ? `M${round(plotLeft)} ${round(pts[0].y)} L${round(plotRight)} ${round(pts[0].y)}`
      : pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${round(p.x)} ${round(p.y)}`).join(' ');

    const areaPath = single
      ? null
      : `${linePath} L${round(plotRight)} ${round(plotBottom)} L${round(plotLeft)} ${round(
          plotBottom,
        )} Z`;

    const spanDays = tSpan / DAY_MS;
    const pattern = spanDays > 400 ? 'yy.M' : 'M/d';
    const xLabels: { x: number; label: string; anchor: 'start' | 'middle' | 'end' }[] = single
      ? [{ x: plotLeft + plotW / 2, label: formatDate(tFirst, pattern), anchor: 'middle' }]
      : [
          { x: plotLeft, label: formatDate(tFirst, pattern), anchor: 'start' },
          ...(plotW > 190
            ? [
                {
                  x: plotLeft + plotW / 2,
                  label: formatDate(tFirst + tSpan / 2, pattern),
                  anchor: 'middle' as const,
                },
              ]
            : []),
          { x: plotRight, label: formatDate(tLast, pattern), anchor: 'end' },
        ];

    const maxPoint = pts.reduce((acc, p) => (p.value > acc.value ? p : acc), pts[0]);
    const minPoint = pts.reduce((acc, p) => (p.value < acc.value ? p : acc), pts[0]);

    // 우측 라벨은 자기 값의 높이에 붙이되, 위아래로 잘리거나 서로 겹치지 않게 민다.
    const clampY = (y: number) => Math.min(Math.max(y, plotTop + VALUE_FONT), plotBottom);
    let maxLabelY = clampY(yOf(maxValue) + VALUE_FONT * 0.36);
    let minLabelY = clampY(yOf(minValue) + VALUE_FONT * 0.36);
    if (minLabelY - maxLabelY < VALUE_FONT * 1.25) {
      const mid = (minLabelY + maxLabelY) / 2;
      maxLabelY = clampY(mid - VALUE_FONT * 0.7);
      minLabelY = clampY(mid + VALUE_FONT * 0.7);
    }

    return {
      pts,
      single,
      linePath,
      areaPath,
      plotLeft,
      plotRight,
      plotTop,
      plotBottom,
      gutter,
      xLabels,
      minLabel,
      maxLabel,
      minLabelY,
      maxLabelY,
      maxPoint,
      minPoint,
      showDots: pts.length <= MAX_DOTS,
      gridYs: [plotTop, plotTop + (plotBottom - plotTop) / 2, plotBottom],
    };
  }, [data, format, height, width]);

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

  return (
    <View style={{ height }} onLayout={onLayout}>
      <Svg width={width} height={height}>
        {area && geom.areaPath ? (
          <Defs>
            <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={series} stopOpacity={0.32} />
              <Stop offset="1" stopColor={series} stopOpacity={0} />
            </LinearGradient>
          </Defs>
        ) : null}

        {geom.gridYs.map((y, i) => (
          <Line
            key={`grid-${i}`}
            x1={geom.plotLeft}
            y1={y}
            x2={geom.plotRight}
            y2={y}
            stroke={colors.border}
            strokeWidth={1}
            strokeDasharray={i === 2 ? undefined : [3, 4]}
          />
        ))}

        {area && geom.areaPath ? <Path d={geom.areaPath} fill={`url(#${gradientId})`} /> : null}

        <Path
          d={geom.linePath}
          fill="none"
          stroke={series}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          // 기록이 하나뿐이면 추세가 없으므로 점선으로 "아직 비교할 게 없다"를 표현한다.
          strokeDasharray={geom.single ? [4, 5] : undefined}
        />

        {geom.showDots
          ? geom.pts.map((p, i) => {
              const isLast = i === geom.pts.length - 1;
              return (
                <Circle
                  key={`dot-${p.t}-${i}`}
                  cx={p.x}
                  cy={p.y}
                  r={isLast ? 4 : 2.6}
                  fill={series}
                  stroke={isLast ? colors.bg : undefined}
                  strokeWidth={isLast ? 2 : 0}
                />
              );
            })
          : null}

        {!geom.showDots ? (
          <>
            <Circle
              cx={geom.maxPoint.x}
              cy={geom.maxPoint.y}
              r={3.4}
              fill={series}
              stroke={colors.bg}
              strokeWidth={1.5}
            />
            <Circle
              cx={geom.minPoint.x}
              cy={geom.minPoint.y}
              r={3.4}
              fill={series}
              stroke={colors.bg}
              strokeWidth={1.5}
            />
          </>
        ) : null}

        <SvgText
          x={width - 4}
          y={geom.maxLabelY}
          fontSize={VALUE_FONT}
          fontWeight={FontWeight.semibold}
          fill={colors.text}
          textAnchor="end">
          {geom.maxLabel}
        </SvgText>
        {geom.minLabel !== geom.maxLabel ? (
          <SvgText
            x={width - 4}
            y={geom.minLabelY}
            fontSize={VALUE_FONT}
            fill={colors.textFaint}
            textAnchor="end">
            {geom.minLabel}
          </SvgText>
        ) : null}

        {geom.xLabels.map((l) => (
          <SvgText
            key={`xlabel-${l.label}-${l.anchor}`}
            x={l.x}
            y={height - 5}
            fontSize={LABEL_FONT}
            fill={colors.textFaint}
            textAnchor={l.anchor}>
            {l.label}
          </SvgText>
        ))}
      </Svg>
    </View>
  );
}
