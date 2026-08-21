/**
 * 운동 완료 요약. 방금 끝낸 세션의 성과와 이번에 깬 기록을 보여준다.
 *
 * 뒤로 가면 진행 화면으로 돌아가면 안 되므로(이미 끝난 세션) 홈으로 replace 한다.
 */
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import {
  Badge,
  Button,
  Card,
  Screen,
  Section,
  StatGrid,
  StatTile,
  Text,
  TextField,
  useToast,
} from '@/components/ui';
import { routineFromSession } from '@/db/repo/routines';
import { getSessionDetail } from '@/db/repo/sessions';
import { useAsync } from '@/hooks/use-async';
import { formatDateKo, formatTimeKo } from '@/lib/date';
import { formatDuration, formatVolume, formatWeightWithUnit } from '@/lib/format';
import { FEELING, MUSCLE_GROUP_LABEL, groupOf } from '@/lib/labels';
import { effectiveSets, setVolume } from '@/lib/strength';
import { useSessionStore } from '@/store/session';
import { useSettings } from '@/store/settings';
import { Spacing, useColors } from '@/theme';
import { useState } from 'react';

const PR_LABEL = { weight: '최고 중량', '1rm': '추정 1RM', volume: '최고 볼륨' } as const;

export default function WorkoutSummaryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colors = useColors();
  const toast = useToast();
  const unit = useSettings((s) => s.unit);
  // 진행 화면에서 판정해 둔 신기록. 세션이 끝나도 스토어에 남아 있어 여기서 보여줄 수 있다.
  const newPRs = useSessionStore((s) => s.newPRs);

  const { data: detail } = useAsync(() => getSessionDetail(id), [id]);
  const [routineName, setRoutineName] = useState('');
  const [savingRoutine, setSavingRoutine] = useState(false);
  const [saved, setSaved] = useState(false);

  const goHome = () => router.replace('/');

  if (!detail) {
    return (
      <Screen edges={['top']}>
        <View style={styles.center}>
          <Text color="textDim">기록을 불러오는 중…</Text>
        </View>
      </Screen>
    );
  }

  const groups = [
    ...new Set(detail.exercises.map((e) => groupOf(e.exercise.bodyPart))),
  ];
  const feeling = FEELING.find((f) => f.value === detail.feeling);

  const saveAsRoutine = async () => {
    const name = routineName.trim() || detail.name;
    setSavingRoutine(true);
    try {
      await routineFromSession(detail.id, name);
      setSaved(true);
      toast('루틴으로 저장했어요', 'success');
    } catch {
      toast('저장하지 못했어요', 'danger');
    } finally {
      setSavingRoutine(false);
    }
  };

  return (
    <Screen
      scroll
      edges={['top', 'bottom']}
      footer={
        <View style={styles.footer}>
          <Button label="확인" size="lg" onPress={goHome} full />
        </View>
      }>
      <View style={styles.hero}>
        <View style={[styles.heroIcon, { backgroundColor: colors.primaryWash }]}>
          <Ionicons name="trophy" size={34} color={colors.primary} />
        </View>
        <Text variant="title1" weight="bold" center>
          운동 완료!
        </Text>
        <Text variant="footnote" color="textDim" center>
          {formatDateKo(detail.startedAt)} {formatTimeKo(detail.startedAt)}
          {feeling ? ` · ${feeling.emoji} ${feeling.label}` : ''}
        </Text>
      </View>

      <View style={styles.body}>
        <StatGrid>
          <StatTile label="운동 시간" value={formatDuration(detail.durationSec)} icon="time-outline" />
          <StatTile
            label="총 볼륨"
            value={formatVolume(detail.totalVolume, unit)}
            unit={unit}
            icon="barbell-outline"
          />
          <StatTile label="완료 세트" value={String(detail.totalSets)} unit="세트" icon="layers-outline" />
          <StatTile label="총 횟수" value={String(detail.totalReps)} unit="회" icon="repeat-outline" />
        </StatGrid>

        {groups.length > 0 ? (
          <View style={styles.tags}>
            {groups.map((g) => (
              <Badge key={g} label={MUSCLE_GROUP_LABEL[g]} tone="primary" />
            ))}
          </View>
        ) : null}

        {newPRs.length > 0 ? (
          <Section title="🎉 새 기록">
            <View style={{ gap: Spacing.sm }}>
              {newPRs.map((pr, i) => (
                <Card key={`${pr.exerciseId}-${pr.kind}-${i}`} tone="alt">
                  <View style={styles.prRow}>
                    <Ionicons name="flame" size={18} color={colors.primary} />
                    <View style={{ flex: 1 }}>
                      <Text variant="footnote" weight="semibold">
                        {pr.exerciseName}
                      </Text>
                      <Text variant="caption" color="textFaint">
                        {PR_LABEL[pr.kind]}
                      </Text>
                    </View>
                    <Text variant="headline" weight="bold" color="primary" tabular>
                      {pr.kind === 'volume'
                        ? `${formatVolume(pr.value, unit)}${unit}`
                        : formatWeightWithUnit(pr.value, unit)}
                    </Text>
                  </View>
                </Card>
              ))}
            </View>
          </Section>
        ) : null}

        <Section title="운동 내역">
          <View style={{ gap: Spacing.sm }}>
            {detail.exercises.map((ex) => {
              const volume = ex.sets.reduce(
                (acc, s) => acc + setVolume(s, ex.exercise, detail.bodyWeight),
                0,
              );
              return (
                <Card
                  key={ex.id}
                  onPress={() => router.push(`/exercise/${ex.exerciseId}`)}
                  tone="alt">
                  <View style={styles.exRow}>
                    <View style={{ flex: 1 }}>
                      <Text variant="footnote" weight="semibold" numberOfLines={1}>
                        {ex.exercise.name}
                      </Text>
                      <Text variant="caption" color="textFaint">
                        {effectiveSets(ex.sets)}세트
                        {volume > 0 ? ` · ${formatVolume(volume, unit)}${unit}` : ''}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
                  </View>
                </Card>
              );
            })}
          </View>
        </Section>

        {detail.memo ? (
          <Section title="메모">
            <Card tone="alt">
              <Text variant="footnote" color="textDim">
                {detail.memo}
              </Text>
            </Card>
          </Section>
        ) : null}

        {detail.routineId == null && !saved ? (
          <Section title="루틴으로 저장">
            <Text variant="caption" color="textFaint">
              오늘 구성을 루틴으로 만들어 두면 다음에 한 번에 시작할 수 있어요.
            </Text>
            <TextField
              value={routineName}
              onChangeText={setRoutineName}
              placeholder={detail.name}
              maxLength={30}
            />
            <Button
              label="루틴으로 저장"
              icon="bookmark-outline"
              variant="secondary"
              onPress={saveAsRoutine}
              loading={savingRoutine}
              full
            />
          </Section>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  hero: { alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.xl },
  heroIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.sm,
  },
  body: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.xxl, gap: Spacing.lg },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  prRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  exRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  footer: { padding: Spacing.lg },
});
