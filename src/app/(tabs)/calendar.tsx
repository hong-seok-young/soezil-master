/** 기록 탭 — 월간 달력 + 선택한 날짜의 운동, 그 아래 전체 기록 리스트. */
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Badge, Card, EmptyState, Header, IconButton, Screen, Section, Text } from '@/components/ui';
import { listSessionsInRange } from '@/db/repo/sessions';
import { getCalendarDays } from '@/db/repo/stats';
import { useAsync } from '@/hooks/use-async';
import {
  WEEKDAY_KO,
  dateKey,
  endOfDayMs,
  endOfMonth,
  formatDateKo,
  formatMonthKo,
  monthGrid,
  shiftMonth,
  startOfDayMs,
  startOfMonth,
  todayKey,
} from '@/lib/date';
import { formatDuration, formatVolume } from '@/lib/format';
import { MUSCLE_GROUP_LABEL } from '@/lib/labels';
import { ChartSeries, Radius, Spacing, useColors } from '@/theme';
import type { MuscleGroup } from '@/types/models';

/** 근육군마다 고정 색을 줘서 달력 점만 보고도 무슨 날인지 알게 한다. */
const GROUP_COLOR: Record<MuscleGroup, string> = {
  chest: ChartSeries[0],
  back: ChartSeries[1],
  shoulder: ChartSeries[2],
  arm: ChartSeries[3],
  leg: ChartSeries[4],
  core: ChartSeries[5],
  cardio: ChartSeries[6],
  etc: ChartSeries[7],
};

export default function CalendarScreen() {
  const router = useRouter();
  const colors = useColors();

  const [anchor, setAnchor] = useState(() => startOfMonth(new Date()));
  const [selected, setSelected] = useState<string | null>(todayKey());

  const monthStart = startOfMonth(anchor).getTime();
  const monthEnd = endOfMonth(anchor).getTime();

  // 달력은 앞뒤 주가 걸치므로 그리드 전체 범위를 조회한다.
  const grid = useMemo(() => monthGrid(anchor), [anchor]);
  const gridStart = startOfDayMs(grid[0]);
  const gridEnd = endOfDayMs(grid[grid.length - 1]);

  const { data: days } = useAsync(() => getCalendarDays(gridStart, gridEnd), [gridStart, gridEnd]);
  const { data: monthSessions } = useAsync(
    () => listSessionsInRange(monthStart, monthEnd),
    [monthStart, monthEnd],
  );

  const byDate = useMemo(() => new Map((days ?? []).map((d) => [d.date, d])), [days]);

  const selectedSessions = useMemo(() => {
    if (!selected || !monthSessions) return [];
    return monthSessions.filter((s) => dateKey(s.startedAt) === selected);
  }, [selected, monthSessions]);

  const monthTotals = useMemo(() => {
    const list = monthSessions ?? [];
    const dayCount = new Set(list.map((s) => dateKey(s.startedAt))).size;
    return {
      days: dayCount,
      volume: list.reduce((a, s) => a + s.totalVolume, 0),
      durationSec: list.reduce((a, s) => a + s.durationSec, 0),
    };
  }, [monthSessions]);

  const currentMonth = startOfMonth(anchor).getMonth();

  return (
    <Screen scroll tabBarPadding>
      <Header title="기록" large />

      <View style={styles.body}>
        {/* 월 이동 */}
        <View style={styles.monthBar}>
          <IconButton icon="chevron-back" onPress={() => setAnchor(shiftMonth(anchor, -1))} />
          <Pressable onPress={() => setAnchor(startOfMonth(new Date()))} style={styles.monthLabel}>
            <Text variant="title3" weight="bold">
              {formatMonthKo(anchor)}
            </Text>
          </Pressable>
          <IconButton icon="chevron-forward" onPress={() => setAnchor(shiftMonth(anchor, 1))} />
        </View>

        <Card>
          {/* 요일 머리글 */}
          <View style={styles.weekRow}>
            {WEEKDAY_KO.map((w, i) => (
              <View key={w} style={styles.cell}>
                <Text
                  variant="micro"
                  center
                  style={{ color: i === 6 ? colors.danger : i === 5 ? colors.info : colors.textFaint }}>
                  {w}
                </Text>
              </View>
            ))}
          </View>

          {/* 6주 그리드 */}
          {Array.from({ length: grid.length / 7 }, (_, week) => (
            <View key={week} style={styles.weekRow}>
              {grid.slice(week * 7, week * 7 + 7).map((date) => {
                const key = dateKey(date);
                const entry = byDate.get(key);
                const dim = date.getMonth() !== currentMonth;
                const isToday = key === todayKey();
                const isSel = key === selected;

                return (
                  <Pressable
                    key={key}
                    onPress={() => setSelected(isSel ? null : key)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSel }}
                    accessibilityLabel={`${date.getMonth() + 1}월 ${date.getDate()}일${
                      entry ? `, 운동 ${entry.sessionCount}회` : ', 기록 없음'
                    }`}
                    style={styles.cell}>
                    <View
                      style={[
                        styles.dayBox,
                        isSel && { backgroundColor: colors.primaryWash, borderColor: colors.primary },
                        !isSel && isToday && { borderColor: colors.borderStrong },
                      ]}>
                      <Text
                        variant="footnote"
                        weight={isToday || isSel ? 'bold' : 'regular'}
                        tabular
                        center
                        style={{ color: dim ? colors.textFaint : colors.text, opacity: dim ? 0.5 : 1 }}>
                        {date.getDate()}
                      </Text>
                      <View style={styles.dots}>
                        {(entry?.groups ?? []).slice(0, 3).map((g) => (
                          <View
                            key={g}
                            style={[styles.dot, { backgroundColor: GROUP_COLOR[g] }]}
                          />
                        ))}
                      </View>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}

          {/* 이번 달 합계 */}
          <View style={[styles.monthTotals, { borderTopColor: colors.border }]}>
            <MonthStat label="운동한 날" value={`${monthTotals.days}일`} />
            <MonthStat label="총 볼륨" value={`${formatVolume(monthTotals.volume)}kg`} />
            <MonthStat label="총 시간" value={formatDuration(monthTotals.durationSec)} />
          </View>
        </Card>

        {/* 선택한 날 */}
        {selected ? (
          <Section title={formatDateKo(new Date(`${selected}T00:00:00`))}>
            {selectedSessions.length > 0 ? (
              <View style={{ gap: Spacing.sm }}>
                {selectedSessions.map((s) => (
                  <SessionCard
                    key={s.id}
                    name={s.name}
                    groups={s.groups}
                    sets={s.totalSets}
                    volume={s.totalVolume}
                    durationSec={s.durationSec}
                    onPress={() => router.push(`/session/${s.id}`)}
                  />
                ))}
              </View>
            ) : (
              <Card tone="alt">
                <Text variant="footnote" color="textFaint" center>
                  이 날은 운동 기록이 없어요
                </Text>
              </Card>
            )}
          </Section>
        ) : null}

        {/* 이번 달 전체 */}
        <Section title="이번 달 운동">
          {monthSessions && monthSessions.length > 0 ? (
            <View style={{ gap: Spacing.sm }}>
              {monthSessions.map((s) => (
                <SessionCard
                  key={s.id}
                  name={s.name}
                  date={formatDateKo(s.startedAt)}
                  groups={s.groups}
                  sets={s.totalSets}
                  volume={s.totalVolume}
                  durationSec={s.durationSec}
                  onPress={() => router.push(`/session/${s.id}`)}
                />
              ))}
            </View>
          ) : (
            <EmptyState
              icon="calendar-outline"
              title="이번 달 기록이 없어요"
              description="운동을 시작하면 달력에 표시됩니다."
            />
          )}
        </Section>
      </View>
    </Screen>
  );
}

function MonthStat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text variant="micro" color="textFaint">
        {label}
      </Text>
      <Text variant="footnote" weight="bold" tabular>
        {value}
      </Text>
    </View>
  );
}

function SessionCard({
  name,
  date,
  groups,
  sets,
  volume,
  durationSec,
  onPress,
}: {
  name: string;
  date?: string;
  groups: MuscleGroup[];
  sets: number;
  volume: number;
  durationSec: number;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Card onPress={onPress} tone="alt">
      <View style={styles.sessionRow}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="footnote" weight="semibold" numberOfLines={1}>
            {name}
          </Text>
          <Text variant="caption" color="textFaint" tabular>
            {date ? `${date} · ` : ''}
            {sets}세트 · {formatVolume(volume)}kg · {formatDuration(durationSec)}
          </Text>
          <View style={styles.tags}>
            {groups.map((g) => (
              <Badge key={g} label={MUSCLE_GROUP_LABEL[g]} tone="muted" small />
            ))}
          </View>
        </View>
        <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.huge, gap: Spacing.lg },
  monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monthLabel: { paddingHorizontal: Spacing.md, minHeight: 44, justifyContent: 'center' },
  weekRow: { flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center', paddingVertical: 2 },
  dayBox: {
    width: 40,
    height: 42,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  dots: { flexDirection: 'row', gap: 2, height: 4 },
  dot: { width: 4, height: 4, borderRadius: 2 },
  monthTotals: {
    flexDirection: 'row',
    gap: Spacing.md,
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
  },
  sessionRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
});
