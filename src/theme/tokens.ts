/**
 * 쇠질 마스터 — 디자인 토큰
 *
 * 다크 우선(dark-first) 팔레트. 헬스장 조명 아래에서 한 손으로 쓰기 좋게
 * 명도 대비를 크게 잡고, 액센트는 볼트 오렌지 하나로 통일한다.
 */
import '@/global.css';

import { Platform } from 'react-native';

/** 부위별 볼륨 히트맵/차트에 쓰는 시리즈 색. 순서 고정(인덱스로 참조). */
export const ChartSeries = [
  '#FF5C00',
  '#2DD4BF',
  '#A78BFA',
  '#38BDF8',
  '#F472B6',
  '#FACC15',
  '#4ADE80',
  '#FB7185',
] as const;

const dark = {
  /** 화면 최하단 배경 */
  bg: '#0B0D10',
  /** 카드/시트 배경 */
  surface: '#14171C',
  /** 카드 안의 한 단계 더 들어간 영역(입력칸 등) */
  surfaceAlt: '#1B1F26',
  /** 눌림/선택 상태 */
  surfaceActive: '#252A33',
  border: '#262B33',
  borderStrong: '#39404B',

  text: '#F2F4F7',
  textDim: '#9AA3AF',
  textFaint: '#646C78',
  /** 액센트 위에 올라가는 글자 */
  onPrimary: '#0B0D10',

  primary: '#FF5C00',
  primaryDim: '#8A3200',
  primaryWash: 'rgba(255,92,0,0.14)',

  success: '#34D399',
  successWash: 'rgba(52,211,153,0.14)',
  warn: '#FBBF24',
  warnWash: 'rgba(251,191,36,0.14)',
  danger: '#F87171',
  dangerWash: 'rgba(248,113,113,0.14)',
  info: '#38BDF8',
  infoWash: 'rgba(56,189,248,0.14)',

  /** 히트맵 최저 강도(운동 안 한 칸) */
  heatEmpty: '#191D23',
  /** 반투명 오버레이(모달 뒤) */
  scrim: 'rgba(0,0,0,0.62)',
  /** 스켈레톤 */
  skeleton: '#1E232B',
} as const;

const light = {
  bg: '#F6F7F9',
  surface: '#FFFFFF',
  surfaceAlt: '#F1F3F6',
  surfaceActive: '#E4E7EC',
  border: '#E1E4EA',
  borderStrong: '#C7CCD4',

  text: '#12151A',
  textDim: '#5A626E',
  textFaint: '#8A929E',
  onPrimary: '#FFFFFF',

  primary: '#E85200',
  primaryDim: '#FFD5BF',
  primaryWash: 'rgba(232,82,0,0.10)',

  success: '#0F9D6E',
  successWash: 'rgba(15,157,110,0.10)',
  warn: '#B77800',
  warnWash: 'rgba(183,120,0,0.10)',
  danger: '#DC2626',
  dangerWash: 'rgba(220,38,38,0.10)',
  info: '#0284C7',
  infoWash: 'rgba(2,132,199,0.10)',

  heatEmpty: '#EAEDF1',
  scrim: 'rgba(17,20,24,0.42)',
  skeleton: '#E7EAEF',
} as const;

export type ColorName = keyof typeof dark;
/** 라이트/다크가 같은 키를 갖도록 강제하면서, 값은 임의의 색 문자열을 허용한다. */
export type Colors = { readonly [K in ColorName]: string };

export const Palette: { readonly dark: Colors; readonly light: Colors } = { dark, light };

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
} as const;

export const Radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  xxl: 28,
  pill: 999,
} as const;

export const FontSize = {
  micro: 11,
  caption: 12,
  footnote: 13,
  body: 15,
  headline: 17,
  title3: 20,
  title2: 24,
  title1: 28,
  display: 34,
  hero: 44,
} as const;

export const FontWeight = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  heavy: '800',
} as const;

export const Fonts = Platform.select({
  ios: { sans: 'system-ui', rounded: 'ui-rounded', mono: 'ui-monospace' },
  web: { sans: 'var(--font-display)', rounded: 'var(--font-rounded)', mono: 'var(--font-mono)' },
  default: { sans: 'normal', rounded: 'normal', mono: 'monospace' },
})!;

/** 숫자를 표에서 세로로 정렬시킨다. 무게/횟수 표기에 항상 붙일 것. */
export const TabularNums = { fontVariant: ['tabular-nums' as const] };

/** 커스텀 탭바 높이(세이프에어리어 제외). */
export const TabBarHeight = 58;
/** 웹/태블릿에서 본문이 무한정 늘어나지 않게. */
export const MaxContentWidth = 720;
