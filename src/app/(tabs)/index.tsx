/**
 * 홈. "지금 뭘 해야 하는지"를 한 화면에 담는다.
 * 진행 중 운동 재개 → 이번 주 목표 → 빠른 시작(루틴) → 최근 기록 → 새 기록.
 */
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ActivityHeatmap } from '@/components/charts';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  RingProgress,
  Screen,
  Section,
  StatGrid,
  StatTile,
  Text,
  useToast,
} from '@/components/ui';
import { getProfile } from '@/db/repo/profile';
import { listRoutines } from '@/db/repo/routines';
import { listSessions } from '@/db/repo/sessions';
import { getCalendarDays, getHomeSummary, listRecentPRs } from '@/db/repo/stats';
import { useAsync } from '@/hooks/use-async';
import { addDays, formatRelativeKo, weekStartMon } from '@/lib/date';
import { formatDelta, formatDurationKo, formatVolume } from '@/lib/format';
import { MUSCLE_GROUP_LABEL } from '@/lib/labels';
import { useSessionStore } from '@/store/session';
import { useSettings } from '@/store/settings';
import { Radius, Spacing, useColors } from '@/theme';

const PR_KIND_LABEL = {
  weight: '최고 중량',
  '1rm': '추정 1RM',
  volume: '최고 볼륨',
  reps: '최다 횟수',
} as const;

export default function HomeScreen() {
  const router = useRouter();
  const colors = useColors();
  const toast = useToast();
  const unit = useSettings((s) => s.unit);

  // 끝난 세션이 스토어에 남아 있어도 '진행 중'으로 보이지 않게 status 까지 확인한다.
  const activeId = useSessionStore((s) => (s.detail?.status === 'active' ? s.detail.id : null));
  const start = useSessionStore((s) => s.start);

  const { data: profile } = useAsync(() => getProfile(), []);
  const { data: summary, reload: reloadSummary } = useAsync(() => getHomeSummary(), []);
  const { data: routines } = useAsync(() => listRoutines(), []);
  const { data: recent } = useAsync(() => listSessions({ limit: 5 }), []);
  const { data: prs } = useAsync(() => listRecentPRs(3), []);
  const { data: heatDays } = useAsync(
    () => getCalendarDays(addDays(weekStartMon(), -15 * 7).getTime(), Date.now()),
    [],
  );

  const beginWorkout = async (routineId: string | null) => {
    try {
      const sessionId = await start({ routineId });
      await reloadSummary();
      router.push(`/workout/${sessionId}`);
    } catch {
      toast('운동을 시작하지 못했어요', 'danger');
    }
  };

  const goal = summary?.weeklyGoalDays ?? profile?.weeklyGoalDays ?? 4;
  const doneDays = summary?.thisWeekSessions ?? 0;
  const delta = formatDelta(summary?.thisWeekVolume ?? 0, summary?.lastWeekVolume ?? 0);

  return (
    <Screen scroll tabBarPadding>
      <View style={styles.greeting}>
        <View style={{ flex: 1 }}>
          <Text variant="caption" color="textFaint">
            {new Date().getMonth() + 1}월 {new Date().getDate()}일
          </Text>
          <Text variant="title1" weight="bold">
            {profile?.nickname ? `${profile.nickname}님` : '쇠질 마스터'}
          </Text>
        </View>
        {(summary?.streakDays ?? 0) > 0 ? (
          <View style={[styles.streak, { backgroundColor: colors.primaryWash }]}>
            <Ionicons name="flame" size={16} color={colors.primary} />
            <Text variant="footnote" weight="bold" color="primary" tabular>
              {summary?.streakDays}일 연속
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.body}>
        {/* 진행 중이거나 시작하기 */}
        {activeId ? (
          <Card onPress={() => router.push(`/workout/${activeId}`)}>
            <View style={styles.resumeRow}>
              <View style={[styles.resumeDot, { backgroundColor: colors.primary }]} />
              <View style={{ flex: 1 }}>
                <Text variant="headline" weight="bold">
                  진행 중인 운동이 있어요
                </Text>
                <Text variant="caption" color="textDim">
                  눌러서 이어서 기록하세요
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.textFaint} />
            </View>
          </Card>
        ) : (
          <Button
            label="빈 운동 시작"
            icon="play"
            size="lg"
            onPress={() => beginWorkout(null)}
            full
          />
        )}

        {/* 이번 주 목표 */}
        <Card>
          <View style={styles.weekRow}>
            <RingProgress value={doneDays} max={goal} size={78} thickness={8}>
              <Text variant="title3" weight="bold" tabular>
                {doneDays}
              </Text>
              <Text variant="micro" color="textFaint">
                / {goal}일
              </Text>
            </RingProgress>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="caption" color="textFaint">
                이번 주
              </Text>
              <Text variant="title3" weight="bold">
                {doneDays >= goal ? '목표 달성! 🔥' : `${goal - doneDays}일 더 하면 목표 달성`}
              </Text>
              <Text variant="footnote" color="textDim" tabular>
                볼륨 {formatVolume(summary?.thisWeekVolume ?? 0, unit)}
                {unit}
                <Text
                  variant="footnote"
                  weight="semibold"
                  style={{
                    color:
                      delta.sign > 0 ? colors.success : delta.sign < 0 ? colors.danger : colors.textFaint,
                  }}>
                  {'  '}
                  {delta.text}
                </Text>
              </Text>
            </View>
          </View>
        </Card>

        {/* 빠른 시작 */}
        <Section
          title="빠른 시작"
          action={{ label: '루틴 전체', onPress: () => router.push('/routines') }}>
          {routines && routines.length > 0 ? (
            <View style={{ gap: Spacing.sm }}>
              {routines.slice(0, 3).map((r) => (
                <Card key={r.id} onPress={() => beginWorkout(r.id)}>
                  <View style={styles.routineRow}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text variant="headline" weight="semibold" numberOfLines={1}>
                        {r.name}
                      </Text>
                      <View style={styles.routineMeta}>
                        <Text variant="caption" color="textFaint">
                          {r.itemCount}개 종목
                        </Text>
                        {r.lastPerformedAt ? (
                          <Text variant="caption" color="textFaint">
                            · {formatRelativeKo(r.lastPerformedAt)}
                          </Text>
                        ) : null}
                      </View>
                      <View style={styles.tags}>
                        {r.groups.slice(0, 4).map((g) => (
                          <Badge key={g} label={MUSCLE_GROUP_LABEL[g]} tone="muted" small />
                        ))}
                      </View>
                    </View>
                    <View style={[styles.playBtn, { backgroundColor: colors.primary }]}>
                      <Ionicons name="play" size={18} color={colors.onPrimary} />
                    </View>
                  </View>
                </Card>
              ))}
            </View>
          ) : (
            <EmptyState
              icon="list-outline"
              title="루틴이 없어요"
              description="자주 하는 운동 구성을 루틴으로 만들어두면 한 번에 시작할 수 있어요."
              actionLabel="루틴 만들기"
              onAction={() => router.push('/routine/new')}
            />
          )}
        </Section>

        {/* 활동 잔디밭 */}
        <Section title="최근 활동">
          <Card>
            <ActivityHeatmap
              days={(heatDays ?? []).map((d) => ({ date: d.date, volume: d.volume }))}
              weeks={16}
              onSelectDay={() => router.push('/calendar')}
            />
          </Card>
        </Section>

        {/* 통계 요약 */}
        <Section title="누적 기록" action={{ label: '통계', onPress: () => router.push('/stats') }}>
          <StatGrid>
            <StatTile
              label="총 운동"
              value={String(summary?.totalSessions ?? 0)}
              unit="회"
              icon="calendar-outline"
            />
            <StatTile
              label="총 볼륨"
              value={formatVolume(summary?.totalVolume ?? 0, unit)}
              unit={unit}
              icon="barbell-outline"
            />
            <StatTile
              label="총 시간"
              value={formatDurationKo(summary?.totalDurationSec ?? 0)}
              icon="time-outline"
            />
            <StatTile
              label="최근 체중"
              value={summary?.latestBodyWeight != null ? String(summary.latestBodyWeight) : '-'}
              unit={summary?.latestBodyWeight != null ? 'kg' : undefined}
              icon="body-outline"
              onPress={() => router.push('/body')}
            />
          </StatGrid>
        </Section>

        {/* 새 기록 */}
        {prs && prs.length > 0 ? (
          <Section title="최근 개인 기록">
            <View style={{ gap: Spacing.sm }}>
              {prs.map((pr, i) => (
                <Card
                  key={`${pr.exerciseId}-${pr.kind}-${i}`}
                  tone="alt"
                  onPress={() => router.push(`/exercise/${pr.exerciseId}`)}>
                  <View style={styles.prRow}>
                    <Ionicons name="flame" size={16} color={colors.primary} />
                    <View style={{ flex: 1 }}>
                      <Text variant="footnote" weight="semibold" numberOfLines={1}>
                        {pr.exerciseName}
                      </Text>
                      <Text variant="caption" color="textFaint">
                        {PR_KIND_LABEL[pr.kind]} · {formatRelativeKo(pr.at)}
                      </Text>
                    </View>
                    <Text variant="headline" weight="bold" color="primary" tabular>
                      {pr.kind === 'reps'
                        ? `${pr.value}회`
                        : pr.kind === 'volume'
                          ? `${formatVolume(pr.value, unit)}${unit}`
                          : `${formatVolume(pr.value, unit)}${unit}`}
                    </Text>
                  </View>
                </Card>
              ))}
            </View>
          </Section>
        ) : null}

        {/* 최근 운동 */}
        <Section
          title="최근 운동"
          action={{ label: '전체 보기', onPress: () => router.push('/calendar') }}>
          {recent && recent.length > 0 ? (
            <View style={{ gap: Spacing.sm }}>
              {recent.map((s) => (
                <Card key={s.id} onPress={() => router.push(`/session/${s.id}`)} tone="alt">
                  <View style={styles.sessionRow}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="footnote" weight="semibold" numberOfLines={1}>
                        {s.name}
                      </Text>
                      <Text variant="caption" color="textFaint" tabular>
                        {formatRelativeKo(s.startedAt)} · {s.totalSets}세트 ·{' '}
                        {formatVolume(s.totalVolume, unit)}
                        {unit}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
                  </View>
                </Card>
              ))}
            </View>
          ) : (
            <EmptyState
              icon="barbell-outline"
              title="첫 운동을 시작해 보세요"
              description="세트를 기록하면 여기에 쌓입니다."
            />
          )}
        </Section>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  greeting: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  streak: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.pill,
  },
  body: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.huge, gap: Spacing.lg },
  resumeRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  resumeDot: { width: 10, height: 10, borderRadius: 5 },
  weekRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.lg },
  routineRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  routineMeta: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  playBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  prRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  sessionRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
});
