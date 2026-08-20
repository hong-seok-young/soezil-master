/** 목록 사이 구분선. inset 은 왼쪽 들여쓰기(아이콘 열 폭만큼 밀 때 쓴다). */
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { useColors } from '@/theme';

export type DividerProps = { inset?: number };

export function Divider({ inset = 0 }: DividerProps = {}): ReactElement {
  const colors = useColors();
  return (
    <View
      // 1px 은 기기 밀도와 무관하게 얇게 보이도록 hairline 을 쓰지 않고 고정 1을 쓴다.
      style={{ height: 1, marginLeft: inset, backgroundColor: colors.border }}
    />
  );
}
