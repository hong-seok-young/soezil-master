/** 운동 상세 — 개인 기록, 추정 1RM 추이, 세션별 이력. */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { LineChart } from '@/components/charts';
import {
  Badge,
  Card,
  EmptyState,
  Header,
  IconButton,
  Screen,
  Section,
  StatGrid,
  StatTile,
  Text,
} from '@/components/ui';
import {
  getExercise,
  getExercisePR,
  listExercise1RMTrend,
  listExerciseHistory,
  toggleFavorite,
} from '@/db/repo/exercises';
import { useAsync } from '@/hooks/use-async';
import { formatDateKo, formatRelativeKo } from '@/lib/date';
import { formatDuration, formatVolume, formatWeight, formatWeightWithUnit } from '@/lib/format';
import { BODY_PART_LABEL, EQUIPMENT_LABEL, SET_TYPE_BADGE, TRACK_TYPE_LABEL } from '@/lib/labels';
import { useSettings } from '@/store/settings';
import { Radius, Spacing, useColors } from '@/theme';

export default function ExerciseDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colors = useColors();
  const unit = useSettings((s) => s.unit);

  const { data: exercise, reload: reloadExercise } = useAsync(() => getExercise(id), [id]);
  const { data: pr } = useAsync(() => getExercisePR(id), [id]);
  const { data: trend } = useAsync(() => listExercise1RMTrend(id), [id]);
  const { data: history } = useAsync(() => listExerciseHistory(id, 30), [id]);

  if (!exercise) {
    return (
      <Screen edges={['top']}>
        <Header title="운동" back />
      </Screen>
    );
  }

  const isTimeBased = exercise.trackType === 'time' || exercise.trackType === 'cardio';

  return (
    <Screen scroll edges={['top']}>
      <Header
        title={exercise.name}
        subtitle={exercise.nameEn ?? undefined}
        back
        right={
          <IconButton
            icon={exercise.isFavorite ? 'star' : 'star-outline'}
            color={exercise.isFavorite ? colors.warn : undefined}
            onPress={async () => {
              await toggleFavorite(exercise.id);
              await reloadExercise();
            }}
          />
        }
      />

      <View style={styles.body}>
        <View style={styles.tags}>
          <Badge label={BODY_PART_LABEL[exercise.bodyPart]} tone="primary" />
          <Badge label={EQUIPMENT_LABEL[exercise.equipment]} tone="muted" />
          <Badge label={TRACK_TYPE_LABEL[exercise.trackType]} tone="muted" />
          {exercise.isCustom ? <Badge label="내 운동" tone="info" /> : null}
        </View>

        {exercise.secondary.length > 0 ? (
          <Text variant="caption" color="textFaint">
            협응근 · {exercise.secondary.map((p) => BODY_PART_LABEL[p]).join(', ')}
          </Text>
        ) : null}

        {exercise.instructions ? (
          <Card tone="alt">
            <Text variant="footnote" color="textDim" style={{ lineHeight: 22 }}>
              {exercise.instructions}
            </Text>
          </Card>
        ) : null}

        <Section title="개인 기록">
          <StatGrid>
            <StatTile
              label="최고 중량"
              value={pr?.maxWeight != null ? formatWeight(pr.maxWeight, unit) : '-'}
              unit={pr?.maxWeight != null ? unit : undefined}
              icon="barbell-outline"
            />
            <StatTile
              label="추정 1RM"
              value={pr?.best1RM != null ? formatWeight(pr.best1RM, unit) : '-'}
              unit={pr?.best1RM != null ? unit : undefined}
              icon="trending-up-outline"
            />
            <StatTile
              label="최다 횟수"
              value={pr?.maxReps != null ? String(pr.maxReps) : '-'}
              unit={pr?.maxReps != null ? '회' : undefined}
              icon="repeat-outline"
            />
            <StatTile
              label="수행 횟수"
              value={String(pr?.totalSessions ?? 0)}
              unit="회"
              icon="calendar-outline"
            />
          </StatGrid>
          {pr?.maxWeightAt ? (
            <Text variant="caption" color="textFaint">
              최고 중량 달성 · {formatDateKo(pr.maxWeightAt)}
              {pr.maxWeightReps != null ? ` (${pr.maxWeightReps}회)` : ''}
            </Text>
          ) : null}
        </Section>

        {!isTimeBased && trend && trend.length > 0 ? (
          <Section title="추정 1RM 추이">
            <Card>
              <LineChart
                data={trend}
                area
                height={180}
                valueFormatter={(v) => formatWeightWithUnit(v, unit)}
              />
            </Card>
          </Section>
        ) : null}

        <Section title="기록">
          {history && history.length > 0 ? (
            <View style={{ gap: Spacing.sm }}>
              {history.map((entry) => (
                <Card
                  key={entry.sessionId}
                  onPress={() => router.push(`/session/${entry.sessionId}`)}>
                  <View style={styles.histHead}>
                    <View style={{ flex: 1 }}>
                      <Text variant="footnote" weight="semibold">
                        {entry.sessionName}
                      </Text>
                      <Text variant="caption" color="textFaint">
                        {formatRelativeKo(entry.startedAt)} · {formatDateKo(entry.startedAt)}
                      </Text>
                    </View>
                    {entry.best1RM != null ? (
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text variant="caption" color="textFaint">
                          추정 1RM
                        </Text>
                        <Text variant="footnote" weight="bold" color="primary" tabular>
                          {formatWeightWithUnit(entry.best1RM, unit)}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  <View style={[styles.setGrid, { borderTopColor: colors.border }]}>
                    {entry.sets.map((s) => (
                      <View
                        key={s.setNo}
                        style={[styles.setChip, { backgroundColor: colors.surfaceAlt }]}>
                        <Text variant="micro" color="textFaint" tabular>
                          {SET_TYPE_BADGE[s.setType] || s.setNo}
                        </Text>
                        <Text variant="caption" weight="semibold" tabular>
                          {s.durationSec != null && s.weight == null
                            ? formatDuration(s.durationSec)
                            : `${formatWeight(s.weight, unit)}${unit} × ${s.reps ?? 0}`}
                        </Text>
                      </View>
                    ))}
                  </View>

                  {entry.volume > 0 ? (
                    <Text variant="caption" color="textFaint">
                      볼륨 {formatVolume(entry.volume, unit)}
                      {unit}
                    </Text>
                  ) : null}
                </Card>
              ))}
            </View>
          ) : (
            <EmptyState
              icon="barbell-outline"
              title="아직 기록이 없어요"
              description="이 운동을 한 번 해보면 여기에 기록이 쌓입니다."
            />
          )}
        </Section>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.huge, gap: Spacing.lg },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  histHead: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.md },
  setGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
  },
  setChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.sm,
  },
});
