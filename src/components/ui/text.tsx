/**
 * 앱의 모든 텍스트는 이 컴포넌트를 거친다. 크기/행간은 variant 표에서만 나오고
 * 색은 팔레트 키로만 받는다(하드코딩 색을 원천 차단하기 위함).
 *
 * 한글은 같은 픽셀 크기에서 영문보다 글자 높이가 커서 행간이 좁으면 답답해 보인다.
 * 그래서 lineHeight 를 fontSize 의 1.15배(초대형) ~ 1.4배(본문)로 잡았다.
 */
import type { ReactElement } from 'react';
import { Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';

import { FontSize, FontWeight, TabularNums, useColors } from '@/theme';

export type TextVariant =
  | 'hero'
  | 'display'
  | 'title1'
  | 'title2'
  | 'title3'
  | 'headline'
  | 'body'
  | 'footnote'
  | 'caption'
  | 'micro';

export type TextWeight = 'regular' | 'medium' | 'semibold' | 'bold' | 'heavy';

export type TextColorName =
  | 'text'
  | 'textDim'
  | 'textFaint'
  | 'primary'
  | 'success'
  | 'danger'
  | 'warn'
  | 'onPrimary';

type Metric = {
  fontSize: number;
  lineHeight: number;
  weight: TextWeight;
  letterSpacing: number;
};

const METRICS: Record<TextVariant, Metric> = {
  hero: { fontSize: FontSize.hero, lineHeight: 50, weight: 'heavy', letterSpacing: -1.2 },
  display: { fontSize: FontSize.display, lineHeight: 40, weight: 'bold', letterSpacing: -0.8 },
  title1: { fontSize: FontSize.title1, lineHeight: 36, weight: 'bold', letterSpacing: -0.6 },
  title2: { fontSize: FontSize.title2, lineHeight: 32, weight: 'bold', letterSpacing: -0.4 },
  title3: { fontSize: FontSize.title3, lineHeight: 27, weight: 'semibold', letterSpacing: -0.2 },
  headline: { fontSize: FontSize.headline, lineHeight: 23, weight: 'semibold', letterSpacing: -0.1 },
  body: { fontSize: FontSize.body, lineHeight: 21, weight: 'regular', letterSpacing: 0 },
  footnote: { fontSize: FontSize.footnote, lineHeight: 18, weight: 'regular', letterSpacing: 0 },
  caption: { fontSize: FontSize.caption, lineHeight: 16, weight: 'medium', letterSpacing: 0 },
  micro: { fontSize: FontSize.micro, lineHeight: 15, weight: 'medium', letterSpacing: 0.2 },
};

export type TextProps = RNTextProps & {
  variant?: TextVariant;
  weight?: TextWeight;
  color?: TextColorName;
  /** 숫자 정렬(tabular-nums). 무게/횟수엔 항상 켠다. */
  tabular?: boolean;
  center?: boolean;
};

export function Text({
  variant = 'body',
  weight,
  color = 'text',
  tabular = false,
  center = false,
  style,
  ...rest
}: TextProps): ReactElement {
  const colors = useColors();
  const metric = METRICS[variant];

  const base: TextStyle = {
    fontSize: metric.fontSize,
    lineHeight: metric.lineHeight,
    letterSpacing: metric.letterSpacing,
    fontWeight: FontWeight[weight ?? metric.weight],
    color: colors[color],
    // 안드로이드 기본 폰트 여백을 없애야 행간 계산이 iOS 와 맞는다.
    includeFontPadding: false,
  };

  return <RNText {...rest} style={[base, tabular && TabularNums, center && CENTER, style]} />;
}

const CENTER: TextStyle = { textAlign: 'center' };
