/**
 * 커스텀 하단 탭바.
 *
 * expo-router 의 기본 탭바를 쓰지 않는 이유: 라벨 폰트/간격/눌림 피드백을 디자인 토큰에
 * 맞춰야 하고, 탭바 위에 "운동 중" 배너를 겹쳐 올려야 하기 때문이다.
 */
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Tabs } from 'expo-router';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/ui';
import { useSettings } from '@/store/settings';
import { FontSize, Radius, Spacing, TabBarHeight, useColors } from '@/theme';

/** @react-navigation 을 직접 import 할 수 없으므로 Tabs 의 prop 타입에서 역으로 뽑아낸다. */
type TabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

type TabMeta = {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  iconActive: keyof typeof Ionicons.glyphMap;
};

const TABS: Record<string, TabMeta> = {
  index: { label: '홈', icon: 'home-outline', iconActive: 'home' },
  routines: { label: '루틴', icon: 'list-outline', iconActive: 'list' },
  calendar: { label: '기록', icon: 'calendar-outline', iconActive: 'calendar' },
  stats: { label: '통계', icon: 'stats-chart-outline', iconActive: 'stats-chart' },
  profile: { label: '마이', icon: 'person-outline', iconActive: 'person' },
};

export function AppTabBar({ state, navigation }: TabBarProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const haptics = useSettings((s) => s.hapticsEnabled);

  return (
    <View
      style={[
        styles.bar,
        {
          height: TabBarHeight + insets.bottom,
          paddingBottom: insets.bottom,
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
        },
      ]}>
      {state.routes.map((route, index) => {
        const meta = TABS[route.name];
        if (!meta) return null;

        const focused = state.index === index;

        const onPress = () => {
          if (haptics && Platform.OS !== 'web') {
            void Haptics.selectionAsync();
          }
          const event = navigation.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });
          if (!focused && !event.defaultPrevented) {
            navigation.navigate(route.name);
          }
        };

        return (
          <Pressable
            key={route.key}
            accessibilityRole="button"
            accessibilityState={focused ? { selected: true } : {}}
            accessibilityLabel={meta.label}
            onPress={onPress}
            onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
            style={({ pressed }) => [styles.item, pressed && { opacity: 0.6 }]}>
            <View
              style={[
                styles.iconWrap,
                focused && { backgroundColor: colors.primaryWash, borderRadius: Radius.pill },
              ]}>
              <Ionicons
                name={focused ? meta.iconActive : meta.icon}
                size={22}
                color={focused ? colors.primary : colors.textFaint}
              />
            </View>
            <Text
              variant="micro"
              weight={focused ? 'semibold' : 'medium'}
              style={{ color: focused ? colors.primary : colors.textFaint }}>
              {meta.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.sm,
  },
  item: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 2,
  },
  iconWrap: {
    width: 44,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export const TAB_LABEL_SIZE = FontSize.micro;
