/** 데이터 백업 · 복원 · 초기화. 계정 없이 쓰는 안전망. */
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Header, Screen, Section, Text, useConfirm, useToast } from '@/components/ui';
import { wipeUserData } from '@/db/client';
import { seedStarterRoutines } from '@/db/seed';
import { getLifetimeTotals } from '@/db/repo/stats';
import { useAsync } from '@/hooks/use-async';
import { formatDurationKo, formatVolume } from '@/lib/format';
import { exportBackup, importBackup } from '@/sync/backup';
import { useSessionStore } from '@/store/session';
import { Radius, Spacing, useColors } from '@/theme';

export default function DataScreen() {
  const router = useRouter();
  const colors = useColors();
  const toast = useToast();
  const confirm = useConfirm();

  const { data: totals, reload } = useAsync(() => getLifetimeTotals(), []);
  const [busy, setBusy] = useState<'export' | 'import' | 'wipe' | null>(null);

  const doExport = async () => {
    setBusy('export');
    try {
      await exportBackup();
      toast('백업 파일을 만들었어요', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '내보내지 못했어요', 'danger');
    } finally {
      setBusy(null);
    }
  };

  const doImport = async () => {
    const ok = await confirm({
      title: '백업 파일을 불러올까요?',
      message: '같은 기록은 최신 것으로 합쳐지고, 없는 기록은 새로 추가됩니다.',
      confirmLabel: '불러오기',
    });
    if (!ok) return;
    setBusy('import');
    try {
      const { imported } = await importBackup();
      await reload();
      toast(imported > 0 ? `${imported}건을 불러왔어요` : '불러올 새 기록이 없었어요', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '불러오지 못했어요', 'danger');
    } finally {
      setBusy(null);
    }
  };

  const doWipe = async () => {
    const ok = await confirm({
      title: '모든 기록을 삭제할까요?',
      message:
        '운동 기록·루틴·신체 기록·프로필이 이 기기에서 모두 지워집니다. 되돌릴 수 없으니 먼저 백업을 내보내세요.',
      confirmLabel: '전부 삭제',
      destructive: true,
    });
    if (!ok) return;
    setBusy('wipe');
    try {
      await useSessionStore.getState().discard().catch(() => {});
      await wipeUserData();
      await seedStarterRoutines();
      await reload();
      toast('초기화했어요');
      router.replace('/');
    } catch {
      toast('초기화하지 못했어요', 'danger');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen scroll edges={['top', 'bottom']}>
      <Header title="백업 · 복원" back />

      <View style={styles.body}>
        <Card>
          <View style={styles.summary}>
            <View style={[styles.icon, { backgroundColor: colors.primaryWash }]}>
              <Ionicons name="server-outline" size={24} color={colors.primary} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="footnote" weight="semibold">
                이 기기에 저장된 기록
              </Text>
              <Text variant="caption" color="textFaint" tabular>
                운동 {totals?.sessions ?? 0}회 · 세트 {totals?.sets ?? 0} · 볼륨{' '}
                {formatVolume(totals?.volume ?? 0)}kg · {formatDurationKo(totals?.durationSec ?? 0)}
              </Text>
            </View>
          </View>
        </Card>

        <Section title="백업">
          <Card>
            <View style={{ gap: Spacing.md }}>
              <Text variant="footnote" color="textDim" style={{ lineHeight: 21 }}>
                전체 기록을 JSON 파일 하나로 내보냅니다. 카카오톡·메일·드라이브 등으로 보내 두면
                기기를 바꿔도 그대로 복원할 수 있어요. 계정은 필요 없습니다.
              </Text>
              <Button
                label="백업 파일 내보내기"
                icon="share-outline"
                onPress={doExport}
                loading={busy === 'export'}
                full
              />
              <Button
                label="백업 파일 불러오기"
                icon="download-outline"
                variant="secondary"
                onPress={doImport}
                loading={busy === 'import'}
                full
              />
            </View>
          </Card>
        </Section>

        <Section title="클라우드">
          <Card>
            <View style={{ gap: Spacing.md }}>
              <Text variant="footnote" color="textDim" style={{ lineHeight: 21 }}>
                로그인하면 변경이 생길 때마다 자동으로 클라우드에 올라가고, 다른 기기에서 같은
                계정으로 로그인하면 바로 이어서 볼 수 있습니다.
              </Text>
              <Button
                label="계정 · 동기화 설정"
                icon="cloud-outline"
                variant="secondary"
                onPress={() => router.push('/settings/account')}
                full
              />
            </View>
          </Card>
        </Section>

        <Section title="위험 구역">
          <Card>
            <View style={{ gap: Spacing.md }}>
              <Text variant="footnote" color="textDim" style={{ lineHeight: 21 }}>
                이 기기의 모든 기록을 지웁니다. 기본 제공 운동 목록은 남고, 예시 루틴이 다시
                만들어집니다. 되돌릴 수 없습니다.
              </Text>
              <Button
                label="모든 기록 삭제"
                icon="trash-outline"
                variant="danger"
                onPress={doWipe}
                loading={busy === 'wipe'}
                full
              />
            </View>
          </Card>
        </Section>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.huge, gap: Spacing.lg },
  summary: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  icon: {
    width: 48,
    height: 48,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
