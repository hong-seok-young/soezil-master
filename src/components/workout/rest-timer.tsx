/**
 * 휴식 타이머 바. 진행 화면 하단(버튼 위)에 붙는다.
 *
 * 남은 시간은 스토어의 `rest.endsAt`(절대 시각)에서 계산한다. 여기서 자체 카운터를 돌리면
 * 화면이 잠깼다 깨어날 때 스토어와 값이 어긋난다.
 */
import { StyleSheet, View } from 'react-native';

import { Button, ProgressBar, Text } from '@/components/ui';
import { formatDuration } from '@/lib/format';
import { useSessionStore } from '@/store/session';
import { Radius, Spacing, useColors } from '@/theme';

export function RestTimerBar() {
  const colors = useColors();
  const rest = useSessionStore((s) => s.rest);
  // 남은 초는 스토어 티커가 미리 계산해 둔다(렌더 중 Date.now() 금지).
  const remainSec = useSessionStore((s) => s.restRemainSec);
  const addRest = useSessionStore((s) => s.addRest);
  const stopRest = useSessionStore((s) => s.stopRest);

  if (!rest) return null;

  const progress = rest.totalSec > 0 ? 1 - remainSec / rest.totalSec : 1;

  return (
    <View style={[styles.wrap, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
      <View style={styles.head}>
        <Text variant="caption" color="textDim">
          휴식
        </Text>
        <Text variant="title3" weight="bold" tabular color="primary">
          {formatDuration(remainSec)}
        </Text>
        <View style={styles.spacer} />
        <Button label="-15초" onPress={() => addRest(-15)} variant="ghost" size="sm" />
        <Button label="+15초" onPress={() => addRest(15)} variant="secondary" size="sm" />
        <Button label="건너뛰기" onPress={stopRest} variant="ghost" size="sm" />
      </View>
      <ProgressBar value={progress} max={1} height={4} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  spacer: { flex: 1 },
});
