/** 숫자/시간/단위 표시 포맷. 표시 전용이며 계산에는 쓰지 않는다. */
import { kgToLb } from './strength';
import type { Unit } from '@/types/models';

/** 소수점이 필요할 때만 붙인다. 62 → '62', 62.5 → '62.5' */
export function trimNum(n: number, maxDigits = 1): string {
  const rounded = Number(n.toFixed(maxDigits));
  return String(rounded);
}

/** 내부 kg 값을 사용자 단위로 바꿔 표시. */
export function formatWeight(kg: number | null | undefined, unit: Unit = 'kg'): string {
  if (kg == null) return '-';
  const v = unit === 'lb' ? kgToLb(kg) : kg;
  return trimNum(v, 1);
}

export function formatWeightWithUnit(kg: number | null | undefined, unit: Unit = 'kg'): string {
  if (kg == null) return '-';
  return `${formatWeight(kg, unit)}${unit}`;
}

/** 큰 볼륨 값을 읽기 쉽게. 12345 → '12,345', 1234567 → '123.5만' */
export function formatVolume(kg: number, unit: Unit = 'kg'): string {
  const v = unit === 'lb' ? kgToLb(kg) : kg;
  if (v >= 10_000_000) return `${trimNum(v / 100_000_000, 2)}억`;
  if (v >= 10_000) return `${trimNum(v / 10_000, 1)}만`;
  return Math.round(v).toLocaleString('ko-KR');
}

/** 초 → '1:23:45' / '23:45' */
export function formatDuration(totalSec: number | null | undefined): string {
  if (totalSec == null || totalSec < 0) return '-';
  const s = Math.floor(totalSec % 60);
  const m = Math.floor((totalSec / 60) % 60);
  const h = Math.floor(totalSec / 3600);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** 초 → '1시간 23분' (요약 카드용) */
export function formatDurationKo(totalSec: number | null | undefined): string {
  if (totalSec == null || totalSec <= 0) return '0분';
  const h = Math.floor(totalSec / 3600);
  const m = Math.round((totalSec % 3600) / 60);
  if (h > 0) return m > 0 ? `${h}시간 ${m}분` : `${h}시간`;
  return `${m}분`;
}

/** 미터 → '5.2km' / '800m' */
export function formatDistance(m: number | null | undefined): string {
  if (m == null) return '-';
  return m >= 1000 ? `${trimNum(m / 1000, 2)}km` : `${Math.round(m)}m`;
}

/** 증감 표시. +12.3% / -4.0% / 0% */
export function formatDelta(current: number, previous: number): { text: string; sign: -1 | 0 | 1 } {
  if (previous <= 0) return { text: current > 0 ? '신규' : '0%', sign: current > 0 ? 1 : 0 };
  const pct = ((current - previous) / previous) * 100;
  const sign = pct > 0.05 ? 1 : pct < -0.05 ? -1 : 0;
  const prefix = sign > 0 ? '+' : '';
  return { text: `${prefix}${trimNum(pct, 1)}%`, sign };
}

/** '8-12' 같은 목표 횟수 문자열에서 상단값을 뽑는다. 증량 판단에 쓴다. */
export function parseTargetReps(target: string | null | undefined): number | null {
  if (!target) return null;
  const nums = target.match(/\d+/g);
  if (!nums || nums.length === 0) return null;
  return Number(nums[nums.length - 1]);
}
