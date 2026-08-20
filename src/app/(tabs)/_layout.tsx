import { Tabs } from 'expo-router';

import { ActiveSessionBar } from '@/components/active-session-bar';
import { AppTabBar } from '@/components/tab-bar';
import { useColors } from '@/theme';

export default function TabsLayout() {
  const colors = useColors();

  return (
    <>
      <Tabs
        tabBar={(props) => <AppTabBar {...props} />}
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: colors.bg },
        }}>
        <Tabs.Screen name="index" options={{ title: '홈' }} />
        <Tabs.Screen name="routines" options={{ title: '루틴' }} />
        <Tabs.Screen name="calendar" options={{ title: '기록' }} />
        <Tabs.Screen name="stats" options={{ title: '통계' }} />
        <Tabs.Screen name="profile" options={{ title: '마이' }} />
      </Tabs>
      <ActiveSessionBar />
    </>
  );
}
