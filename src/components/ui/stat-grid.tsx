/**
 * StatTile 을 n열 격자로 배치한다.
 *
 * StatTile 은 `flex: 1` 이라 `flexWrap` 만 주면 개수가 늘어도 한 줄에 몰려 찌그러진다.
 * 그래서 자식을 columns 개씩 잘라 행으로 감싼다. 마지막 행이 덜 찼으면 빈 칸을 채워
 * 남은 타일이 가로로 늘어나지 않게 한다.
 */
import { Children, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/theme';

export type StatGridProps = {
  children: ReactNode;
  columns?: number;
};

export function StatGrid({ children, columns = 2 }: StatGridProps) {
  const items = Children.toArray(children);
  const rows: ReactNode[][] = [];

  for (let i = 0; i < items.length; i += columns) {
    rows.push(items.slice(i, i + columns));
  }

  return (
    <View style={styles.root}>
      {rows.map((row, r) => (
        <View key={r} style={styles.row}>
          {row}
          {Array.from({ length: columns - row.length }, (_, i) => (
            <View key={`pad-${i}`} style={styles.pad} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.sm },
  row: { flexDirection: 'row', gap: Spacing.sm },
  pad: { flex: 1 },
});
