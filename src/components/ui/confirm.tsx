/**
 * Promise 기반 확인 다이얼로그.
 *
 * React Native 의 Alert 를 쓰지 않는다: 웹에서는 동작이 다르고, 버튼 순서·폰트·색을
 * 디자인 토큰에 맞출 수 없기 때문이다. 대신 Modal 로 직접 그리고 사용자의 선택을
 * Promise 로 돌려준다.
 *
 *   const confirm = useConfirm();
 *   if (await confirm({ title: '삭제할까요?', destructive: true })) ...
 *
 * Provider 없이 호출되면 항상 false 로 resolve 한다(파괴적 동작이 그냥 실행되는 것보다 안전하다).
 */
import {
  createContext,
  use,
  useCallback,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { Radius, Spacing, useColors } from '@/theme';

export type ConfirmOptions = {
  title: string;
  message?: string;
  confirmLabel?: string;
  destructive?: boolean;
  /** 계약 외 선택 항목. 기본 '취소'. */
  cancelLabel?: string;
};

export type ConfirmFn = (opts: ConfirmOptions) => Promise<boolean>;

const ConfirmCtx = createContext<ConfirmFn>(async () => false);

export function ConfirmProvider({ children }: { children: ReactNode }): ReactElement {
  const colors = useColors();
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  // resolve 를 state 에 넣으면 리렌더마다 새 Promise 가 생길 수 있어 ref 로 들고 있는다.
  const pending = useRef<((v: boolean) => void) | null>(null);

  const confirm = useCallback<ConfirmFn>(
    (next) =>
      new Promise<boolean>((resolve) => {
        // 이미 열려 있던 다이얼로그는 취소로 처리해 매달린 Promise 를 남기지 않는다.
        pending.current?.(false);
        pending.current = resolve;
        setOpts(next);
      }),
    [],
  );

  const close = useCallback((result: boolean) => {
    const resolve = pending.current;
    pending.current = null;
    setOpts(null);
    resolve?.(result);
  }, []);

  return (
    <ConfirmCtx value={confirm}>
      {children}
      <Modal
        visible={opts !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => close(false)}>
        <View style={styles.root}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="닫기"
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
            onPress={() => close(false)}
          />

          {opts ? (
            <View
              style={[
                styles.dialog,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}>
              <View style={styles.texts}>
                <Text variant="title3" center>
                  {opts.title}
                </Text>
                {opts.message ? (
                  <Text variant="footnote" color="textDim" center>
                    {opts.message}
                  </Text>
                ) : null}
              </View>

              <View style={styles.actions}>
                <Button
                  label={opts.cancelLabel ?? '취소'}
                  onPress={() => close(false)}
                  variant="secondary"
                  size="md"
                  style={styles.action}
                />
                <Button
                  label={opts.confirmLabel ?? '확인'}
                  onPress={() => close(true)}
                  variant={opts.destructive ? 'danger' : 'primary'}
                  size="md"
                  style={styles.action}
                />
              </View>
            </View>
          ) : null}
        </View>
      </Modal>
    </ConfirmCtx>
  );
}

export function useConfirm(): ConfirmFn {
  return use(ConfirmCtx);
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.xl,
  },
  dialog: {
    width: '100%',
    maxWidth: 340,
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: Spacing.xl,
    gap: Spacing.xl,
  },
  texts: {
    gap: Spacing.sm,
    paddingTop: Spacing.xs,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  action: { flex: 1 },
});
