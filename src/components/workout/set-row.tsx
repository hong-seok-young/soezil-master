/**
 * 세트 한 줄. 운동 중에 장갑 낀 손으로 누르는 화면이라 히트 영역을 크게 잡는다.
 *
 * 열 구성은 기록 방식(trackType)에 따라 바뀐다.
 *   weightReps      : 세트 | 이전기록 | 무게 | 횟수 | 완료
 *   bodyweightReps  : 세트 | 이전기록 | +무게 | 횟수 | 완료
 *   time            : 세트 | 이전기록 | 시간(초) | 완료
 *   weightTime      : 세트 | 이전기록 | 무게 | 시간(초) | 완료
 *   cardio          : 세트 | 시간(분) | 거리(km) | 완료
 */
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { NumberField, Text } from '@/components/ui';
import { formatDuration, formatWeight } from '@/lib/format';
import { SET_TYPE_BADGE } from '@/lib/labels';
import { kgToLb, lbToKg } from '@/lib/strength';
import { Radius, Spacing, useColors } from '@/theme';
import type { Exercise, SessionSet, Unit } from '@/types/models';

export type SetRowProps = {
  set: SessionSet;
  exercise: Exercise;
  unit: Unit;
  /** 같은 운동의 직전 세션 같은 번호 세트. 없으면 null. */
  previous: SessionSet | null;
  onPatch: (patch: Partial<SessionSet>) => void;
  onToggleDone: (done: boolean) => void;
  onLongPress: () => void;
};

/** 화면에는 사용자 단위로 보여주고, 저장은 kg 로 되돌린다. */
function toDisplayWeight(kg: number | null, unit: Unit): number | null {
  if (kg == null) return null;
  return unit === 'lb' ? Math.round(kgToLb(kg) * 10) / 10 : kg;
}

function fromDisplayWeight(value: number | null, unit: Unit): number | null {
  if (value == null) return null;
  return unit === 'lb' ? lbToKg(value) : value;
}

export function SetRow({
  set,
  exercise,
  unit,
  previous,
  onPatch,
  onToggleDone,
  onLongPress,
}: SetRowProps) {
  const colors = useColors();
  const track = exercise.trackType;
  const badge = SET_TYPE_BADGE[set.setType];

  const prevText = (() => {
    if (!previous) return '-';
    if (track === 'time') return formatDuration(previous.durationSec);
    if (track === 'cardio') return formatDuration(previous.durationSec);
    if (previous.weight == null && previous.reps == null) return '-';
    return `${formatWeight(previous.weight, unit)}×${previous.reps ?? 0}`;
  })();

  /** 이전 기록을 누르면 그 값을 그대로 채워 넣는다(같은 무게로 갈 때 입력이 사라진다). */
  const applyPrevious = () => {
    if (!previous) return;
    onPatch({
      weight: previous.weight,
      reps: previous.reps,
      durationSec: previous.durationSec,
      distanceM: previous.distanceM,
    });
  };

  const setTypeColor =
    set.setType === 'warmup'
      ? colors.warn
      : set.setType === 'drop'
        ? colors.info
        : set.setType === 'fail'
          ? colors.danger
          : colors.textFaint;

  return (
    <View
      style={[
        styles.row,
        set.done && { backgroundColor: colors.successWash, borderColor: colors.success },
        !set.done && { borderColor: 'transparent' },
      ]}>
      {/* 세트 번호 / 타입 배지 — 길게 누르면 세트 타입 변경 시트 */}
      <Pressable
        onPress={onLongPress}
        onLongPress={onLongPress}
        hitSlop={6}
        style={styles.noCol}
        accessibilityRole="button"
        accessibilityLabel={`${set.setNo}번 세트 옵션`}>
        <Text variant="footnote" weight="bold" tabular style={{ color: setTypeColor }}>
          {badge || set.setNo}
        </Text>
      </Pressable>

      {/* 이전 기록 */}
      <Pressable
        onPress={applyPrevious}
        style={styles.prevCol}
        disabled={!previous}
        accessibilityRole="button"
        accessibilityLabel={previous ? `이전 기록 ${prevText} 불러오기` : '이전 기록 없음'}>
        <Text variant="caption" color="textFaint" tabular numberOfLines={1}>
          {prevText}
        </Text>
      </Pressable>

      {/* 입력 열 */}
      {track === 'weightReps' || track === 'bodyweightReps' || track === 'weightTime' ? (
        <View style={styles.inputCol}>
          <NumberField
            value={toDisplayWeight(set.weight, unit)}
            onChange={(v) => onPatch({ weight: fromDisplayWeight(v, unit) })}
            placeholder={track === 'bodyweightReps' ? '+0' : '0'}
            align="center"
            step={2.5}
            maxLength={6}
          />
        </View>
      ) : null}

      {track === 'weightReps' || track === 'bodyweightReps' ? (
        <View style={styles.inputCol}>
          <NumberField
            value={set.reps}
            onChange={(v) => onPatch({ reps: v == null ? null : Math.round(v) })}
            placeholder="0"
            align="center"
            step={1}
            maxLength={4}
          />
        </View>
      ) : null}

      {track === 'time' || track === 'weightTime' ? (
        <View style={styles.inputCol}>
          <NumberField
            value={set.durationSec}
            onChange={(v) => onPatch({ durationSec: v == null ? null : Math.round(v) })}
            placeholder="초"
            align="center"
            step={10}
            maxLength={5}
          />
        </View>
      ) : null}

      {track === 'cardio' ? (
        <>
          <View style={styles.inputCol}>
            <NumberField
              value={set.durationSec == null ? null : Math.round(set.durationSec / 60)}
              onChange={(v) => onPatch({ durationSec: v == null ? null : Math.round(v * 60) })}
              placeholder="분"
              align="center"
              step={5}
              maxLength={4}
            />
          </View>
          <View style={styles.inputCol}>
            <NumberField
              value={set.distanceM == null ? null : Math.round(set.distanceM / 100) / 10}
              onChange={(v) => onPatch({ distanceM: v == null ? null : v * 1000 })}
              placeholder="km"
              align="center"
              step={0.5}
              maxLength={5}
            />
          </View>
        </>
      ) : null}

      {/* 완료 체크 */}
      <Pressable
        onPress={() => onToggleDone(!set.done)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: set.done }}
        accessibilityLabel={`${set.setNo}번 세트 완료`}
        style={({ pressed }) => [styles.checkCol, pressed && { opacity: 0.6 }]}>
        <View
          style={[
            styles.check,
            {
              backgroundColor: set.done ? colors.success : 'transparent',
              borderColor: set.done ? colors.success : colors.borderStrong,
            },
          ]}>
          <Ionicons
            name="checkmark"
            size={18}
            color={set.done ? colors.onPrimary : colors.borderStrong}
          />
        </View>
      </Pressable>
    </View>
  );
}

/** 세트 표 머리글. SetRow 의 열 폭과 반드시 같이 움직여야 한다. */
export function SetHeaderRow({ exercise, unit }: { exercise: Exercise; unit: Unit }) {
  const track = exercise.trackType;

  const cols: string[] = [];
  if (track === 'weightReps') cols.push(unit, '횟수');
  else if (track === 'bodyweightReps') cols.push(`+${unit}`, '횟수');
  else if (track === 'time') cols.push('시간(초)');
  else if (track === 'weightTime') cols.push(unit, '시간(초)');
  else cols.push('시간(분)', '거리(km)');

  return (
    <View style={styles.row}>
      <View style={styles.noCol}>
        <Text variant="micro" color="textFaint">
          세트
        </Text>
      </View>
      <View style={styles.prevCol}>
        <Text variant="micro" color="textFaint">
          이전
        </Text>
      </View>
      {cols.map((c) => (
        <View key={c} style={styles.inputCol}>
          <Text variant="micro" color="textFaint" center>
            {c}
          </Text>
        </View>
      ))}
      <View style={styles.checkCol} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    minHeight: 48,
    paddingHorizontal: Spacing.xs,
    borderRadius: Radius.sm,
    borderWidth: 1,
  },
  noCol: { width: 30, alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  prevCol: { width: 62, alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  inputCol: { flex: 1, minWidth: 0 },
  checkCol: { width: 44, alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  check: {
    width: 30,
    height: 30,
    borderRadius: Radius.sm,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
