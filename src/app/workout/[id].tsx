/**
 * 운동 진행 화면. 앱에서 가장 오래 켜져 있는 화면이다.
 *
 * 데이터는 전부 `useSessionStore` 를 통한다(낙관적 업데이트 + 세트 쓰기 디바운스).
 * 화면을 벗어날 때 `flushPendingWrites()` 로 대기 중인 쓰기를 반드시 확정한다.
 */
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import {
  Button,
  Card,
  Chip,
  ChipRow,
  Divider,
  EmptyState,
  IconButton,
  NumberField,
  Screen,
  Sheet,
  Text,
  TextField,
  useConfirm,
  useToast,
} from '@/components/ui';
import { ExerciseBlock } from '@/components/workout/exercise-block';
import { RestTimerBar } from '@/components/workout/rest-timer';
import { getPreviousPerformance } from '@/db/repo/sessions';
import { formatDuration, formatVolume } from '@/lib/format';
import { FEELING } from '@/lib/labels';
import { platesFor } from '@/lib/strength';
import { useSessionStore } from '@/store/session';
import { useSettings } from '@/store/settings';
import { Radius, Spacing, useColors } from '@/theme';
import type { SessionSet } from '@/types/models';

export default function WorkoutScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colors = useColors();
  const toast = useToast();
  const confirm = useConfirm();

  const unit = useSettings((s) => s.unit);
  const barWeight = useSettings((s) => s.plateBarWeight);

  const detail = useSessionStore((s) => s.detail);
  const elapsedSec = useSessionStore((s) => s.elapsedSec);
  const paused = useSessionStore((s) => s.paused);
  const load = useSessionStore((s) => s.load);
  const setPaused = useSessionStore((s) => s.setPaused);
  const removeExercise = useSessionStore((s) => s.removeExercise);
  const reorderExercises = useSessionStore((s) => s.reorderExercises);
  const flush = useSessionStore((s) => s.flushPendingWrites);
  const finish = useSessionStore((s) => s.finish);
  const discard = useSessionStore((s) => s.discard);

  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [plateFor, setPlateFor] = useState<number | null>(null);
  const [finishOpen, setFinishOpen] = useState(false);
  const [memo, setMemo] = useState('');
  const [feeling, setFeeling] = useState<number | null>(null);
  const [bodyWeight, setBodyWeight] = useState<number | null>(null);
  const [finishing, setFinishing] = useState(false);
  /**
   * 완료/폐기로 이 화면을 떠나는 중.
   *
   * 이 플래그가 없으면: finish() 가 스토어를 비우는 순간 아래 effect 의 `detail?.id !== id`
   * 가 참이 되어 **막 끝낸 세션을 다시 불러온다**. 그러면 홈에 "진행 중인 운동"이 남는다.
   */
  const [leaving, setLeaving] = useState(false);

  // 스토어에 다른 세션이 올라와 있으면(딥링크/재진입) 이 화면의 세션으로 맞춘다.
  useEffect(() => {
    if (leaving) return;
    if (id && detail?.id !== id) void load(id);
  }, [id, detail?.id, load, leaving]);

  useEffect(() => () => void flush(), [flush]);

  /** 완료 시트는 여는 순간에만 폼을 채운다(effect 로 하면 입력 중 값이 되돌아간다). */
  const openFinish = () => {
    if (detail) {
      setMemo(detail.memo ?? '');
      setFeeling(detail.feeling);
      setBodyWeight(detail.bodyWeight);
    }
    setFinishOpen(true);
  };

  /** 운동별 직전 기록. 세션이 바뀔 때만 한 번 읽는다(세트를 만질 때마다 다시 읽으면 느리다). */
  const [prevMap, setPrevMap] = useState<Record<string, SessionSet[]>>({});
  const exerciseIds = useMemo(
    () => (detail?.exercises ?? []).map((e) => e.exerciseId).join(','),
    [detail],
  );

  useEffect(() => {
    if (!detail) return;
    let cancelled = false;
    (async () => {
      const entries = await Promise.all(
        detail.exercises.map(async (ex) => {
          const prev = await getPreviousPerformance(ex.exerciseId, detail.id);
          return [ex.exerciseId, prev?.sets ?? []] as const;
        }),
      );
      if (!cancelled) setPrevMap(Object.fromEntries(entries));
    })();
    return () => {
      cancelled = true;
    };
  }, [detail?.id, exerciseIds]); // eslint-disable-line react-hooks/exhaustive-deps

  const totals = useMemo(() => {
    if (!detail) return { done: 0, total: 0 };
    let done = 0;
    let total = 0;
    for (const ex of detail.exercises) {
      total += ex.sets.length;
      done += ex.sets.filter((s) => s.done).length;
    }
    return { done, total };
  }, [detail]);

  if (!detail) {
    return (
      <Screen edges={['top']}>
        <EmptyState
          icon="barbell-outline"
          title="진행 중인 운동이 없어요"
          description="홈에서 루틴을 골라 시작해 보세요."
          actionLabel="홈으로"
          onAction={() => router.replace('/')}
        />
      </Screen>
    );
  }

  const menuItem = detail.exercises.find((e) => e.id === menuFor) ?? null;
  const order = detail.exercises.map((e) => e.id);

  const move = (exerciseRowId: string, delta: number) => {
    const from = order.indexOf(exerciseRowId);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= order.length) return;
    const next = [...order];
    [next[from], next[to]] = [next[to], next[from]];
    void reorderExercises(next);
  };

  const doFinish = async () => {
    if (finishing) return;
    if (totals.done === 0) {
      const ok = await confirm({
        title: '완료된 세트가 없어요',
        message: '이대로 끝내면 기록이 저장되지 않습니다. 운동을 삭제할까요?',
        confirmLabel: '삭제하고 나가기',
        destructive: true,
      });
      if (!ok) return;
      setLeaving(true);
      await discard();
      router.replace('/');
      return;
    }
    setFinishing(true);
    setLeaving(true);
    try {
      const sessionId = await finish({ memo: memo.trim() || null, feeling, bodyWeight });
      setFinishOpen(false);
      router.replace(`/workout/summary/${sessionId}`);
    } catch {
      // 저장이 실패했으면 화면에 머물러야 하므로 떠나는 중 표시를 되돌린다.
      setLeaving(false);
      toast('저장하지 못했어요. 다시 시도해 주세요', 'danger');
    } finally {
      setFinishing(false);
    }
  };

  const doDiscard = async () => {
    const ok = await confirm({
      title: '이 운동을 삭제할까요?',
      message: '입력한 세트가 모두 사라지고 기록에 남지 않습니다.',
      confirmLabel: '삭제',
      destructive: true,
    });
    if (!ok) return;
    setLeaving(true);
    await discard();
    router.replace('/');
  };

  const plate = plateFor != null ? platesFor(plateFor, barWeight) : null;

  return (
    <Screen
      edges={['top', 'bottom']}
      footer={
        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          <RestTimerBar />
          <Button
            label="운동 완료"
            icon="checkmark-circle"
            size="lg"
            onPress={openFinish}
            full
          />
        </View>
      }>
      {/* 상단바: 시간 · 진행도 */}
      <View style={styles.topBar}>
        <IconButton icon="chevron-down" onPress={() => router.back()} />
        <Pressable
          onPress={() => setPaused(!paused)}
          accessibilityRole="button"
          accessibilityLabel={paused ? '운동 다시 시작' : '운동 일시정지'}
          style={styles.clock}>
          <Text variant="title2" weight="bold" tabular color={paused ? 'textDim' : 'text'}>
            {formatDuration(elapsedSec)}
          </Text>
          <Ionicons
            name={paused ? 'play' : 'pause'}
            size={14}
            color={paused ? colors.warn : colors.textFaint}
          />
        </Pressable>
        <View style={{ flex: 1 }} />
        <IconButton icon="trash-outline" color={colors.danger} onPress={doDiscard} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag">
        <View style={styles.summaryRow}>
          <Text variant="title3" weight="bold" numberOfLines={1} style={{ flex: 1 }}>
            {detail.name}
          </Text>
          <Text variant="caption" color="textFaint" tabular>
            {totals.done}/{totals.total} 세트 · {formatVolume(detail.totalVolume, unit)}
            {unit}
          </Text>
        </View>

        {paused ? (
          <Card tone="alt">
            <Text variant="footnote" color="warn" center>
              일시정지 중 — 시간 표시를 눌러 다시 시작하세요
            </Text>
          </Card>
        ) : null}

        {detail.exercises.length === 0 ? (
          <EmptyState
            icon="add-circle-outline"
            title="운동을 추가해 주세요"
            description="오늘 할 종목을 담고 세트를 기록하세요."
            actionLabel="운동 추가"
            onAction={() => router.push('/exercise/picker?mode=session')}
          />
        ) : (
          detail.exercises.map((item) => (
            <ExerciseBlock
              key={item.id}
              item={item}
              unit={unit}
              previousSets={prevMap[item.exerciseId] ?? []}
              onOpenMenu={() => setMenuFor(item.id)}
              onOpenDetail={() => router.push(`/exercise/${item.exerciseId}`)}
            />
          ))
        )}

        <Button
          label="운동 추가"
          icon="add"
          variant="outline"
          onPress={() => router.push('/exercise/picker?mode=session')}
          full
        />
      </ScrollView>

      {/* 운동별 메뉴 */}
      <Sheet
        visible={menuItem !== null}
        onClose={() => setMenuFor(null)}
        title={menuItem?.exercise.name}>
        <View style={styles.sheetBody}>
          <Button
            label="위로 이동"
            icon="arrow-up"
            variant="secondary"
            onPress={() => {
              if (menuItem) move(menuItem.id, -1);
              setMenuFor(null);
            }}
            full
          />
          <Button
            label="아래로 이동"
            icon="arrow-down"
            variant="secondary"
            onPress={() => {
              if (menuItem) move(menuItem.id, 1);
              setMenuFor(null);
            }}
            full
          />
          {menuItem?.exercise.equipment === 'barbell' ? (
            <Button
              label="원판 계산기"
              icon="calculator-outline"
              variant="secondary"
              onPress={() => {
                const target =
                  menuItem.sets.find((s) => s.weight != null)?.weight ?? barWeight + 20;
                setMenuFor(null);
                setPlateFor(target);
              }}
              full
            />
          ) : null}
          <Button
            label="운동 상세 보기"
            icon="information-circle-outline"
            variant="secondary"
            onPress={() => {
              const exId = menuItem?.exerciseId;
              setMenuFor(null);
              if (exId) router.push(`/exercise/${exId}`);
            }}
            full
          />
          <Divider />
          <Button
            label="이 운동 빼기"
            icon="trash-outline"
            variant="danger"
            onPress={() => {
              if (menuItem) void removeExercise(menuItem.id);
              setMenuFor(null);
            }}
            full
          />
        </View>
      </Sheet>

      {/* 원판 계산기 */}
      <Sheet visible={plateFor !== null} onClose={() => setPlateFor(null)} title="원판 계산기">
        <View style={styles.sheetBody}>
          <NumberField
            value={plateFor}
            onChange={setPlateFor}
            suffix="kg"
            step={2.5}
            showStepper
            align="center"
          />
          <Text variant="caption" color="textFaint" center>
            바 {barWeight}kg 기준 · 한쪽에 끼울 원판
          </Text>
          {plate && plate.plates.length > 0 ? (
            <>
              <View style={styles.plates}>
                {plate.plates.map((p, i) => (
                  <View
                    key={`${p}-${i}`}
                    style={[styles.plateChip, { backgroundColor: colors.primaryWash, borderColor: colors.primary }]}>
                    <Text variant="footnote" weight="bold" tabular color="primary">
                      {p}
                    </Text>
                  </View>
                ))}
              </View>
              <Text variant="caption" color="textDim" center>
                한쪽 {plate.perSide}kg
                {plate.remainder > 0 ? ` · ${plate.remainder}kg 부족` : ''}
              </Text>
            </>
          ) : (
            <Text variant="footnote" color="textFaint" center>
              바만으로 충분해요
            </Text>
          )}
        </View>
      </Sheet>

      {/* 완료 시트 */}
      <Sheet visible={finishOpen} onClose={() => setFinishOpen(false)} title="운동 완료">
        <View style={styles.sheetBody}>
          <View style={styles.finishStats}>
            <FinishStat label="시간" value={formatDuration(elapsedSec)} />
            <FinishStat label="세트" value={`${totals.done}`} />
            <FinishStat
              label="볼륨"
              value={`${formatVolume(detail.totalVolume, unit)}${unit}`}
            />
          </View>

          <Text variant="caption" color="textFaint">
            오늘 컨디션
          </Text>
          <ChipRow>
            {FEELING.map((f) => (
              <Chip
                key={f.value}
                label={`${f.emoji} ${f.label}`}
                selected={feeling === f.value}
                onPress={() => setFeeling(feeling === f.value ? null : f.value)}
              />
            ))}
          </ChipRow>

          <NumberField
            value={bodyWeight}
            onChange={setBodyWeight}
            placeholder="오늘 체중 (선택)"
            suffix="kg"
            step={0.1}
          />

          <TextField
            value={memo}
            onChangeText={setMemo}
            placeholder="한 줄 메모 (선택)"
            multiline
            maxLength={500}
          />

          <Button
            label="저장하고 끝내기"
            size="lg"
            onPress={doFinish}
            loading={finishing}
            full
          />
        </View>
      </Sheet>
    </Screen>
  );
}

function FinishStat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.finishStat}>
      <Text variant="caption" color="textFaint">
        {label}
      </Text>
      <Text variant="title3" weight="bold" tabular>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.sm,
  },
  clock: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  scroll: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xxl,
    gap: Spacing.md,
  },
  summaryRow: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.sm },
  footer: { padding: Spacing.lg, gap: Spacing.md, borderTopWidth: 1 },
  sheetBody: { gap: Spacing.md, paddingBottom: Spacing.md },
  finishStats: { flexDirection: 'row', gap: Spacing.md },
  finishStat: { flex: 1, gap: 2 },
  plates: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, justifyContent: 'center' },
  plateChip: {
    minWidth: 44,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.sm,
    borderWidth: 1,
    alignItems: 'center',
  },
});
