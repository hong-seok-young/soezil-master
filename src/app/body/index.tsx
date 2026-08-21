/** 신체 기록 — 체중/체지방/골격근량 추이와 날짜별 입력. */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { LineChart } from '@/components/charts';
import {
  Button,
  Card,
  CardRow,
  EmptyState,
  Header,
  NumberField,
  Screen,
  Section,
  Sheet,
  StatGrid,
  StatTile,
  Text,
  TextField,
  useConfirm,
  useToast,
} from '@/components/ui';
import { deleteBodyLog, getBodyLog, listBodyLogs, upsertBodyLog, getWeightTrend } from '@/db/repo/body';
import { useAsync } from '@/hooks/use-async';
import { formatDateKo, todayKey } from '@/lib/date';
import { formatDelta } from '@/lib/format';
import { Spacing } from '@/theme';

export default function BodyLogScreen() {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();

  const { data: logs, reload } = useAsync(() => listBodyLogs(90), []);
  const { data: trend, reload: reloadTrend } = useAsync(() => getWeightTrend(180), []);

  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(todayKey());
  const [weight, setWeight] = useState<number | null>(null);
  const [bodyFat, setBodyFat] = useState<number | null>(null);
  const [muscle, setMuscle] = useState<number | null>(null);
  const [memo, setMemo] = useState('');
  const [saving, setSaving] = useState(false);
  /** 이미 있는 기록을 열었을 때만 채워진다(삭제 버튼 표시 조건). */
  const [editingId, setEditingId] = useState<string | null>(null);

  const openFor = async (targetDate: string) => {
    setDate(targetDate);
    const existing = await getBodyLog(targetDate);
    setEditingId(existing?.id ?? null);
    setWeight(existing?.weight ?? null);
    setBodyFat(existing?.bodyFat ?? null);
    setMuscle(existing?.muscleMass ?? null);
    setMemo(existing?.memo ?? '');
    setOpen(true);
  };

  const save = async () => {
    if (saving) return;
    if (weight == null && bodyFat == null && muscle == null && memo.trim() === '') {
      toast('입력할 값이 없어요', 'danger');
      return;
    }
    setSaving(true);
    try {
      await upsertBodyLog({ date, weight, bodyFat, muscleMass: muscle, memo: memo.trim() || null });
      setOpen(false);
      await reload();
      await reloadTrend();
      toast('기록했어요', 'success');
    } catch {
      toast('저장하지 못했어요', 'danger');
    } finally {
      setSaving(false);
    }
  };

  const latest = logs?.find((l) => l.weight != null) ?? null;
  const previous = logs?.filter((l) => l.weight != null)[1] ?? null;
  const delta =
    latest?.weight != null && previous?.weight != null
      ? formatDelta(latest.weight, previous.weight)
      : undefined;

  return (
    <Screen
      scroll
      edges={['top', 'bottom']}
      footer={
        <View style={styles.footer}>
          <Button
            label="오늘 기록하기"
            icon="add"
            size="lg"
            onPress={() => void openFor(todayKey())}
            full
          />
        </View>
      }>
      <Header title="신체 기록" back />

      <View style={styles.body}>
        <StatGrid columns={3}>
          <StatTile
            label="체중"
            value={latest?.weight != null ? String(latest.weight) : '-'}
            unit={latest?.weight != null ? 'kg' : undefined}
            delta={delta}
          />
          <StatTile
            label="체지방"
            value={latest?.bodyFat != null ? String(latest.bodyFat) : '-'}
            unit={latest?.bodyFat != null ? '%' : undefined}
          />
          <StatTile
            label="골격근"
            value={latest?.muscleMass != null ? String(latest.muscleMass) : '-'}
            unit={latest?.muscleMass != null ? 'kg' : undefined}
          />
        </StatGrid>

        {trend && trend.length > 0 ? (
          <Section title="체중 추이">
            <Card>
              <LineChart data={trend} area height={200} valueFormatter={(v) => `${v.toFixed(1)}kg`} />
            </Card>
          </Section>
        ) : null}

        <Section title="기록 목록">
          {logs && logs.length > 0 ? (
            <Card padded={false}>
              {logs.map((log) => (
                <CardRow
                  key={log.id}
                  icon="body-outline"
                  title={formatDateKo(new Date(`${log.date}T00:00:00`))}
                  subtitle={
                    [
                      log.weight != null ? `${log.weight}kg` : null,
                      log.bodyFat != null ? `체지방 ${log.bodyFat}%` : null,
                      log.muscleMass != null ? `골격근 ${log.muscleMass}kg` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || (log.memo ?? '')
                  }
                  onPress={() => void openFor(log.date)}
                />
              ))}
            </Card>
          ) : (
            <EmptyState
              icon="body-outline"
              title="기록이 없어요"
              description="체중을 꾸준히 남기면 맨몸 운동 볼륨 계산도 정확해집니다."
              actionLabel="오늘 기록하기"
              onAction={() => void openFor(todayKey())}
            />
          )}
        </Section>

        <Text variant="caption" color="textFaint" center onPress={() => router.push('/stats')}>
          운동 통계 보기 →
        </Text>
      </View>

      <Sheet
        visible={open}
        onClose={() => setOpen(false)}
        title={formatDateKo(new Date(`${date}T00:00:00`))}>
        <View style={styles.sheetBody}>
          <View style={styles.fieldRow}>
            <View style={styles.field}>
              <Text variant="caption" color="textFaint">
                체중 (kg)
              </Text>
              <NumberField value={weight} onChange={setWeight} step={0.1} align="center" />
            </View>
            <View style={styles.field}>
              <Text variant="caption" color="textFaint">
                체지방 (%)
              </Text>
              <NumberField value={bodyFat} onChange={setBodyFat} step={0.1} align="center" />
            </View>
            <View style={styles.field}>
              <Text variant="caption" color="textFaint">
                골격근 (kg)
              </Text>
              <NumberField value={muscle} onChange={setMuscle} step={0.1} align="center" />
            </View>
          </View>

          <TextField value={memo} onChangeText={setMemo} placeholder="메모 (선택)" maxLength={200} />

          <Button label="저장" onPress={save} loading={saving} size="lg" full />

          {editingId ? (
            <Button
              label="이 날 기록 삭제"
              icon="trash-outline"
              variant="danger"
              onPress={async () => {
                const ok = await confirm({
                  title: '이 기록을 삭제할까요?',
                  confirmLabel: '삭제',
                  destructive: true,
                });
                if (!ok) return;
                await deleteBodyLog(editingId);
                setOpen(false);
                await reload();
                await reloadTrend();
              }}
              full
            />
          ) : null}
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.xxl, gap: Spacing.lg },
  footer: { padding: Spacing.lg },
  sheetBody: { gap: Spacing.md, paddingBottom: Spacing.md },
  fieldRow: { flexDirection: 'row', gap: Spacing.sm },
  field: { flex: 1, gap: Spacing.xs },
});
