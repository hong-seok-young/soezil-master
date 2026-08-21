/**
 * 모든 화면의 바깥 껍데기. 세이프에어리어 · 배경색 · 최대폭 제한 · 키보드 회피를 한곳에서 처리한다.
 *
 * 가로 여백은 일부러 넣지 않는다. Header 가 자체 여백을 갖고, 리스트는 화면 끝까지 붙어야
 * 자연스럽기 때문이다. 본문 여백이 필요한 화면은 `contentStyle={{ paddingHorizontal: Spacing.lg }}`
 * 처럼 직접 지정한다.
 */
import type { ReactElement, ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MaxContentWidth, Spacing, TabBarHeight, useColors } from '@/theme';

export type ScreenEdge = 'top' | 'bottom';

export type ScreenProps = {
  children: ReactNode;
  scroll?: boolean;
  edges?: ScreenEdge[];
  refreshing?: boolean;
  onRefresh?: () => void;
  contentStyle?: StyleProp<ViewStyle>;
  /** 하단에 고정되는 영역(버튼 바 등) */
  footer?: ReactNode;
  /** 커스텀 탭바 높이만큼 하단 여백을 준다. 탭 화면에서 true. */
  tabBarPadding?: boolean;
};

/** 태블릿/웹에서 본문이 무한정 늘어나지 않게 가운데로 모은다. */
const CENTERED: ViewStyle = {
  width: '100%',
  maxWidth: MaxContentWidth,
  alignSelf: 'center',
};

export function Screen({
  children,
  scroll = false,
  edges = ['top'],
  refreshing,
  onRefresh,
  contentStyle,
  footer,
  tabBarPadding = false,
}: ScreenProps): ReactElement {
  const colors = useColors();
  const insets = useSafeAreaInsets();

  const padTop = edges.includes('top') ? insets.top : 0;
  const safeBottom = edges.includes('bottom') ? insets.bottom : 0;
  // footer 가 있으면 하단 여백은 footer 가 책임진다(이중 여백 방지).
  const padBottom = tabBarPadding
    ? TabBarHeight + insets.bottom + Spacing.sm
    : footer
      ? Spacing.sm
      : safeBottom;

  const body = scroll ? (
    <ScrollView
      style={styles.fill}
      contentContainerStyle={[CENTERED, { flexGrow: 1, paddingBottom: padBottom }, contentStyle]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing ?? false}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
            progressBackgroundColor={colors.surface}
          />
        ) : undefined
      }>
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.fill, CENTERED, { paddingBottom: padBottom }, contentStyle]}>
      {children}
    </View>
  );

  return (
    <View style={[styles.fill, { backgroundColor: colors.bg, paddingTop: padTop }]}>
      <KeyboardAvoidingView
        style={styles.fill}
        // 안드로이드는 windowSoftInputMode 가 알아서 밀어주므로 iOS 에서만 padding 을 준다.
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {body}
        {footer ? (
          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: colors.border,
              backgroundColor: colors.bg,
              paddingHorizontal: Spacing.lg,
              paddingTop: Spacing.md,
              paddingBottom: insets.bottom > 0 ? insets.bottom : Spacing.md,
            }}>
            <View style={CENTERED}>{footer}</View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = { fill: { flex: 1 } as ViewStyle };
