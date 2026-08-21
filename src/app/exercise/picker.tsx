/**
 * 운동 선택 모달. 여러 개를 골라 한 번에 담는다.
 *
 * 콜백을 화면 간에 넘기는 대신 **목적지를 쿼리 파라미터로 받아 여기서 직접 반영**한다.
 * (expo-router 는 화면 간 함수 전달이 불가능하고, 전역 콜백 저장은 뒤로가기와 엉킨다.)
 *   /exercise/picker?mode=session            → 진행 중 세션에 추가
 *   /exercise/picker?mode=routine&id=<루틴id> → 그 루틴에 추가
 */
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import {
  Badge,
  Button,
  Chip,
  ChipRow,
  EmptyState,
  Header,
  Screen,
  Text,
  TextField,
  useToast,
} from '@/components/ui';
import { listExercises, listRecentExercises } from '@/db/repo/exercises';
import { addRoutineItems } from '@/db/repo/routines';
import { useAsync } from '@/hooks/use-async';
import { EQUIPMENT_LABEL, MUSCLE_GROUP_LABEL, MUSCLE_GROUP_ORDER, groupOf } from '@/lib/labels';
import { useSessionStore } from '@/store/session';
import { Radius, Spacing, useColors } from '@/theme';
import type { Exercise, MuscleGroup } from '@/types/models';

export default function ExercisePickerScreen() {
  const router = useRouter();
  const colors = useColors();
  const toast = useToast();
  const params = useLocalSearchParams<{ mode?: string; id?: string }>();

  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<MuscleGroup | null>(null);
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const addExercises = useSessionStore((s) => s.addExercises);

  const { data: list } = useAsync(
    () => listExercises({ query: query.trim() || undefined, group, favoriteOnly }),
    [query, group, favoriteOnly],
    { refetchOnFocus: false },
  );

  // 검색·필터가 없을 때만 '최근 운동'을 위에 붙인다. 필터 중에는 방해가 된다.
  const showRecent = query.trim() === '' && group === null && !favoriteOnly;
  const { data: recent } = useAsync(() => listRecentExercises(8), [], { refetchOnFocus: false });

  const sections = useMemo(() => {
    // 같은 운동이 '최근'과 '전체'에 동시에 나오므로 key 에 섹션을 섞어야 중복되지 않는다.
    type Row =
      | { type: 'header'; label: string }
      | { type: 'item'; item: Exercise; section: string };
    const rows: Row[] = [];
    if (showRecent && recent && recent.length > 0) {
      rows.push({ type: 'header', label: '최근 한 운동' });
      recent.forEach((item) => rows.push({ type: 'item', item, section: 'recent' }));
      rows.push({ type: 'header', label: '전체' });
    }
    (list ?? []).forEach((item) => rows.push({ type: 'item', item, section: 'all' }));
    return rows;
  }, [list, recent, showRecent]);

  const toggle = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const submit = async () => {
    if (selected.length === 0 || saving) return;
    setSaving(true);
    try {
      if (params.mode === 'routine' && params.id) {
        await addRoutineItems(params.id, selected);
      } else {
        await addExercises(selected);
      }
      toast(`${selected.length}개 운동을 담았어요`, 'success');
      router.back();
    } catch {
      toast('추가하지 못했어요. 다시 시도해 주세요', 'danger');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen
      edges={['top', 'bottom']}
      footer={
        selected.length > 0 ? (
          <View style={[styles.footer, { borderTopColor: colors.border }]}>
            <Button
              label={`${selected.length}개 추가하기`}
              onPress={submit}
              loading={saving}
              size="lg"
              full
            />
          </View>
        ) : undefined
      }>
      <Header
        title="운동 선택"
        right={
          <Pressable onPress={() => router.push('/exercise/new')} hitSlop={8}>
            <Text variant="footnote" weight="semibold" color="primary">
              직접 추가
            </Text>
          </Pressable>
        }
      />

      <View style={styles.controls}>
        <TextField
          value={query}
          onChangeText={setQuery}
          placeholder="운동 이름 검색 (한글·영문)"
          returnKeyType="search"
        />
        <ChipRow>
          <Chip
            label="즐겨찾기"
            icon="star"
            selected={favoriteOnly}
            onPress={() => setFavoriteOnly((v) => !v)}
          />
          <Chip label="전체" selected={group === null} onPress={() => setGroup(null)} />
          {MUSCLE_GROUP_ORDER.filter((g) => g !== 'etc').map((g) => (
            <Chip
              key={g}
              label={MUSCLE_GROUP_LABEL[g]}
              selected={group === g}
              onPress={() => setGroup(group === g ? null : g)}
            />
          ))}
        </ChipRow>
      </View>

      <FlatList
        data={sections}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(row, i) =>
          row.type === 'header' ? `h-${row.label}-${i}` : `${row.section}-${row.item.id}`
        }
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <EmptyState
            icon="search"
            title="찾는 운동이 없어요"
            description="이름을 다르게 검색하거나, 직접 추가해 보세요."
            actionLabel="운동 직접 추가"
            onAction={() => router.push('/exercise/new')}
          />
        }
        renderItem={({ item: row }) => {
          if (row.type === 'header') {
            return (
              <Text variant="caption" color="textFaint" style={styles.sectionHeader}>
                {row.label}
              </Text>
            );
          }
          const ex = row.item;
          const on = selected.includes(ex.id);
          return (
            <Pressable
              onPress={() => toggle(ex.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${ex.name}, ${MUSCLE_GROUP_LABEL[groupOf(ex.bodyPart)]}, ${EQUIPMENT_LABEL[ex.equipment]}`}
              style={({ pressed }) => [
                styles.row,
                {
                  backgroundColor: on ? colors.primaryWash : pressed ? colors.surfaceActive : 'transparent',
                  borderColor: on ? colors.primary : colors.border,
                },
              ]}>
              <View style={styles.rowTexts}>
                <View style={styles.rowTitle}>
                  <Text variant="body" weight="semibold" numberOfLines={1}>
                    {ex.name}
                  </Text>
                  {ex.isFavorite ? <Ionicons name="star" size={12} color={colors.warn} /> : null}
                  {ex.isCustom ? <Badge label="내 운동" tone="info" small /> : null}
                </View>
                <Text variant="caption" color="textFaint" numberOfLines={1}>
                  {MUSCLE_GROUP_LABEL[groupOf(ex.bodyPart)]} · {EQUIPMENT_LABEL[ex.equipment]}
                </Text>
              </View>
              <Ionicons
                name={on ? 'checkmark-circle' : 'ellipse-outline'}
                size={24}
                color={on ? colors.primary : colors.borderStrong}
              />
            </Pressable>
          );
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  controls: { gap: Spacing.md, paddingHorizontal: Spacing.lg, paddingBottom: Spacing.md },
  listContent: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.xxl, gap: Spacing.xs },
  sectionHeader: { marginTop: Spacing.md, marginBottom: Spacing.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    minHeight: 60,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  rowTexts: { flex: 1, gap: 2 },
  rowTitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  footer: { padding: Spacing.lg, borderTopWidth: 1 },
});
