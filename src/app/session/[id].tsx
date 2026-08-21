/** 지난 운동 상세. 세트 하나하나를 그대로 보여준다(수정은 불가, 삭제만 가능). */
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  Badge,
  Button,
  Card,
  Header,
  Screen,
  Section,
  Sheet,
  StatGrid,
  StatTile,
  Text,
  TextField,
  useConfirm,
  useToast,
} from '@/components/ui';
import { routineFromSession } from '@/db/repo/routines';
import { deleteSession, getSessionDetail } from '@/db/repo/sessions';
import { useAsync } from '@/hooks/use-async';
import { formatDateKo, formatTimeKo } from '@/lib/date';
import { formatDistance, formatDuration, formatVolume, formatWeight } from '@/lib/format';
import { BODY_PART_LABEL, FEELING, MUSCLE_GROUP_LABEL, SET_TYPE_BADGE, groupOf } from '@/lib/labels';
import { effectiveSets, estimate1RM, setVolume } from '@/lib/strength';
import { useSettings } from '@/store/settings';
import { Spacing, useColors } from '@/theme';
import type { Exercise, SessionSet } from '@/types/models';

export default function SessionDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colors = useColors();
  const toast = useToast();
  const confirm = useConfirm();
  const unit = useSettings((s) => s.unit);

  const { data: detail } = useAsync(() => getSessionDetail(id), [id]);
  const [routineOpen, setRoutineOpen] = useState(false);
  const [routineName, setRoutineName] = useState('');

  if (!detail) {
    return (
      <Screen edges={['top']}>
        <Header title="운동 기록" back />
      </Screen>
    );
  }

  const groups = [...new Set(detail.exercises.map((e) => groupOf(e.exercise.bodyPart)))];
  const feeling = FEELING.find((f) => f.value === detail.feeling);

  const remove = async () => {
    const ok = await confirm({
      title: '이 기록을 삭제할까요?',
      message: '통계와 개인 기록에서도 제외됩니다.',
      confirmLabel: '삭제',
      destructive: true,
    });
    if (!ok) return;
    await deleteSession(detail.id);
    toast('기록을 삭제했어요');
    router.back();
  };

  return (
    <Screen scroll edges={['top']}>
      <Header
        title={detail.name}
        subtitle={`${formatDateKo(detail.startedAt)} ${formatTimeKo(detail.startedAt)}`}
        back
        right={<Button label="삭제" variant="ghost" size="sm" onPress={remove} />}
      />

      <View style={styles.body}>
        <StatGrid>
          <StatTile label="운동 시간" value={formatDuration(detail.durationSec)} icon="time-outline" />
          <StatTile
            label="총 볼륨"
            value={formatVolume(detail.totalVolume, unit)}
            unit={unit}
            icon="barbell-outline"
          />
          <StatTile label="세트" value={String(detail.totalSets)} unit="세트" icon="layers-outline" />
          <StatTile label="횟수" value={String(detail.totalReps)} unit="회" icon="repeat-outline" />
        </StatGrid>

        <View style={styles.tags}>
          {groups.map((g) => (
            <Badge key={g} label={MUSCLE_GROUP_LABEL[g]} tone="primary" />
          ))}
          {feeling ? <Badge label={`${feeling.emoji} ${feeling.label}`} tone="muted" /> : null}
          {detail.bodyWeight != null ? (
            <Badge label={`체중 ${detail.bodyWeight}kg`} tone="muted" />
          ) : null}
        </View>

        {detail.memo ? (
          <Card tone="alt">
            <Text variant="footnote" color="textDim">
              {detail.memo}
            </Text>
          </Card>
        ) : null}

        <Section title="운동 내역">
          <View style={{ gap: Spacing.sm }}>
            {detail.exercises.map((ex) => {
              const volume = ex.sets.reduce(
                (acc, s) => acc + setVolume(s, ex.exercise, detail.bodyWeight),
                0,
              );
              const best = ex.sets.reduce<number | null>((acc, s) => {
                const est = estimate1RM(s.weight, s.reps);
                return est != null && (acc == null || est > acc) ? est : acc;
              }, null);

              return (
                <Card key={ex.id} padded={false}>
                  <View style={styles.exHead}>
                    <View style={{ flex: 1 }}>
                      <Text variant="headline" weight="semibold" numberOfLines={1}>
                        {ex.exercise.name}
                      </Text>
                      <Text variant="caption" color="textFaint">
                        {BODY_PART_LABEL[ex.exercise.bodyPart]} · {effectiveSets(ex.sets)}세트
                        {volume > 0 ? ` · ${formatVolume(volume, unit)}${unit}` : ''}
                        {best != null ? ` · 추정 1RM ${formatWeight(best, unit)}${unit}` : ''}
                      </Text>
                    </View>
                    <Button
                      label="상세"
                      variant="ghost"
                      size="sm"
                      onPress={() => router.push(`/exercise/${ex.exerciseId}`)}
                    />
                  </View>

                  {ex.memo ? (
                    <Text variant="caption" color="textDim" style={styles.exMemo}>
                      {ex.memo}
                    </Text>
                  ) : null}

                  <View style={[styles.setList, { borderTopColor: colors.border }]}>
                    {ex.sets.map((s) => (
                      <View key={s.id} style={styles.setRow}>
                        <Text
                          variant="caption"
                          color="textFaint"
                          tabular
                          style={{ width: 26 }}>
                          {SET_TYPE_BADGE[s.setType] || s.setNo}
                        </Text>
                        <Text variant="footnote" tabular style={{ flex: 1 }}>
                          {describeSet(s, ex.exercise, unit)}
                        </Text>
                        {s.rpe != null ? (
                          <Text variant="caption" color="textFaint" tabular>
                            RPE {s.rpe}
                          </Text>
                        ) : null}
                        <Ionicons
                          name={s.done ? 'checkmark-circle' : 'ellipse-outline'}
                          size={15}
                          color={s.done ? colors.success : colors.borderStrong}
                        />
                      </View>
                    ))}
                  </View>
                </Card>
              );
            })}
          </View>
        </Section>

        <Button
          label="이 구성을 루틴으로 저장"
          icon="bookmark-outline"
          variant="secondary"
          onPress={() => {
            setRoutineName(detail.name);
            setRoutineOpen(true);
          }}
          full
        />
      </View>

      <Sheet visible={routineOpen} onClose={() => setRoutineOpen(false)} title="루틴으로 저장">
        <View style={styles.sheetBody}>
          <TextField
            value={routineName}
            onChangeText={setRoutineName}
            placeholder="루틴 이름"
            maxLength={30}
            autoFocus
          />
          <Button
            label="저장"
            onPress={async () => {
              try {
                await routineFromSession(detail.id, routineName.trim() || detail.name);
                setRoutineOpen(false);
                toast('루틴으로 저장했어요', 'success');
              } catch {
                toast('저장하지 못했어요', 'danger');
              }
            }}
            full
          />
        </View>
      </Sheet>
    </Screen>
  );
}

/** 기록 방식별로 한 줄 요약을 만든다. */
function describeSet(s: SessionSet, exercise: Exercise, unit: string): string {
  switch (exercise.trackType) {
    case 'time':
      return formatDuration(s.durationSec);
    case 'cardio': {
      const parts = [formatDuration(s.durationSec)];
      if (s.distanceM != null) parts.push(formatDistance(s.distanceM));
      if (s.kcal != null) parts.push(`${Math.round(s.kcal)}kcal`);
      return parts.join(' · ');
    }
    case 'weightTime':
      return `${formatWeight(s.weight, unit as 'kg' | 'lb')}${unit} · ${formatDuration(s.durationSec)}`;
    case 'bodyweightReps':
      return s.weight != null && s.weight > 0
        ? `체중 +${formatWeight(s.weight, unit as 'kg' | 'lb')}${unit} × ${s.reps ?? 0}회`
        : `${s.reps ?? 0}회`;
    default:
      return `${formatWeight(s.weight, unit as 'kg' | 'lb')}${unit} × ${s.reps ?? 0}회`;
  }
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.huge, gap: Spacing.lg },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  exHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  exMemo: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.sm },
  setList: { borderTopWidth: 1, paddingVertical: Spacing.xs },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  sheetBody: { gap: Spacing.md, paddingBottom: Spacing.md },
});
