/**
 * 날짜 유틸. 주의 시작은 월요일(한국 기준).
 * 'YYYY-MM-DD' 문자열(dateKey)은 항상 기기 로컬 타임존 기준이다.
 */
import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  eachDayOfInterval,
  endOfDay,
  endOfMonth,
  endOfWeek,
  format,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';

const WEEK_OPTS = { weekStartsOn: 1 as const };

export const WEEKDAY_KO = ['월', '화', '수', '목', '금', '토', '일'] as const;
/** Date#getDay() 인덱스(일=0) 기준 라벨. */
export const WEEKDAY_KO_SUN_FIRST = ['일', '월', '화', '수', '목', '금', '토'] as const;

export function dateKey(d: Date | number): string {
  return format(d, 'yyyy-MM-dd');
}

export function fromDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function todayKey(): string {
  return dateKey(new Date());
}

export function startOfDayMs(d: Date | number = new Date()): number {
  return startOfDay(d).getTime();
}

export function endOfDayMs(d: Date | number = new Date()): number {
  return endOfDay(d).getTime();
}

export function weekRange(d: Date | number = new Date()): { start: number; end: number } {
  return {
    start: startOfWeek(d, WEEK_OPTS).getTime(),
    end: endOfWeek(d, WEEK_OPTS).getTime(),
  };
}

export function monthRange(d: Date | number = new Date()): { start: number; end: number } {
  return { start: startOfMonth(d).getTime(), end: endOfMonth(d).getTime() };
}

/** 그 주의 월요일 0시. 주 시작 규칙을 호출자가 다시 정하지 않게 감싼다. */
export function weekStartMon(d: Date | number = new Date()): Date {
  return startOfWeek(d, WEEK_OPTS);
}

/** 그 주의 일요일 23:59:59.999. */
export function weekEndMon(d: Date | number = new Date()): Date {
  return endOfWeek(d, WEEK_OPTS);
}

export function shiftWeek(d: Date | number, delta: number): Date {
  return addDays(startOfWeek(d, WEEK_OPTS), delta * 7);
}

export function shiftMonth(d: Date | number, delta: number): Date {
  return addMonths(startOfMonth(d), delta);
}

/** 달력 그리드용: 해당 월을 감싸는 월요일~일요일 6주치 날짜. */
export function monthGrid(d: Date | number): Date[] {
  const first = startOfWeek(startOfMonth(d), WEEK_OPTS);
  const last = endOfWeek(endOfMonth(d), WEEK_OPTS);
  return eachDayOfInterval({ start: first, end: last });
}

export function daysBetween(a: Date | number, b: Date | number): number {
  return Math.abs(differenceInCalendarDays(a, b));
}

/** '8월 20일 (목)' */
export function formatDateKo(d: Date | number): string {
  return `${format(d, 'M월 d일')} (${WEEKDAY_KO_SUN_FIRST[new Date(d).getDay()]})`;
}

/** '2026년 8월' */
export function formatMonthKo(d: Date | number): string {
  return format(d, 'yyyy년 M월');
}

/** '오늘' / '어제' / '3일 전' / '8월 1일' */
export function formatRelativeKo(ts: number): string {
  const diff = differenceInCalendarDays(new Date(), ts);
  if (diff === 0) return '오늘';
  if (diff === 1) return '어제';
  if (diff === 2) return '그저께';
  if (diff > 0 && diff < 7) return `${diff}일 전`;
  if (diff < 0) return format(ts, 'M월 d일');
  return format(ts, new Date(ts).getFullYear() === new Date().getFullYear() ? 'M월 d일' : 'yyyy.M.d');
}

/** '오후 7:30' */
export function formatTimeKo(ts: number): string {
  const d = new Date(ts);
  const h = d.getHours();
  const ampm = h < 12 ? '오전' : '오후';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${ampm} ${h12}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export { addDays, addMonths, format, startOfMonth, endOfMonth };
