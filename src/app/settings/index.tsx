/** 앱 설정 — 프로필, 단위, 휴식 타이머, 피드백, 테마. */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';

import {
  Button,
  Card,
  CardRow,
  Chip,
  ChipRow,
  Header,
  NumberField,
  Screen,
  Section,
  Sheet,
  Text,
  TextField,
  useToast,
} from '@/components/ui';
import { getProfile, updateProfile } from '@/db/repo/profile';
import { useAsync } from '@/hooks/use-async';
import { formatDuration } from '@/lib/format';
import { useSettings } from '@/store/settings';
import { Spacing, useColors, useThemeMode } from '@/theme';
import type { Gender, Unit } from '@/types/models';

const REST_PRESETS = [45, 60, 90, 120, 150, 180];
const GOALS = ['근력', '벌크업', '다이어트', '유지', '체력'];
const AVATARS = ['💪', '🔥', '🏋️', '🦍', '🐺', '⚡', '🥇', '🧊'];
const GENDERS: { key: Gender; label: string }[] = [
  { key: 'male', label: '남성' },
  { key: 'female', label: '여성' },
  { key: 'other', label: '선택 안 함' },
];

export default function SettingsScreen() {
  const router = useRouter();
  const colors = useColors();
  const toast = useToast();
  const { mode, setMode } = useThemeMode();

  const settings = useSettings();
  const { data: profile, reload } = useAsync(() => getProfile(), []);

  const [profileOpen, setProfileOpen] = useState(false);
  const [nickname, setNickname] = useState('');
  const [avatar, setAvatar] = useState('💪');
  const [gender, setGender] = useState<Gender | null>(null);
  const [birthYear, setBirthYear] = useState<number | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const [goal, setGoal] = useState<string | null>(null);
  const [goalDays, setGoalDays] = useState(4);

  // 불러온 프로필을 폼에 채운다(렌더 중 상태 조정 — effect 로 하면 빈 폼이 한 프레임 보인다).
  const [loadedId, setLoadedId] = useState<string | null>(null);
  if (profile && profile.id !== loadedId) {
    setLoadedId(profile.id);
    setNickname(profile.nickname);
    setAvatar(profile.avatarEmoji ?? '💪');
    setGender(profile.gender);
    setBirthYear(profile.birthYear);
    setHeight(profile.heightCm);
    setGoal(profile.goal);
    setGoalDays(profile.weeklyGoalDays);
  }

  const saveProfile = async () => {
    await updateProfile({
      nickname: nickname.trim(),
      avatarEmoji: avatar,
      gender,
      birthYear,
      heightCm: height,
      goal,
      weeklyGoalDays: Math.max(1, Math.min(7, goalDays)),
    });
    setProfileOpen(false);
    await reload();
    toast('저장했어요', 'success');
  };

  return (
    <Screen scroll edges={['top', 'bottom']}>
      <Header title="설정" back />

      <View style={styles.body}>
        <Section title="프로필">
          <Card padded={false}>
            <CardRow
              icon="person-outline"
              title="내 정보"
              subtitle={
                [
                  profile?.nickname || '이름 없음',
                  profile?.goal,
                  profile?.heightCm != null ? `${profile.heightCm}cm` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')
              }
              value={profile?.avatarEmoji ?? '💪'}
              onPress={() => setProfileOpen(true)}
            />
            <CardRow
              icon="flag-outline"
              title="주간 목표"
              value={`주 ${profile?.weeklyGoalDays ?? 4}일`}
              onPress={() => setProfileOpen(true)}
            />
          </Card>
        </Section>

        <Section title="단위">
          <ChipRow>
            {(['kg', 'lb'] as Unit[]).map((u) => (
              <Chip
                key={u}
                label={u === 'kg' ? '킬로그램 (kg)' : '파운드 (lb)'}
                selected={settings.unit === u}
                onPress={() => settings.set('unit', u)}
              />
            ))}
          </ChipRow>
          <Text variant="caption" color="textFaint">
            기록은 항상 kg 으로 저장되고 표시만 바뀝니다. 단위를 바꿔도 과거 기록은 그대로입니다.
          </Text>
        </Section>

        <Section title="휴식 타이머">
          <Card>
            <View style={{ gap: Spacing.md }}>
              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text variant="footnote" weight="semibold">
                    세트 완료 시 자동 시작
                  </Text>
                  <Text variant="caption" color="textFaint">
                    체크를 누르면 휴식 타이머가 바로 돌아갑니다
                  </Text>
                </View>
                <Switch
                  value={settings.restAutoStart}
                  onValueChange={(v) => settings.set('restAutoStart', v)}
                  trackColor={{ true: colors.primary, false: colors.borderStrong }}
                />
              </View>

              <View>
                <Text variant="footnote" weight="semibold">
                  기본 휴식 시간
                </Text>
                <Text variant="caption" color="textFaint">
                  루틴에 따로 정하지 않은 종목에 적용됩니다
                </Text>
                <ChipRow>
                  {REST_PRESETS.map((sec) => (
                    <Chip
                      key={sec}
                      label={formatDuration(sec)}
                      selected={settings.defaultRestSec === sec}
                      onPress={() => settings.set('defaultRestSec', sec)}
                    />
                  ))}
                </ChipRow>
              </View>
            </View>
          </Card>
        </Section>

        <Section title="피드백 · 화면">
          <Card>
            <View style={{ gap: Spacing.md }}>
              <ToggleRow
                title="진동 피드백"
                description="세트 완료·휴식 종료 시 진동"
                value={settings.hapticsEnabled}
                onChange={(v) => settings.set('hapticsEnabled', v)}
              />
              <ToggleRow
                title="소리"
                description="휴식 종료 알림음"
                value={settings.soundEnabled}
                onChange={(v) => settings.set('soundEnabled', v)}
              />
              <ToggleRow
                title="운동 중 화면 켜두기"
                description="세트를 기록하는 동안 화면이 꺼지지 않습니다"
                value={settings.keepAwake}
                onChange={(v) => settings.set('keepAwake', v)}
              />
            </View>
          </Card>
        </Section>

        <Section title="원판 계산기">
          <Card>
            <View style={{ gap: Spacing.sm }}>
              <Text variant="footnote" weight="semibold">
                바 무게
              </Text>
              <Text variant="caption" color="textFaint">
                올림픽 바 20kg, 여성용 15kg, 이지바 10kg 정도입니다
              </Text>
              <NumberField
                value={settings.plateBarWeight}
                onChange={(v) => settings.set('plateBarWeight', v ?? 20)}
                suffix="kg"
                step={2.5}
                showStepper
                align="center"
              />
            </View>
          </Card>
        </Section>

        <Section title="테마">
          <ChipRow>
            <Chip label="시스템" selected={mode === 'system'} onPress={() => setMode('system')} />
            <Chip label="다크" selected={mode === 'dark'} onPress={() => setMode('dark')} />
            <Chip label="라이트" selected={mode === 'light'} onPress={() => setMode('light')} />
          </ChipRow>
        </Section>

        <Section title="계정 · 데이터">
          <Card padded={false}>
            <CardRow
              icon="cloud-outline"
              title="계정 · 동기화"
              onPress={() => router.push('/settings/account')}
            />
            <CardRow
              icon="save-outline"
              title="백업 · 복원"
              onPress={() => router.push('/settings/data')}
            />
          </Card>
        </Section>
      </View>

      {/* 프로필 편집 */}
      <Sheet visible={profileOpen} onClose={() => setProfileOpen(false)} title="내 정보">
        <View style={styles.sheetBody}>
          <ChipRow>
            {AVATARS.map((a) => (
              <Chip key={a} label={a} selected={avatar === a} onPress={() => setAvatar(a)} />
            ))}
          </ChipRow>

          <TextField
            label="닉네임"
            value={nickname}
            onChangeText={setNickname}
            placeholder="쇠질러"
            maxLength={16}
          />

          <View style={styles.fieldRow}>
            <View style={styles.field}>
              <Text variant="caption" color="textFaint">
                키 (cm)
              </Text>
              <NumberField value={height} onChange={setHeight} step={1} align="center" />
            </View>
            <View style={styles.field}>
              <Text variant="caption" color="textFaint">
                출생 연도
              </Text>
              <NumberField value={birthYear} onChange={setBirthYear} step={1} align="center" maxLength={4} />
            </View>
            <View style={styles.field}>
              <Text variant="caption" color="textFaint">
                주 목표 일수
              </Text>
              <NumberField
                value={goalDays}
                onChange={(v) => setGoalDays(Math.max(1, Math.min(7, Math.round(v ?? 4))))}
                step={1}
                align="center"
              />
            </View>
          </View>

          <Text variant="caption" color="textFaint">
            성별
          </Text>
          <ChipRow>
            {GENDERS.map((g) => (
              <Chip
                key={g.key}
                label={g.label}
                selected={gender === g.key}
                onPress={() => setGender(gender === g.key ? null : g.key)}
              />
            ))}
          </ChipRow>

          <Text variant="caption" color="textFaint">
            목표
          </Text>
          <ChipRow>
            {GOALS.map((g) => (
              <Chip key={g} label={g} selected={goal === g} onPress={() => setGoal(goal === g ? null : g)} />
            ))}
          </ChipRow>

          <Button label="저장" onPress={saveProfile} size="lg" full />
        </View>
      </Sheet>
    </Screen>
  );
}

function ToggleRow({
  title,
  description,
  value,
  onChange,
}: {
  title: string;
  description: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  const colors = useColors();
  return (
    <View style={styles.switchRow}>
      <View style={{ flex: 1 }}>
        <Text variant="footnote" weight="semibold">
          {title}
        </Text>
        <Text variant="caption" color="textFaint">
          {description}
        </Text>
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: colors.primary, false: colors.borderStrong }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.huge, gap: Spacing.lg },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  sheetBody: { gap: Spacing.md, paddingBottom: Spacing.md },
  fieldRow: { flexDirection: 'row', gap: Spacing.sm },
  field: { flex: 1, gap: Spacing.xs },
});
