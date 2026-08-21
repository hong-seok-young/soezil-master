/**
 * 하단에서 올라오는 모달 시트.
 *
 * 제스처로 끌어내리는 대신(리스트/입력이 들어가면 제스처와 충돌한다) 상단 핸들 바는 장식으로 두고,
 * 배경(scrim) 탭과 우측 닫기 버튼으로 닫는다. 안드로이드 뒤로가기는 onRequestClose 가 받는다.
 *
 * height='auto' 면 내용 높이만큼 커지되 화면의 88% 를 넘지 않는다. 목록처럼 긴 내용은
 * 숫자 height 를 주고 그 안에서 ScrollView/FlatList 를 쓰는 것을 전제로 한다.
 */
import type { ReactElement, ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { MaxContentWidth, Radius, Spacing, useColors } from '@/theme';

export type SheetProps = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  height?: number | 'auto';
};

export function Sheet({
  visible,
  onClose,
  title,
  children,
  height = 'auto',
}: SheetProps): ReactElement {
  const colors = useColors();
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="닫기"
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
          onPress={onClose}
        />

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.sheetWrap}>
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                paddingBottom: insets.bottom > 0 ? insets.bottom : Spacing.lg,
              },
            ]}>
            <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />

            {title ? (
              <View style={styles.titleRow}>
                <Text variant="title3" numberOfLines={1} style={styles.title}>
                  {title}
                </Text>
                <IconButton icon="close" size={20} onPress={onClose} />
              </View>
            ) : null}

            <View
              style={[
                styles.body,
                height === 'auto' ? styles.bodyAuto : { height },
              ]}>
              {children}
            </View>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: StyleSheet.absoluteFill,
  sheetWrap: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  sheet: {
    borderTopLeftRadius: Radius.xxl,
    borderTopRightRadius: Radius.xxl,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    maxHeight: '88%',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: Radius.pill,
    alignSelf: 'center',
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: Spacing.xl,
    paddingRight: Spacing.sm,
    minHeight: 52,
    gap: Spacing.sm,
  },
  title: { flex: 1 },
  body: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.xs,
  },
  bodyAuto: { flexShrink: 1 },
});
