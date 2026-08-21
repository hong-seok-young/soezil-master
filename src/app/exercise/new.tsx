/** 커스텀 운동 만들기. 기본 제공 276개에 없는 종목을 직접 등록한다. */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Chip, ChipRow, Header, Screen, Section, Text, TextField, useToast } from '@/components/ui';
import { createExercise } from '@/db/repo/exercises';
import {
  BODY_PART_LABEL,
  EQUIPMENT_LABEL,
  EQUIPMENT_ORDER,
  MUSCLE_GROUP_LABEL,
  MUSCLE_GROUP_ORDER,
  TRACK_TYPE_LABEL,
  groupOf,
} from '@/lib/labels';
import { Spacing } from '@/theme';
import type { BodyPart, Equipment, MuscleGroup, TrackType } from '@/types/models';

const ALL_PARTS = Object.keys(BODY_PART_LABEL) as BodyPart[];
const TRACK_TYPES = Object.keys(TRACK_TYPE_LABEL) as TrackType[];

export default function NewExerciseScreen() {
  const router = useRouter();
  const toast = useToast();

  const [name, setName] = useState('');
  const [group, setGroup] = useState<MuscleGroup>('chest');
  const [bodyPart, setBodyPart] = useState<BodyPart>('chest');
  const [equipment, setEquipment] = useState<Equipment>('barbell');
  const [trackType, setTrackType] = useState<TrackType>('weightReps');
  const [instructions, setInstructions] = useState('');
  const [saving, setSaving] = useState(false);

  /** 큰 부위를 고르면 그 안의 세부 부위만 보여준다. 15개를 한 줄에 늘어놓으면 못 고른다. */
  const partsInGroup = ALL_PARTS.filter((p) => groupOf(p) === group);

  const pickGroup = (g: MuscleGroup) => {
    setGroup(g);
    const first = ALL_PARTS.find((p) => groupOf(p) === g);
    if (first) setBodyPart(first);
  };

  const canSave = name.trim().length > 0 && !saving;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await createExercise({
        name: name.trim(),
        bodyPart,
        equipment,
        trackType,
        instructions: instructions.trim() || null,
        // 맨몸 운동은 체중의 몇 %가 실리는지 모르면 볼륨이 0 이 된다. 보수적으로 1.0.
        bodyweightFactor: trackType === 'bodyweightReps' ? 1 : null,
      });
      toast('운동을 추가했어요', 'success');
      router.back();
    } catch {
      toast('저장하지 못했어요', 'danger');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen
      scroll
      edges={['top', 'bottom']}
      footer={
        <View style={styles.footer}>
          <Button label="저장" onPress={save} disabled={!canSave} loading={saving} size="lg" full />
        </View>
      }>
      <Header title="운동 추가" back />

      <View style={styles.body}>
        <TextField
          label="운동 이름"
          value={name}
          onChangeText={setName}
          placeholder="예: 케이블 리버스 플라이"
          autoFocus
          maxLength={40}
        />

        <Section title="부위">
          <ChipRow>
            {MUSCLE_GROUP_ORDER.filter((g) => g !== 'etc').map((g) => (
              <Chip
                key={g}
                label={MUSCLE_GROUP_LABEL[g]}
                selected={group === g}
                onPress={() => pickGroup(g)}
              />
            ))}
          </ChipRow>
          <ChipRow>
            {partsInGroup.map((p) => (
              <Chip
                key={p}
                label={BODY_PART_LABEL[p]}
                tone="muted"
                selected={bodyPart === p}
                onPress={() => setBodyPart(p)}
              />
            ))}
          </ChipRow>
        </Section>

        <Section title="기구">
          <ChipRow>
            {EQUIPMENT_ORDER.map((e) => (
              <Chip
                key={e}
                label={EQUIPMENT_LABEL[e]}
                selected={equipment === e}
                onPress={() => setEquipment(e)}
              />
            ))}
          </ChipRow>
        </Section>

        <Section title="기록 방식">
          <ChipRow>
            {TRACK_TYPES.map((t) => (
              <Chip
                key={t}
                label={TRACK_TYPE_LABEL[t]}
                selected={trackType === t}
                onPress={() => setTrackType(t)}
              />
            ))}
          </ChipRow>
          <Text variant="caption" color="textFaint">
            {trackType === 'weightReps' && '세트마다 무게와 횟수를 입력합니다. 대부분의 웨이트 운동.'}
            {trackType === 'bodyweightReps' && '횟수 중심으로 기록하고, 추가 중량은 선택 입력합니다.'}
            {trackType === 'time' && '시간만 기록합니다. 플랭크처럼 버티는 운동.'}
            {trackType === 'weightTime' && '무게와 버틴 시간을 함께 기록합니다.'}
            {trackType === 'cardio' && '시간·거리·칼로리를 기록합니다. 볼륨에는 포함되지 않습니다.'}
          </Text>
        </Section>

        <Section title="메모 (선택)">
          <TextField
            value={instructions}
            onChangeText={setInstructions}
            placeholder={'자세 큐를 적어두면 운동 중에 볼 수 있어요.\n예: 팔꿈치를 고정하고 어깨만 움직인다'}
            multiline
            maxLength={400}
          />
        </Section>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.xxl, gap: Spacing.xl },
  footer: { padding: Spacing.lg },
});
