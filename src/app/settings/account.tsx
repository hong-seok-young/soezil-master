/**
 * 계정 · 동기화.
 *
 * Supabase 키가 설정돼 있지 않으면(=isCloudConfigured false) 로그인 폼 대신 설정 안내를 띄운다.
 * 이 앱은 클라우드 없이도 완전히 동작하므로, 여기서 막히더라도 다른 기능은 그대로다.
 */
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  Badge,
  Button,
  Card,
  CardRow,
  Header,
  Screen,
  Section,
  Text,
  TextField,
  useConfirm,
  useToast,
} from '@/components/ui';
import { useAsync } from '@/hooks/use-async';
import { formatRelativeKo } from '@/lib/date';
import { currentUserId } from '@/db/repo/user';
import { countPendingChanges } from '@/sync/engine';
import { useAuth } from '@/store/auth';
import { Radius, Spacing, useColors } from '@/theme';

const STATUS_TEXT = {
  idle: '최신 상태',
  syncing: '동기화 중…',
  error: '동기화 실패',
  offline: '오프라인',
  disabled: '클라우드 미설정',
} as const;

export default function AccountScreen() {
  const colors = useColors();
  const toast = useToast();
  const confirm = useConfirm();

  const {
    userId,
    email,
    cloudEnabled,
    syncStatus,
    lastSyncedAt,
    errorMessage,
    signIn,
    signUp,
    signOut,
    sync,
  } = useAuth();

  const [mode, setMode] = useState<'signIn' | 'signUp'>('signIn');
  const [inputEmail, setInputEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const { data: pending, reload: reloadPending } = useAsync(
    () => countPendingChanges(currentUserId()),
    [userId],
  );

  const submit = async () => {
    if (busy) return;
    const mail = inputEmail.trim();
    if (!mail.includes('@')) {
      toast('이메일 형식을 확인해 주세요', 'danger');
      return;
    }
    if (password.length < 6) {
      toast('비밀번호는 6자 이상이어야 해요', 'danger');
      return;
    }
    setBusy(true);
    try {
      const { error } = mode === 'signIn' ? await signIn(mail, password) : await signUp(mail, password);
      if (error) {
        toast(error, 'danger');
      } else {
        setPassword('');
        toast(mode === 'signIn' ? '로그인했어요' : '가입하고 로그인했어요', 'success');
        await reloadPending();
      }
    } finally {
      setBusy(false);
    }
  };

  /* ── 클라우드 미설정 ─────────────────────────────────────────────────────── */
  if (!cloudEnabled) {
    return (
      <Screen scroll edges={['top', 'bottom']}>
        <Header title="계정 · 동기화" back />
        <View style={styles.body}>
          <Card>
            <View style={styles.hero}>
              <View style={[styles.heroIcon, { backgroundColor: colors.infoWash }]}>
                <Ionicons name="cloud-offline-outline" size={28} color={colors.info} />
              </View>
              <Text variant="title3" weight="bold" center>
                로컬 모드로 동작 중
              </Text>
              <Text variant="footnote" color="textDim" center>
                모든 기록이 이 기기 안에 안전하게 저장되고 있어요.{'\n'}
                인터넷 없이도 100% 동작합니다.
              </Text>
            </View>
          </Card>

          <Section title="클라우드 백업을 쓰려면">
            <Card>
              <Text variant="footnote" color="textDim" style={{ lineHeight: 22 }}>
                Supabase 무료 프로젝트를 만들고 키 2개를 `.env` 에 넣으면 로그인·기기 간 동기화가
                켜집니다. 카드 등록 없이 무료 티어로 충분해요.
                {'\n\n'}
                자세한 절차는 저장소의 `docs/SUPABASE.md` 문서를 따라가면 5분 안에 끝납니다.
              </Text>
            </Card>
          </Section>

          <Section title="지금 할 수 있는 백업">
            <Card padded={false}>
              <CardRow
                icon="save-outline"
                title="파일로 내보내기"
                subtitle="계정 없이 전체 기록을 JSON 으로 저장"
                onPress={() => toast('마이 → 데이터 백업 · 복원 에서 실행할 수 있어요')}
              />
            </Card>
          </Section>
        </View>
      </Screen>
    );
  }

  /* ── 로그인 상태 ─────────────────────────────────────────────────────────── */
  if (userId) {
    return (
      <Screen scroll edges={['top', 'bottom']}>
        <Header title="계정 · 동기화" back />
        <View style={styles.body}>
          <Card>
            <View style={styles.hero}>
              <View style={[styles.heroIcon, { backgroundColor: colors.successWash }]}>
                <Ionicons name="cloud-done-outline" size={28} color={colors.success} />
              </View>
              <Text variant="title3" weight="bold" center>
                {email}
              </Text>
              <Badge
                label={STATUS_TEXT[syncStatus]}
                tone={syncStatus === 'error' ? 'danger' : syncStatus === 'syncing' ? 'info' : 'success'}
              />
              {lastSyncedAt ? (
                <Text variant="caption" color="textFaint">
                  마지막 동기화 · {formatRelativeKo(lastSyncedAt)}
                </Text>
              ) : null}
            </View>
          </Card>

          {errorMessage ? (
            <Card tone="alt">
              <Text variant="footnote" color="danger">
                {errorMessage}
              </Text>
            </Card>
          ) : null}

          <Section title="동기화">
            <Card>
              <View style={{ gap: Spacing.md }}>
                <Text variant="footnote" color="textDim">
                  올려야 할 변경 {pending ?? 0}건
                </Text>
                <Button
                  label="지금 동기화"
                  icon="sync"
                  onPress={async () => {
                    await sync();
                    await reloadPending();
                    toast('동기화를 실행했어요');
                  }}
                  loading={syncStatus === 'syncing'}
                  full
                />
              </View>
            </Card>
          </Section>

          <Button
            label="로그아웃"
            icon="log-out-outline"
            variant="outline"
            onPress={async () => {
              const ok = await confirm({
                title: '로그아웃할까요?',
                message: '기기에 저장된 기록은 지워지지 않습니다. 다시 로그인하면 그대로 이어집니다.',
                confirmLabel: '로그아웃',
              });
              if (!ok) return;
              await signOut();
              toast('로그아웃했어요');
            }}
            full
          />
        </View>
      </Screen>
    );
  }

  /* ── 로그인 폼 ───────────────────────────────────────────────────────────── */
  return (
    <Screen scroll edges={['top', 'bottom']}>
      <Header title={mode === 'signIn' ? '로그인' : '회원가입'} back />
      <View style={styles.body}>
        <Card>
          <View style={styles.hero}>
            <View style={[styles.heroIcon, { backgroundColor: colors.primaryWash }]}>
              <Ionicons name="cloud-upload-outline" size={28} color={colors.primary} />
            </View>
            <Text variant="footnote" color="textDim" center>
              로그인하면 지금까지 이 기기에 쌓인 기록이 그대로 내 계정으로 옮겨지고,{'\n'}
              다른 기기에서도 같은 기록을 볼 수 있어요.
            </Text>
          </View>
        </Card>

        <TextField
          label="이메일"
          value={inputEmail}
          onChangeText={setInputEmail}
          placeholder="you@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
          returnKeyType="next"
        />
        <TextField
          label="비밀번호"
          value={password}
          onChangeText={setPassword}
          placeholder="6자 이상"
          secureTextEntry
          autoCapitalize="none"
          returnKeyType="done"
          onSubmitEditing={submit}
        />

        {errorMessage ? (
          <Text variant="caption" color="danger">
            {errorMessage}
          </Text>
        ) : null}

        <Button
          label={mode === 'signIn' ? '로그인' : '가입하고 시작하기'}
          onPress={submit}
          loading={busy}
          size="lg"
          full
        />
        <Button
          label={mode === 'signIn' ? '계정이 없어요 · 회원가입' : '이미 계정이 있어요 · 로그인'}
          variant="ghost"
          onPress={() => setMode(mode === 'signIn' ? 'signUp' : 'signIn')}
          full
        />

        <Text variant="caption" color="textFaint" center>
          로그인하지 않아도 모든 기능을 쓸 수 있어요.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.huge, gap: Spacing.md },
  hero: { alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.sm },
  heroIcon: {
    width: 60,
    height: 60,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
});
