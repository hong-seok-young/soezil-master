/** 루틴 목록. 폴더로 묶어 보여주고, 카드에서 바로 운동을 시작한다. */
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  Badge,
  Button,
  Card,
  Divider,
  EmptyState,
  Header,
  IconButton,
  Screen,
  Sheet,
  Text,
  TextField,
  useConfirm,
  useToast,
} from '@/components/ui';
import {
  createFolder,
  deleteRoutine,
  duplicateRoutine,
  listRoutinesGrouped,
} from '@/db/repo/routines';
import { useAsync } from '@/hooks/use-async';
import { formatRelativeKo } from '@/lib/date';
import { MUSCLE_GROUP_LABEL } from '@/lib/labels';
import { useSessionStore } from '@/store/session';
import { Spacing, useColors } from '@/theme';

export default function RoutinesScreen() {
  const router = useRouter();
  const colors = useColors();
  const toast = useToast();
  const confirm = useConfirm();
  const start = useSessionStore((s) => s.start);

  const { data: groups, reload } = useAsync(() => listRoutinesGrouped(), []);

  const [menuFor, setMenuFor] = useState<{ id: string; name: string } | null>(null);
  const [folderOpen, setFolderOpen] = useState(false);
  const [folderName, setFolderName] = useState('');

  const beginWorkout = async (routineId: string) => {
    try {
      const sessionId = await start({ routineId });
      router.push(`/workout/${sessionId}`);
    } catch {
      toast('운동을 시작하지 못했어요', 'danger');
    }
  };

  const isEmpty = !groups || groups.every((g) => g.routines.length === 0);

  return (
    <Screen scroll tabBarPadding>
      <Header
        title="루틴"
        large
        right={
          <View style={{ flexDirection: 'row' }}>
            <IconButton icon="folder-outline" onPress={() => setFolderOpen(true)} />
            <IconButton icon="add" variant="tinted" onPress={() => router.push('/routine/new')} />
          </View>
        }
      />

      <View style={styles.body}>
        {isEmpty ? (
          <EmptyState
            icon="list-outline"
            title="아직 루틴이 없어요"
            description="가슴+삼두, 등+이두처럼 자주 하는 조합을 만들어두면 한 번에 시작할 수 있어요."
            actionLabel="루틴 만들기"
            onAction={() => router.push('/routine/new')}
          />
        ) : (
          groups
            .filter((g) => g.routines.length > 0)
            .map((group) => (
              <View key={group.folder?.id ?? 'unfiled'} style={{ gap: Spacing.sm }}>
                <View style={styles.folderHead}>
                  <Ionicons
                    name={group.folder ? 'folder' : 'albums-outline'}
                    size={14}
                    color={colors.textFaint}
                  />
                  <Text variant="caption" color="textFaint">
                    {group.folder?.name ?? '미분류'}
                  </Text>
                  <Text variant="caption" color="textFaint" tabular>
                    {group.routines.length}
                  </Text>
                </View>

                {group.routines.map((r) => (
                  // 카드 전체를 Pressable 로 감싸면 안쪽 버튼과 중첩돼 터치 대상이 겹친다.
                  // 텍스트 영역만 누를 수 있게 하고 두 버튼은 형제로 둔다.
                  <Card key={r.id}>
                    <View style={styles.row}>
                      <Pressable
                        onPress={() => router.push(`/routine/${r.id}`)}
                        accessibilityRole="button"
                        accessibilityLabel={`${r.name} 편집`}
                        style={({ pressed }) => [
                          { flex: 1, gap: 4, minHeight: 44, justifyContent: 'center' },
                          pressed && { opacity: 0.6 },
                        ]}>
                        <Text variant="headline" weight="semibold" numberOfLines={1}>
                          {r.name}
                        </Text>
                        <Text variant="caption" color="textFaint">
                          {r.itemCount}개 종목
                          {r.lastPerformedAt ? ` · ${formatRelativeKo(r.lastPerformedAt)}` : ' · 미수행'}
                        </Text>
                        <View style={styles.tags}>
                          {r.groups.map((g) => (
                            <Badge key={g} label={MUSCLE_GROUP_LABEL[g]} tone="muted" small />
                          ))}
                        </View>
                      </Pressable>

                      <IconButton
                        icon="ellipsis-horizontal"
                        onPress={() => setMenuFor({ id: r.id, name: r.name })}
                      />
                      <Pressable
                        onPress={() => beginWorkout(r.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`${r.name} 시작`}
                        style={[styles.playBtn, { backgroundColor: colors.primary }]}>
                        <Ionicons name="play" size={18} color={colors.onPrimary} />
                      </Pressable>
                    </View>
                  </Card>
                ))}
              </View>
            ))
        )}
      </View>

      {/* 루틴 메뉴 */}
      <Sheet visible={menuFor !== null} onClose={() => setMenuFor(null)} title={menuFor?.name}>
        <View style={styles.sheetBody}>
          <Button
            label="지금 시작"
            icon="play"
            onPress={() => {
              const rid = menuFor?.id;
              setMenuFor(null);
              if (rid) void beginWorkout(rid);
            }}
            full
          />
          <Button
            label="편집"
            icon="create-outline"
            variant="secondary"
            onPress={() => {
              const rid = menuFor?.id;
              setMenuFor(null);
              if (rid) router.push(`/routine/${rid}`);
            }}
            full
          />
          <Button
            label="복제"
            icon="copy-outline"
            variant="secondary"
            onPress={async () => {
              const rid = menuFor?.id;
              setMenuFor(null);
              if (!rid) return;
              await duplicateRoutine(rid);
              await reload();
              toast('루틴을 복제했어요', 'success');
            }}
            full
          />
          <Divider />
          <Button
            label="삭제"
            icon="trash-outline"
            variant="danger"
            onPress={async () => {
              const target = menuFor;
              setMenuFor(null);
              if (!target) return;
              const ok = await confirm({
                title: `'${target.name}' 을 삭제할까요?`,
                message: '이미 기록된 운동 내역은 그대로 남습니다.',
                confirmLabel: '삭제',
                destructive: true,
              });
              if (!ok) return;
              await deleteRoutine(target.id);
              await reload();
              toast('루틴을 삭제했어요');
            }}
            full
          />
        </View>
      </Sheet>

      {/* 폴더 추가 */}
      <Sheet visible={folderOpen} onClose={() => setFolderOpen(false)} title="폴더 추가">
        <View style={styles.sheetBody}>
          <TextField
            value={folderName}
            onChangeText={setFolderName}
            placeholder="예: 3분할 · 벌크업 시즌"
            autoFocus
            maxLength={20}
          />
          <Button
            label="만들기"
            onPress={async () => {
              const name = folderName.trim();
              if (!name) return;
              await createFolder(name);
              setFolderName('');
              setFolderOpen(false);
              await reload();
              toast('폴더를 만들었어요', 'success');
            }}
            disabled={folderName.trim().length === 0}
            full
          />
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.huge, gap: Spacing.xl },
  folderHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  playBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  sheetBody: { gap: Spacing.md, paddingBottom: Spacing.md },
});
