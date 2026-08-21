/** 통계 탭 — 기간별 볼륨 추이, 부위 비중/히트맵, 요일 습관, 자주 한 운동, 누적 총합. */
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BarChart, BodyMap, DonutChart } from '@/components/charts';
import {
  Card,
  Chip,
  ChipRow,
  EmptyState,
  Header,
  ProgressBar,
  Screen,
  Section,
  StatGrid,
  StatTile,
  Text,
} from '@/components/ui';
import {
  getGroupVolume,
  getLifetimeTotals,
  getVolumeTrend,
  getWeekdayFrequency,
  listTopExercises,
} from '@/db/repo/stats';
import { useAsync } from '@/hooks/use-async';
import { WEEKDAY_KO, formatDateKo, monthRange, weekRange } from '@/lib/date';
import { formatDurationKo, formatVolume } from '@/lib/format';
import { MUSCLE_GROUP_LABEL } from '@/lib/labels';
import { useSettings } from '@/store/settings';
import { ChartSeries, Spacing, useColors } from '@/theme';
import type { MuscleGroup, Period } from '@/types/models';

const PERIODS: { key: Period; label: string }[] = [
  { key: 'week', label: '주' },
  { key: 'month', label: '월' },
  { key: 'year', label: '연' },
  { key: 'all', label: '전체' },
];

export default function StatsScreen() {
  const router = useRouter();
  const colors = useColors();
  const unit = useSettings((s) => s.unit);

  const [period, setPeriod] = useState<Period>('week');
  const [picked, setPicked] = useState<number | null>(null);

  const { data: trend } = useAsync(() => getVolumeTrend(period), [period]);
  const { data: totals } = useAsync(() => getLifetimeTotals(), []);
  const { data: weekday } = useAsync(() => getWeekdayFrequency(), []);
  const { data: top } = useAsync(() => listTopExercises(8), []);

  // 부위 비중은 "이번 주 / 이번 달" 두 축만 있으면 충분하다.
  const [groupScope, setGroupScope] = useState<'week' | 'month'>('week');
  const scopeRange = groupScope === 'week' ? weekRange() : monthRange();
  const { data: groupVolume } = useAsync(
    () => getGroupVolume(scopeRange.start, scopeRange.end),
    [groupScope, scopeRange.start, scopeRange.end],
  );

  const barData = useMemo(
    () => (trend ?? []).map((p) => ({ label: p.label, value: p.volume })),
    [trend],
  );

  const donutData = useMemo(
    () =>
      (groupVolume ?? [])
        .filter((g) => g.volume > 0)
        .map((g, i) => ({
          label: MUSCLE_GROUP_LABEL[g.group],
          value: g.volume,
          color: ChartSeries[i % ChartSeries.length],
        })),
    [groupVolume],
  );

  const volumeByGroup = useMemo(() => {
    const out: Partial<Record<MuscleGroup, number>> = {};
    for (const g of groupVolume ?? []) out[g.group] = g.volume;
    return out;
  }, [groupVolume]);

  const scopeTotal = (groupVolume ?? []).reduce((a, g) => a + g.volume, 0);
  const maxWeekday = Math.max(1, ...(weekday ?? [0]));
  const selectedPoint = picked != null ? trend?.[picked] : undefined;

  return (
    <Screen scroll tabBarPadding>
      <Header title="통계" large />

      <View style={styles.body}>
        {/* 볼륨 추이 */}
        <Section title="볼륨 추이">
          <ChipRow>
            {PERIODS.map((p) => (
              <Chip
                key={p.key}
                label={p.label}
                selected={period === p.key}
                onPress={() => {
                  setPeriod(p.key);
                  setPicked(null);
                }}
              />
            ))}
          </ChipRow>
          <Card>
            {selectedPoint ? (
              <View style={styles.pickedRow}>
                <Text variant="caption" color="textFaint">
                  {selectedPoint.label}
                </Text>
                <Text variant="footnote" weight="bold" tabular>
                  {formatVolume(selectedPoint.volume, unit)}
                  {unit} · {selectedPoint.sets}세트
                </Text>
              </View>
            ) : null}
            <BarChart
              data={barData}
              height={190}
              highlightLast
              selectedIndex={picked}
              onSelect={(i) => setPicked(picked === i ? null : i)}
              valueFormatter={(v) => `${formatVolume(v, unit)}`}
            />
          </Card>
        </Section>

        {/* 부위 비중 */}
        <Section title="부위 비중">
          <ChipRow>
            <Chip
              label="이번 주"
              selected={groupScope === 'week'}
              onPress={() => setGroupScope('week')}
            />
            <Chip
              label="이번 달"
              selected={groupScope === 'month'}
              onPress={() => setGroupScope('month')}
            />
          </ChipRow>

          {donutData.length > 0 ? (
            <Card>
              <View style={styles.donutRow}>
                <DonutChart
                  data={donutData}
                  size={148}
                  centerLabel={groupScope === 'week' ? '이번 주' : '이번 달'}
                  centerValue={`${formatVolume(scopeTotal, unit)}`}
                />
                <View style={styles.legend}>
                  {donutData.map((d) => (
                    <View key={d.label} style={styles.legendRow}>
                      <View style={[styles.legendDot, { backgroundColor: d.color }]} />
                      <Text variant="caption" style={{ flex: 1 }}>
                        {d.label}
                      </Text>
                      <Text variant="caption" color="textDim" tabular>
                        {Math.round((d.value / Math.max(1, scopeTotal)) * 100)}%
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            </Card>
          ) : (
            <Card tone="alt">
              <Text variant="footnote" color="textFaint" center>
                {groupScope === 'week' ? '이번 주' : '이번 달'} 기록이 아직 없어요
              </Text>
            </Card>
          )}
        </Section>

        {/* 인체 히트맵 */}
        <Section title="부위 히트맵">
          <Card>
            <BodyMap volumeByGroup={volumeByGroup} height={320} />
          </Card>
        </Section>

        {/* 요일 습관 */}
        <Section title="요일별 습관">
          <Card>
            <View style={{ gap: Spacing.sm }}>
              {WEEKDAY_KO.map((w, i) => {
                const count = weekday?.[i] ?? 0;
                return (
                  <View key={w} style={styles.weekdayRow}>
                    <Text variant="footnote" style={{ width: 22 }}>
                      {w}
                    </Text>
                    <View style={{ flex: 1 }}>
                      <ProgressBar value={count} max={maxWeekday} height={8} />
                    </View>
                    <Text variant="caption" color="textDim" tabular style={{ width: 34, textAlign: 'right' }}>
                      {count}회
                    </Text>
                  </View>
                );
              })}
            </View>
          </Card>
        </Section>

        {/* 자주 한 운동 */}
        <Section title="자주 한 운동">
          {top && top.length > 0 ? (
            <Card padded={false}>
              {top.map((t, i) => (
                <View
                  key={t.exerciseId}
                  style={[
                    styles.topRow,
                    i > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                  ]}>
                  <Text variant="footnote" weight="bold" color="textFaint" tabular style={{ width: 20 }}>
                    {i + 1}
                  </Text>
                  <Text variant="footnote" numberOfLines={1} style={{ flex: 1 }}>
                    {t.exerciseName}
                  </Text>
                  <Text variant="caption" color="textDim" tabular>
                    {t.sessions}회 · {formatVolume(t.volume, unit)}
                    {unit}
                  </Text>
                </View>
              ))}
            </Card>
          ) : (
            <EmptyState icon="stats-chart-outline" title="아직 데이터가 없어요" />
          )}
        </Section>

        {/* 누적 */}
        <Section title="누적 기록">
          <StatGrid>
            <StatTile label="총 운동" value={String(totals?.sessions ?? 0)} unit="회" icon="calendar-outline" />
            <StatTile
              label="총 볼륨"
              value={formatVolume(totals?.volume ?? 0, unit)}
              unit={unit}
              icon="barbell-outline"
            />
            <StatTile label="총 세트" value={String(totals?.sets ?? 0)} unit="세트" icon="layers-outline" />
            <StatTile label="총 횟수" value={String(totals?.reps ?? 0)} unit="회" icon="repeat-outline" />
          </StatGrid>
          <Text variant="caption" color="textFaint">
            총 운동 시간 {formatDurationKo(totals?.durationSec ?? 0)}
            {totals?.firstSessionAt ? ` · 시작 ${formatDateKo(totals.firstSessionAt)}` : ''}
          </Text>
        </Section>

        <Text
          variant="caption"
          color="primary"
          center
          onPress={() => router.push('/body')}
          style={styles.bodyLink}>
          체중·체지방 기록 보기 →
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.huge, gap: Spacing.lg },
  pickedRow: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.sm, marginBottom: Spacing.sm },
  donutRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.lg },
  legend: { flex: 1, gap: Spacing.xs },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  weekdayRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  bodyLink: { paddingVertical: Spacing.md },
});
