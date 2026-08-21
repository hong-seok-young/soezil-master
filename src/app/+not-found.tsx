import { useRouter } from 'expo-router';

import { EmptyState, Screen } from '@/components/ui';

export default function NotFoundScreen() {
  const router = useRouter();

  return (
    <Screen edges={['top', 'bottom']}>
      <EmptyState
        icon="help-circle-outline"
        title="화면을 찾을 수 없어요"
        description="주소가 잘못되었거나 삭제된 기록일 수 있어요."
        actionLabel="홈으로"
        onAction={() => router.replace('/')}
      />
    </Screen>
  );
}
