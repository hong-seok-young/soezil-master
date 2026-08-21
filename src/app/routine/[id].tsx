/**
 * 루틴 편집. 종목 순서·목표 세트/횟수/무게·휴식 시간을 여기서 정한다.
 *
 * `id` 가 'new' 면 새 루틴을 만드는 화면으로 동작한다(별도 파일을 두면 폼이 두 벌 생긴다).
 */
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  Badge,
  Button,
  Card,
  Divider,
  EmptyState,
  Header,
  NumberField,
  Screen,
  Section,
  Sheet,
  Text,
  TextField,
  useConfirm,
  useToast,
} from '@/components/ui';
import {
  createRoutine,
  deleteRoutine,
  getRoutineDetail,
  listFolders,
  removeRoutineItem,
  reorderRoutineItems,
  updateRoutine,
  updateRoutineItem,
} from '@/db/repo/routines';
import { useAsync } from '@/hooks/use-async';
import { formatDuration } from '@/lib/format';
import { BODY_PART_LABEL } from '@/lib/labels';
import { useSessionStore } from '@/store/session';
import { useSettings } from '@/store/settings';
import { Spacing, useColors } from '@/theme';

const REST_PRESETS = [0, 30, 60, 90, 120, 150, 180, 240];

export default function RoutineEditScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colors = useColors();
  const toast = useToast();
  const confirm = useConfirm();
  const unit = useSettings((s) => s.unit);
  const start = useSessionStore((s) => s.start);

  const isNew = id === 'new';
  const [routineId, setRoutineId] = useState<string | null>(isNew ? null : id);
  const [name, setName] = useState('');
  const [memo, setMemo] = useState('');
  const [folderId, setFolderId] = useState<string | null>(null);
  const [itemSheet, setItemSheet] = useState<string | null>(null);
  const [folderSheet, setFolderSheet] = useState(false);
  const [creating, setCreating] = useState(false);

  const { data: folders } = useAsync(() => listFolders(), []);
  const { data: detail, reload } = useAsync(
    async () => (routineId ? getRoutineDetail(routineId) : null),
    [routineId],
  );

  // 불러온 루틴을 폼에 채운다. effect 대신 "렌더 중 상태 조정"(React 공식 패턴)을 쓴다.
  // effect 에서 setState 하면 한 프레임 빈 폼이 보이고 캐스케이드 렌더가 생긴다.
  const [loadedId, setLoadedId] = useState<string | null>(null);
  if (detail && detail.id !== loadedId) {
    setLoadedId(detail.id);
    setName(detail.name);
    setMemo(detail.memo ?? '');
    setFolderId(detail.folderId);
  }

  /** 새 루틴은 "종목 추가"를 누르는 순간 실제로 만들어야 picker 에 넘길 id 가 생긴다. */
  const ensureRoutine = async (): Promise<string | null> => {
    if (routineId) return routineId;
    const trimmed = name.trim();
    if (!trimmed) {
      toast('루틴 이름을 먼저 입력해 주세요', 'danger');
      return null;
    }
    setCreating(true);
    try {
      const created = await createRoutine({ name: trimmed, folderId, memo: memo.trim() || null });
      setRoutineId(created.id);
      return created.id;
    } catch {
      toast('루틴을 만들지 못했어요', 'danger');
      return null;
    } finally {
      setCreating(false);
    }
  };

  const saveMeta = async () => {
    if (!routineId) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    await updateRoutine(routineId, { name: trimmed, memo: memo.trim() || null, folderId });
  };

  const addExercises = async () => {
    const rid = await ensureRoutine();
    if (!rid) return;
    await saveMeta();
    router.push(`/exercise/picker?mode=routine&id=${rid}`);
  };

  const move = (itemId: string, delta: number) => {
    if (!detail || !routineId) return;
    const order = detail.items.map((i) => i.id);
    const from = order.indexOf(itemId);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= order.length) return;
    const next = [...order];
    [next[from], next[to]] = [next[to], next[from]];
    void reorderRoutineItems(routineId, next).then(reload);
  };

  const beginWorkout = async () => {
    if (!routineId) return;
    await saveMeta();
    try {
      const sessionId = await start({ routineId });
      router.replace(`/workout/${sessionId}`);
    } catch {
      toast('운동을 시작하지 못했어요', 'danger');
    }
  };

  const item = detail?.items.find((i) => i.id === itemSheet) ?? null;
  const selectedFolder = folders?.find((f) => f.id === folderId) ?? null;

  return (
    <Screen
      scroll
      edges={['top', 'bottom']}
      footer={
        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          {routineId && (detail?.items.length ?? 0) > 0 ? (
            <Button label="이 루틴으로 운동 시작" icon="play" size="lg" onPress={beginWorkout} full />
          ) : (
            <Button
              label="종목 추가"
              icon="add"
              size="lg"
              onPress={addExercises}
              loading={creating}
              full
            />
          )}
        </View>
      }>
      <Header
        title={isNew && !routineId ? '새 루틴' : '루틴 편집'}
        back
        onBack={async () => {
          await saveMeta();
          router.back();
        }}
        right={
          routineId ? (
            <Pressable
              hitSlop={8}
              onPress={async () => {
                const ok = await confirm({
                  title: '이 루틴을 삭제할까요?',
                  message: '이미 기록된 운동 내역은 그대로 남습니다.',
                  confirmLabel: '삭제',
                  destructive: true,
                });
                if (!ok) return;
                await deleteRoutine(routineId);
                toast('루틴을 삭제했어요');
                router.back();
              }}>
              <Text variant="footnote" weight="semibold" color="danger">
                삭제
              </Text>
            </Pressable>
          ) : undefined
        }
      />

      <View style={styles.body}>
        <TextField
          label="루틴 이름"
          value={name}
          onChangeText={setName}
          onBlur={saveMeta}
          placeholder="예: 가슴 + 삼두"
          autoFocus={isNew && !routineId}
          maxLength={30}
        />

        <Pressable onPress={() => setFolderSheet(true)}>
          <Card tone="alt">
            <View style={styles.folderRow}>
              <Ionicons name="folder-outline" size={16} color={colors.textFaint} />
              <Text variant="footnote" style={{ flex: 1 }}>
                {selectedFolder?.name ?? '미분류'}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
            </View>
          </Card>
        </Pressable>

        <TextField
          value={memo}
          onChangeText={setMemo}
          onBlur={saveMeta}
          placeholder="메모 (선택)"
          multiline
          maxLength={300}
        />

        <Section
          title={`종목 ${detail?.items.length ?? 0}개`}
          action={{ label: '추가', onPress: addExercises }}>
          {detail && detail.items.length > 0 ? (
            <View style={{ gap: Spacing.sm }}>
              {detail.items.map((it, index) => (
                <Card key={it.id} onPress={() => setItemSheet(it.id)}>
                  <View style={styles.itemRow}>
                    <Text variant="footnote" weight="bold" color="textFaint" tabular style={{ width: 18 }}>
                      {index + 1}
                    </Text>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text variant="footnote" weight="semibold" numberOfLines={1}>
                        {it.exercise.name}
                      </Text>
                      <View style={styles.itemMeta}>
                        <Badge label={BODY_PART_LABEL[it.exercise.bodyPart]} tone="muted" small />
                        <Text variant="caption" color="textFaint" tabular>
                          {it.targetSets}세트 × {it.targetReps ?? '-'}회
                          {it.targetWeight != null ? ` · ${it.targetWeight}${unit}` : ''}
                          {it.restSec > 0 ? ` · 휴식 ${formatDuration(it.restSec)}` : ''}
                        </Text>
                      </View>
                    </View>
                    <Ionicons name="ellipsis-horizontal" size={18} color={colors.textFaint} />
                  </View>
                </Card>
              ))}
            </View>
          ) : (
            <EmptyState
              icon="add-circle-outline"
              title="종목이 없어요"
              description="운동을 담고 목표 세트와 횟수를 정해보세요."
              actionLabel="종목 추가"
              onAction={addExercises}
            />
          )}
        </Section>
      </View>

      {/* 종목 상세 편집 */}
      <Sheet
        visible={item !== null}
        onClose={() => {
          setItemSheet(null);
          void reload();
        }}
        title={item?.exercise.name}>
        {item ? (
          <View style={styles.sheetBody}>
            <View style={styles.fieldRow}>
              <View style={styles.field}>
                <Text variant="caption" color="textFaint">
                  목표 세트
                </Text>
                <NumberField
                  value={item.targetSets}
                  onChange={(v) =>
                    void updateRoutineItem(item.id, { targetSets: Math.max(1, Math.round(v ?? 1)) })
                  }
                  step={1}
                  showStepper
                  align="center"
                />
              </View>
              <View style={styles.field}>
                <Text variant="caption" color="textFaint">
                  목표 무게 ({unit})
                </Text>
                <NumberField
                  value={item.targetWeight}
                  onChange={(v) => void updateRoutineItem(item.id, { targetWeight: v })}
                  step={2.5}
                  showStepper
                  align="center"
                />
              </View>
            </View>

            <View>
              <Text variant="caption" color="textFaint">
                목표 횟수
              </Text>
              <TextField
                value={item.targetReps ?? ''}
                onChangeText={(v) => void updateRoutineItem(item.id, { targetReps: v || null })}
                placeholder="예: 10 또는 8-12"
                maxLength={12}
              />
            </View>

            <Text variant="caption" color="textFaint">
              휴식 시간
            </Text>
            <View style={styles.restRow}>
              {REST_PRESETS.map((sec) => (
                <Button
                  key={sec}
                  label={sec === 0 ? '없음' : formatDuration(sec)}
                  size="sm"
                  variant={item.restSec === sec ? 'primary' : 'outline'}
                  onPress={() => void updateRoutineItem(item.id, { restSec: sec })}
                />
              ))}
            </View>

            <Divider />
            <View style={styles.sheetActions}>
              <Button
                label="위로"
                icon="arrow-up"
                variant="secondary"
                size="sm"
                onPress={() => {
                  move(item.id, -1);
                  setItemSheet(null);
                }}
                style={{ flex: 1 }}
              />
              <Button
                label="아래로"
                icon="arrow-down"
                variant="secondary"
                size="sm"
                onPress={() => {
                  move(item.id, 1);
                  setItemSheet(null);
                }}
                style={{ flex: 1 }}
              />
            </View>
            <Button
              label="이 종목 빼기"
              icon="trash-outline"
              variant="danger"
              onPress={async () => {
                await removeRoutineItem(item.id);
                setItemSheet(null);
                await reload();
              }}
              full
            />
          </View>
        ) : null}
      </Sheet>

      {/* 폴더 선택 */}
      <Sheet visible={folderSheet} onClose={() => setFolderSheet(false)} title="폴더 선택">
        <View style={styles.sheetBody}>
          <Button
            label="미분류"
            variant={folderId === null ? 'primary' : 'outline'}
            onPress={() => {
              setFolderId(null);
              setFolderSheet(false);
              void saveMeta();
            }}
            full
          />
          {(folders ?? []).map((f) => (
            <Button
              key={f.id}
              label={f.name}
              variant={folderId === f.id ? 'primary' : 'outline'}
              onPress={() => {
                setFolderId(f.id);
                setFolderSheet(false);
                void saveMeta();
              }}
              full
            />
          ))}
          {(folders ?? []).length === 0 ? (
            <Text variant="caption" color="textFaint" center>
              루틴 탭의 폴더 버튼으로 폴더를 만들 수 있어요
            </Text>
          ) : null}
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.xxl, gap: Spacing.lg },
  folderRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  itemMeta: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, flexWrap: 'wrap' },
  footer: { padding: Spacing.lg, borderTopWidth: 1 },
  sheetBody: { gap: Spacing.md, paddingBottom: Spacing.md },
  fieldRow: { flexDirection: 'row', gap: Spacing.md },
  field: { flex: 1, gap: Spacing.xs },
  restRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  sheetActions: { flexDirection: 'row', gap: Spacing.sm },
});
