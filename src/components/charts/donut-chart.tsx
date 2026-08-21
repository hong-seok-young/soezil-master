/**
 * 부위 비중 도넛.
 *
 * 조각은 Path 의 arc(A) 명령으로 직접 그린다. 비중이 아주 작은 부위(1~2%)도 "했다"는 사실이
 * 보여야 하므로 최소 각도를 보장하고, 그만큼을 여유 있는 조각에서 비례로 깎는다.
 */
import { type ReactElement } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path, Text as SvgText } from 'react-native-svg';

import { Text } from '@/components/ui';
import { FontSize, FontWeight, useColors } from '@/theme';

export type DonutChartDatum = { label: string; value: number; color: string };

export type DonutChartProps = {
  data: DonutChartDatum[];
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerValue?: string;
};

const DEFAULT_SIZE = 168;
const DEFAULT_THICKNESS = 22;
/** 조각 사이 간격(도). */
const GAP_DEG = 1;
/** 3% 미만 조각도 최소 이 각도는 차지하게 한다. */
const MIN_SLICE_DEG = 8;

function polar(cx: number, cy: number, r: number, deg: number): { x: number; y: number } {
  // 12시 방향에서 시작해 시계방향으로 도는 각도 체계.
  const rad = ((deg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function arcPath(
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  from: number,
  to: number,
): string {
  const large = to - from > 180 ? 1 : 0;
  const o1 = polar(cx, cy, rOuter, from);
  const o2 = polar(cx, cy, rOuter, to);
  const i2 = polar(cx, cy, rInner, to);
  const i1 = polar(cx, cy, rInner, from);
  const n = (v: number) => v.toFixed(2);
  return [
    `M${n(o1.x)} ${n(o1.y)}`,
    `A${n(rOuter)} ${n(rOuter)} 0 ${large} 1 ${n(o2.x)} ${n(o2.y)}`,
    `L${n(i2.x)} ${n(i2.y)}`,
    `A${n(rInner)} ${n(rInner)} 0 ${large} 0 ${n(i1.x)} ${n(i1.y)}`,
    'Z',
  ].join(' ');
}

/**
 * 값 비율을 각도로 바꾼다. 작은 조각에 최소 각도를 주고, 늘어난 만큼을
 * 여유 있는 조각에서만 비례로 회수한다(모두 작으면 균등 분배).
 */
function allocateAngles(values: number[]): number[] {
  const n = values.length;
  if (n === 0) return [];
  const total = values.reduce((acc, v) => acc + v, 0);
  const available = 360 - (n > 1 ? GAP_DEG * n : 0);
  if (total <= 0) return values.map(() => available / n);
  if (n * MIN_SLICE_DEG >= available) return values.map(() => available / n);

  const raw = values.map((v) => (v / total) * available);
  const boosted = raw.map((d) => Math.max(d, MIN_SLICE_DEG));
  const extra = boosted.reduce((acc, d) => acc + d, 0) - available;
  if (extra <= 0.0001) return boosted;

  const donors = raw.map((d) => (d > MIN_SLICE_DEG ? d - MIN_SLICE_DEG : 0));
  const donorTotal = donors.reduce((acc, d) => acc + d, 0);
  if (donorTotal <= 0) return values.map(() => available / n);
  return boosted.map((d, i) => d - (donors[i] / donorTotal) * extra);
}

export function DonutChart({
  data,
  size = DEFAULT_SIZE,
  thickness = DEFAULT_THICKNESS,
  centerLabel,
  centerValue,
}: DonutChartProps): ReactElement {
  const colors = useColors();

  const slices = data.filter((d) => d.value > 0);

  if (slices.length === 0) {
    return (
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <Text variant="footnote" color="textFaint" center>
          아직 기록이 없어요
        </Text>
      </View>
    );
  }

  // size 로 지정된 고정 정사각형이다. 폭을 재지 않으므로 flex 행 안에서도 찌그러지지 않는다.
  const box = Math.max(48, size);
  const stroke = Math.max(6, Math.min(thickness, box / 2 - 4));
  const cx = box / 2;
  const cy = box / 2;
  const rOuter = box / 2 - 1;
  const rInner = rOuter - stroke;

  // map 콜백에서 누적 변수를 고쳐 쓰면 React Compiler 가 "렌더 후 변수 재할당"으로 잡는다.
  // 클로저를 만들지 않는 for 루프로 각도를 누적한다.
  const angles = allocateAngles(slices.map((d) => d.value));
  const arcs: { label: string; value: number; color: string; from: number; to: number }[] = [];
  let cursor = 0;
  for (let i = 0; i < slices.length; i += 1) {
    const from = cursor;
    const to = cursor + angles[i];
    arcs.push({ ...slices[i], from, to });
    cursor = to + GAP_DEG;
  }

  const valueFont = FontSize.title2;
  const labelFont = FontSize.caption;
  const hasValue = !!centerValue;
  const hasLabel = !!centerLabel;
  const valueY = hasLabel ? cy + valueFont * 0.14 : cy + valueFont * 0.36;
  const labelY = hasValue ? valueY + labelFont * 1.5 : cy + labelFont * 0.36;

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={box} height={box}>
        {/* 조각 사이 간격으로 배경이 비쳐 보이면 지저분해서 트랙 링을 먼저 깐다. */}
        <Circle
          cx={cx}
          cy={cy}
          r={(rOuter + rInner) / 2}
          fill="none"
          stroke={colors.heatEmpty}
          strokeWidth={stroke}
        />

        {arcs.map((a, i) =>
          a.to - a.from >= 359.5 ? (
            <Circle
              key={`slice-${i}`}
              cx={cx}
              cy={cy}
              r={(rOuter + rInner) / 2}
              fill="none"
              stroke={a.color}
              strokeWidth={stroke}
              accessibilityLabel={a.label}
            />
          ) : (
            <Path
              key={`slice-${i}`}
              d={arcPath(cx, cy, rOuter, rInner, a.from, a.to)}
              fill={a.color}
              accessibilityLabel={a.label}
            />
          ),
        )}

        {hasValue ? (
          <SvgText
            x={cx}
            y={valueY}
            fontSize={valueFont}
            fontWeight={FontWeight.bold}
            fill={colors.text}
            textAnchor="middle">
            {centerValue}
          </SvgText>
        ) : null}
        {hasLabel ? (
          <SvgText
            x={cx}
            y={labelY}
            fontSize={labelFont}
            fill={colors.textFaint}
            textAnchor="middle">
            {centerLabel}
          </SvgText>
        ) : null}
      </Svg>
    </View>
  );
}
