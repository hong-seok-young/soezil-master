/**
 * 볼륨/1RM 계산. 앱 전체가 여기 있는 함수만 쓴다(화면마다 다르게 계산하면 숫자가 어긋난다).
 * 무게 단위는 내부적으로 항상 kg. 표시할 때만 lb 로 변환한다.
 */
import type { Exercise, SessionSet, SetType } from '@/types/models';

/** 웜업 세트는 볼륨에 넣지 않는다(플릭/Hevy 등 대부분의 앱과 동일). */
const VOLUME_SET_TYPES: ReadonlySet<SetType> = new Set<SetType>([
  'normal',
  'drop',
  'fail',
  'restPause',
]);

export function countsForVolume(set: SessionSet): boolean {
  return set.done && set.deletedAt === null && VOLUME_SET_TYPES.has(set.setType);
}

/**
 * 세트 하나의 볼륨(kg). 맨몸 운동은 체중 x bodyweightFactor 를 더한다.
 * @param bodyWeight 그 세션의 체중(kg). 없으면 맨몸 부하를 0 으로 본다.
 */
export function setVolume(set: SessionSet, exercise: Exercise, bodyWeight: number | null): number {
  if (!countsForVolume(set)) return 0;
  const reps = set.reps ?? 0;

  switch (exercise.trackType) {
    case 'weightReps':
      return (set.weight ?? 0) * reps;
    case 'bodyweightReps': {
      const factor = exercise.bodyweightFactor ?? 1;
      const base = (bodyWeight ?? 0) * factor;
      return (base + (set.weight ?? 0)) * reps;
    }
    case 'weightTime':
      // 시간 기반은 초를 횟수처럼 쓰면 값이 폭발한다. 10초를 1회로 환산.
      return (set.weight ?? 0) * ((set.durationSec ?? 0) / 10);
    case 'time':
    case 'cardio':
      return 0;
  }
}

/** 유효 세트 수(웜업 제외, 완료된 것만). */
export function effectiveSets(sets: SessionSet[]): number {
  return sets.filter(countsForVolume).length;
}

export function totalReps(sets: SessionSet[]): number {
  return sets.filter(countsForVolume).reduce((acc, s) => acc + (s.reps ?? 0), 0);
}

/**
 * 추정 1RM. 1~10회는 Epley, 11회 이상은 과대추정되므로 Brzycki 로 보정한다.
 * 1회는 그 무게가 곧 1RM.
 */
export function estimate1RM(weight: number | null, reps: number | null): number | null {
  if (!weight || !reps || weight <= 0 || reps <= 0) return null;
  if (reps === 1) return weight;
  if (reps > 20) return null; // 20회 초과는 1RM 추정 신뢰도가 없다.
  if (reps <= 10) return weight * (1 + reps / 30); // Epley
  return weight * (36 / (37 - reps)); // Brzycki
}

/** 1RM 대비 목표 횟수의 권장 무게. 웜업/목표 무게 제안에 쓴다. */
export function weightForReps(oneRM: number, reps: number): number {
  if (reps <= 1) return oneRM;
  return oneRM / (1 + reps / 30);
}

/**
 * 바벨 원판 조합. 한쪽에 끼울 원판 목록을 큰 것부터 반환한다.
 * @param target 총 무게(kg, 바 포함)
 * @param barWeight 바 무게(기본 20kg)
 */
export function platesFor(
  target: number,
  barWeight = 20,
  available: number[] = [25, 20, 15, 10, 5, 2.5, 1.25],
): { plates: number[]; perSide: number; remainder: number } {
  const perSide = (target - barWeight) / 2;
  if (perSide <= 0) return { plates: [], perSide: 0, remainder: 0 };

  const plates: number[] = [];
  let left = perSide;
  for (const p of [...available].sort((a, b) => b - a)) {
    while (left >= p - 1e-9) {
      plates.push(p);
      left -= p;
    }
  }
  return { plates, perSide, remainder: Math.round(left * 100) / 100 };
}

export const KG_PER_LB = 0.45359237;

export function kgToLb(kg: number): number {
  return kg / KG_PER_LB;
}

export function lbToKg(lb: number): number {
  return lb * KG_PER_LB;
}

/** 다음 세트 무게 제안: 마지막 완료 세트에서 목표 횟수를 넘겼으면 증량. */
export function suggestNextWeight(
  lastWeight: number | null,
  lastReps: number | null,
  targetReps: number | null,
  step = 2.5,
): number | null {
  if (lastWeight == null) return null;
  if (targetReps == null || lastReps == null) return lastWeight;
  if (lastReps >= targetReps) return lastWeight + step;
  if (lastReps < Math.max(1, targetReps - 3)) return Math.max(0, lastWeight - step);
  return lastWeight;
}
