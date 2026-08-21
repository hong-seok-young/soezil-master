/**
 * 진행 화면의 운동 하나 = 헤더 + 세트 표 + '세트 추가'.
 *
 * 이전 기록은 세트 번호로 짝을 맞춘다(1세트↔1세트). 직전 세션이 3세트고 지금 5세트를 하면
 * 4·5세트는 비교 대상이 없으므로 마지막 세트를 재사용해 대략의 기준을 준다.
 */
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { SetHeaderRow, SetRow } from '@/components/workout/set-row';
import { Badge, Button, Card, Divider, Sheet, Text, TextField } from '@/components/ui';
import { formatDuration } from '@/lib/format';
import { BODY_PART_LABEL, SET_TYPE_LABEL } from '@/lib/labels';
import { useSessionStore } from '@/store/session';
import { Spacing, useColors } from '@/theme';
import type { SessionExerciseDetail, SessionSet, SetType, Unit } from '@/types/models';

export type ExerciseBlockProps = {
  item: SessionExerciseDetail;
  unit: Unit;
  /** 직전 수행 기록의 세트들(완료된 것만, set_no 순). */
  previousSets: SessionSet[];
  onOpenMenu: () => void;
  onOpenDetail: () => void;
};

const SET_TYPES: SetType[] = ['normal', 'warmup', 'drop', 'fail', 'restPause'];

export function ExerciseBlock({
  item,
  unit,
  previousSets,
  onOpenMenu,
  onOpenDetail,
}: ExerciseBlockProps) {
  const colors = useColors();
  const patchSet = useSessionStore((s) => s.patchSet);
  const completeSet = useSessionStore((s) => s.completeSet);
  const addSet = useSessionStore((s) => s.addSet);
  const removeSet = useSessionStore((s) => s.removeSet);
  const updateExerciseMemo = useSessionStore((s) => s.updateExerciseMemo);
  const startRest = useSessionStore((s) => s.startRest);

  const [setSheet, setSetSheet] = useState<SessionSet | null>(null);
  const [memoOpen, setMemoOpen] = useState(item.memo != null && item.memo.length > 0);
  const [memo, setMemo] = useState(item.memo ?? '');

  const doneCount = item.sets.filter((s) => s.done).length;

  const previousFor = (setNo: number): SessionSet | null => {
    if (previousSets.length === 0) return null;
    return previousSets[setNo - 1] ?? previousSets[previousSets.length - 1] ?? null;
  };

  return (
    <Card padded={false}>
      {/* 제목 영역과 ⋯ 버튼은 형제여야 한다. Pressable 을 중첩하면 터치 대상이 겹친다. */}
      <View style={styles.head}>
        <Pressable
          onPress={onOpenDetail}
          accessibilityRole="button"
          accessibilityLabel={`${item.exercise.name} 상세`}
          style={({ pressed }) => [{ flex: 1 }, pressed && { opacity: 0.6 }]}>
          <Text variant="headline" weight="bold" numberOfLines={2}>
            {item.exercise.name}
          </Text>
          <View style={styles.headMeta}>
            <Text variant="caption" color="textFaint">
              {BODY_PART_LABEL[item.exercise.bodyPart]}
            </Text>
            {item.restSec > 0 ? (
              <Text variant="caption" color="textFaint">
                · 휴식 {formatDuration(item.restSec)}
              </Text>
            ) : null}
            {doneCount > 0 ? (
              <Badge label={`${doneCount}/${item.sets.length}`} tone="success" small />
            ) : null}
          </View>
        </Pressable>
        <Pressable
          onPress={onOpenMenu}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={`${item.exercise.name} 옵션`}
          style={styles.menuBtn}>
          <Ionicons name="ellipsis-horizontal" size={20} color={colors.textDim} />
        </Pressable>
      </View>

      {memoOpen ? (
        <View style={styles.memo}>
          <TextField
            value={memo}
            onChangeText={setMemo}
            onBlur={() => void updateExerciseMemo(item.id, memo)}
            placeholder="이 운동 메모 (자세, 컨디션 등)"
            multiline
            maxLength={300}
          />
        </View>
      ) : null}

      <Divider />

      <View style={styles.table}>
        <SetHeaderRow exercise={item.exercise} unit={unit} />
        {item.sets.map((s) => (
          <SetRow
            key={s.id}
            set={s}
            exercise={item.exercise}
            unit={unit}
            previous={previousFor(s.setNo)}
            onPatch={(patch) => void patchSet(s.id, patch)}
            onToggleDone={(done) => void completeSet(s.id, done)}
            onLongPress={() => setSetSheet(s)}
          />
        ))}
      </View>

      <View style={styles.actions}>
        <Button
          label="세트 추가"
          icon="add"
          variant="secondary"
          size="sm"
          onPress={() => void addSet(item.id)}
          style={{ flex: 1 }}
        />
        {item.restSec > 0 ? (
          <Button
            label="휴식 시작"
            icon="timer-outline"
            variant="ghost"
            size="sm"
            onPress={() => startRest(item.restSec, item.id)}
          />
        ) : null}
        {!memoOpen ? (
          <Button
            label="메모"
            icon="create-outline"
            variant="ghost"
            size="sm"
            onPress={() => setMemoOpen(true)}
          />
        ) : null}
      </View>

      {/* 세트 옵션 시트 */}
      <Sheet
        visible={setSheet !== null}
        onClose={() => setSetSheet(null)}
        title={setSheet ? `${setSheet.setNo}번 세트` : undefined}>
        <View style={styles.sheetBody}>
          <Text variant="caption" color="textFaint">
            세트 종류
          </Text>
          <View style={styles.sheetTypes}>
            {SET_TYPES.map((t) => (
              <Button
                key={t}
                label={SET_TYPE_LABEL[t]}
                variant={setSheet?.setType === t ? 'primary' : 'outline'}
                size="sm"
                onPress={() => {
                  if (setSheet) void patchSet(setSheet.id, { setType: t });
                  setSetSheet(null);
                }}
              />
            ))}
          </View>
          <Text variant="caption" color="textFaint">
            웜업 세트는 볼륨 집계에서 빠집니다.
          </Text>
          <Divider />
          <Button
            label="이 세트 삭제"
            icon="trash-outline"
            variant="danger"
            onPress={() => {
              if (setSheet) void removeSet(setSheet.id);
              setSetSheet(null);
            }}
            full
          />
        </View>
      </Sheet>
    </Card>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  headMeta: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, marginTop: 2 },
  menuBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  memo: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.md },
  table: { paddingHorizontal: Spacing.sm, paddingVertical: Spacing.sm, gap: 2 },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.lg,
  },
  sheetBody: { gap: Spacing.md, paddingBottom: Spacing.md },
  sheetTypes: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
});
