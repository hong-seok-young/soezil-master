/** 마이 탭 — 프로필 요약, 계정/동기화 상태, 설정 진입점. */
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Badge, Card, CardRow, Header, Screen, Section, StatGrid, StatTile, Text } from '@/components/ui';
import { getProfile } from '@/db/repo/profile';
import { getLatestBodyWeight } from '@/db/repo/body';
import { getLifetimeTotals } from '@/db/repo/stats';
import { useAsync } from '@/hooks/use-async';
import { formatRelativeKo } from '@/lib/date';
import { formatDurationKo, formatVolume } from '@/lib/format';
import { useAuth } from '@/store/auth';
import { useSettings } from '@/store/settings';
import { Radius, Spacing, useColors } from '@/theme';

const SYNC_LABEL = {
  idle: '동기화됨',
  syncing: '동기화 중…',
  error: '동기화 실패',
  offline: '오프라인',
  disabled: '클라우드 미설정',
} as const;

export default function ProfileScreen() {
  const router = useRouter();
  const colors = useColors();
  const unit = useSettings((s) => s.unit);

  const { data: profile } = useAsync(() => getProfile(), []);
  const { data: totals } = useAsync(() => getLifetimeTotals(), []);
  const { data: weight } = useAsync(() => getLatestBodyWeight(), []);

  const email = useAuth((s) => s.email);
  const cloudEnabled = useAuth((s) => s.cloudEnabled);
  const syncStatus = useAuth((s) => s.syncStatus);
  const lastSyncedAt = useAuth((s) => s.lastSyncedAt);

  const syncTone =
    syncStatus === 'error' ? 'danger' : syncStatus === 'syncing' ? 'info' : syncStatus === 'disabled' ? 'muted' : 'success';

  return (
    <Screen scroll tabBarPadding>
      <Header title="마이" large />

      <View style={styles.body}>
        {/* 프로필 카드 */}
        <Card onPress={() => router.push('/settings')}>
          <View style={styles.profileRow}>
            <View style={[styles.avatar, { backgroundColor: colors.primaryWash }]}>
              <Text variant="title2">{profile?.avatarEmoji ?? '💪'}</Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="title3" weight="bold">
                {profile?.nickname || '이름 없음'}
              </Text>
              <Text variant="caption" color="textFaint">
                {email ?? '로그인하지 않음'}
                {profile?.goal ? ` · ${profile.goal}` : ''}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
          </View>
        </Card>

        <StatGrid columns={3}>
          <StatTile label="총 운동" value={String(totals?.sessions ?? 0)} unit="회" />
          <StatTile
            label="총 볼륨"
            value={formatVolume(totals?.volume ?? 0, unit)}
            unit={unit}
          />
          <StatTile label="총 시간" value={formatDurationKo(totals?.durationSec ?? 0)} />
        </StatGrid>

        <Section title="기록">
          <Card padded={false}>
            <CardRow
              icon="body-outline"
              title="신체 기록"
              subtitle={weight != null ? `최근 ${weight}kg` : '체중·체지방을 기록해 보세요'}
              onPress={() => router.push('/body')}
            />
            <CardRow
              icon="barbell-outline"
              title="운동 목록"
              subtitle="기본 276개 + 내가 만든 운동"
              onPress={() => router.push('/exercise/picker')}
            />
            <CardRow
              icon="calendar-outline"
              title="전체 기록"
              onPress={() => router.push('/calendar')}
            />
          </Card>
        </Section>

        <Section title="계정 · 백업">
          <Card padded={false}>
            <CardRow
              icon="cloud-outline"
              title="계정 · 동기화"
              subtitle={
                cloudEnabled
                  ? email
                    ? `${SYNC_LABEL[syncStatus]}${lastSyncedAt ? ` · ${formatRelativeKo(lastSyncedAt)}` : ''}`
                    : '로그인하면 어느 기기에서든 볼 수 있어요'
                  : '설정하면 클라우드 백업을 쓸 수 있어요'
              }
              onPress={() => router.push('/settings/account')}
              right={<Badge label={SYNC_LABEL[syncStatus]} tone={syncTone} small />}
            />
            <CardRow
              icon="save-outline"
              title="데이터 백업 · 복원"
              subtitle="계정 없이 파일로 내보내기"
              onPress={() => router.push('/settings/data')}
            />
          </Card>
        </Section>

        <Section title="설정">
          <Card padded={false}>
            <CardRow
              icon="settings-outline"
              title="앱 설정"
              subtitle="단위 · 휴식 타이머 · 테마"
              onPress={() => router.push('/settings')}
            />
          </Card>
        </Section>

        <Text variant="micro" color="textFaint" center style={styles.version}>
          쇠질 마스터 v1.0.0
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.huge, gap: Spacing.lg },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  version: { paddingTop: Spacing.lg },
});
