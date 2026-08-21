/**
 * 활동 잔디밭. 세로 7행(월~일) x 가로 weeks 열.
 *
 * 오른쪽 끝이 항상 "이번 주"가 되도록 오늘이 속한 주의 일요일까지 채운다. 볼륨은 절대값 대신
 * 그 구간의 최대값 기준 4단계로 나눈다(사람마다 볼륨 스케일이 달라 고정 임계값은 의미가 없다).
 */
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Rect, Text as SvgText } from 'react-native-svg';

import { Text } from '@/components/ui';
import { addDays, dateKey, weekEndMon, weekStartMon } from '@/lib/date';
import { FontSize, Spacing, useColors } from '@/theme';

export type ActivityHeatmapProps = {
  days: { date: string; volume: number }[];
  weeks?: number;
  onSelectDay?: (date: string) => void;
};

const CELL = 14;
const GAP = 3;
const ROW_LABEL_W = 18;
const MONTH_LABEL_H = 14;
/** 월/수/금만 표시한다. 7줄 다 쓰면 글자가 붙는다. */
const LABELED_ROWS = new Set([0, 2, 4]);
const ROW_LABELS = ['월', '화', '수', '목', '금', '토', '일'];

export function ActivityHeatmap({ days, weeks = 16, onSelectDay }: ActivityHeatmapProps) {
  const colors = useColors();

  const { columns, max } = useMemo(() => {
    const byDate = new Map(days.map((d) => [d.date, d.volume]));
    const firstDay = addDays(weekStartMon(weekEndMon(new Date())), -(weeks - 1) * 7);

    const cols: { key: string; volume: number; date: Date }[][] = [];
    let peak = 0;

    for (let w = 0; w < weeks; w++) {
      const col: { key: string; volume: number; date: Date }[] = [];
      for (let d = 0; d < 7; d++) {
        const date = addDays(firstDay, w * 7 + d);
        const key = dateKey(date);
        const volume = byDate.get(key) ?? 0;
        if (volume > peak) peak = volume;
        col.push({ key, volume, date });
      }
      cols.push(col);
    }
    return { columns: cols, max: peak };
  }, [days, weeks]);

  const width = ROW_LABEL_W + weeks * (CELL + GAP);
  const height = MONTH_LABEL_H + 7 * (CELL + GAP);
  const today = dateKey(new Date());

  /** 0(없음) ~ 4(최대) */
  const level = (volume: number) => {
    if (volume <= 0 || max <= 0) return 0;
    return Math.min(4, Math.ceil((volume / max) * 4));
  };

  const LEVEL_ALPHA = [0, 0.28, 0.5, 0.74, 1];

  if (days.length === 0) {
    return (
      <View style={[styles.empty, { height }]}>
        <Text variant="footnote" color="textFaint">
          아직 기록이 없어요
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <Svg width={width} height={height}>
        {/* 월 라벨: 그 달의 첫 주 컬럼 위에만 붙인다. */}
        {columns.map((col, w) => {
          const first = col[0].date;
          const prev = w > 0 ? columns[w - 1][0].date : null;
          if (prev && prev.getMonth() === first.getMonth()) return null;
          return (
            <SvgText
              key={`m-${w}`}
              x={ROW_LABEL_W + w * (CELL + GAP)}
              y={MONTH_LABEL_H - 4}
              fontSize={FontSize.micro}
              fill={colors.textFaint}>
              {`${first.getMonth() + 1}월`}
            </SvgText>
          );
        })}

        {ROW_LABELS.map((label, r) =>
          LABELED_ROWS.has(r) ? (
            <SvgText
              key={`r-${r}`}
              x={0}
              y={MONTH_LABEL_H + r * (CELL + GAP) + CELL - 3}
              fontSize={FontSize.micro}
              fill={colors.textFaint}>
              {label}
            </SvgText>
          ) : null,
        )}

        {columns.map((col, w) =>
          col.map((cell, r) => {
            const lv = level(cell.volume);
            const isToday = cell.key === today;
            return (
              <Rect
                key={cell.key}
                x={ROW_LABEL_W + w * (CELL + GAP)}
                y={MONTH_LABEL_H + r * (CELL + GAP)}
                width={CELL}
                height={CELL}
                rx={3}
                fill={lv === 0 ? colors.heatEmpty : colors.primary}
                fillOpacity={lv === 0 ? 1 : LEVEL_ALPHA[lv]}
                stroke={isToday ? colors.text : 'transparent'}
                strokeWidth={isToday ? 1.5 : 0}
                onPress={onSelectDay ? () => onSelectDay(cell.key) : undefined}
              />
            );
          }),
        )}
      </Svg>

      <View style={styles.legend}>
        <Text variant="micro" color="textFaint">
          적음
        </Text>
        {[0, 1, 2, 3, 4].map((lv) => (
          <View
            key={lv}
            style={{
              width: 10,
              height: 10,
              borderRadius: 2,
              backgroundColor: lv === 0 ? colors.heatEmpty : colors.primary,
              opacity: lv === 0 ? 1 : LEVEL_ALPHA[lv],
            }}
          />
        ))}
        <Text variant="micro" color="textFaint">
          많음
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.sm },
  empty: { alignItems: 'center', justifyContent: 'center' },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-end' },
});
