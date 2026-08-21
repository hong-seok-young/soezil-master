/**
 * 텍스트/숫자 입력.
 *
 * NumberField 는 내부에 "문자열" 상태를 따로 들고 있다. 숫자 상태만 들고 있으면
 * '12.' 처럼 아직 숫자로 완성되지 않은 중간 입력이 렌더 때마다 지워져서 소수점을 찍을 수 없다.
 * 바깥 값(value)이 스테퍼·이전 기록 승계 등으로 바뀐 경우에만 문자열을 다시 맞춘다.
 */
import { Ionicons } from '@expo/vector-icons';
import { useState, type ReactElement } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type KeyboardTypeOptions,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { Text } from '@/components/ui/text';
import { FontSize, FontWeight, Radius, Spacing, TabularNums, useColors } from '@/theme';

export type FieldAlign = 'left' | 'center' | 'right';

export type TextFieldProps = {
  value: string;
  onChangeText: (v: string) => void;
  label?: string;
  placeholder?: string;
  keyboardType?: KeyboardTypeOptions;
  multiline?: boolean;
  suffix?: string;
  autoFocus?: boolean;
  maxLength?: number;
  align?: FieldAlign;
  /* ── 계약 외 선택 항목(로그인·검색 화면 편의용) ── */
  secureTextEntry?: boolean;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  editable?: boolean;
  returnKeyType?: 'done' | 'go' | 'next' | 'search' | 'send';
  onSubmitEditing?: () => void;
  onBlur?: () => void;
  style?: StyleProp<ViewStyle>;
};

export function TextField({
  value,
  onChangeText,
  label,
  placeholder,
  keyboardType,
  multiline = false,
  suffix,
  autoFocus = false,
  maxLength,
  align = 'left',
  secureTextEntry = false,
  autoCapitalize = 'none',
  editable = true,
  returnKeyType,
  onSubmitEditing,
  onBlur,
  style,
}: TextFieldProps): ReactElement {
  const colors = useColors();
  const [focused, setFocused] = useState(false);

  return (
    <View style={[{ gap: Spacing.xs }, style]}>
      {label ? (
        <Text variant="caption" color="textDim">
          {label}
        </Text>
      ) : null}

      <View
        style={[
          styles.box,
          multiline && styles.boxMultiline,
          {
            backgroundColor: colors.surfaceAlt,
            borderColor: focused ? colors.primary : colors.border,
            opacity: editable ? 1 : 0.6,
          },
        ]}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.textFaint}
          keyboardType={keyboardType}
          multiline={multiline}
          autoFocus={autoFocus}
          maxLength={maxLength}
          secureTextEntry={secureTextEntry}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          editable={editable}
          returnKeyType={returnKeyType}
          onSubmitEditing={onSubmitEditing}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            onBlur?.();
          }}
          selectionColor={colors.primary}
          style={[
            styles.input,
            multiline && styles.inputMultiline,
            { color: colors.text, textAlign: align },
          ]}
        />
        {suffix ? (
          <Text variant="footnote" color="textDim">
            {suffix}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export type NumberFieldProps = {
  value: number | null;
  onChange: (v: number | null) => void;
  placeholder?: string;
  suffix?: string;
  step?: number;
  showStepper?: boolean;
  align?: FieldAlign;
  maxLength?: number;
  style?: StyleProp<ViewStyle>;
};

/** 숫자 이외의 문자를 걷어내고 소수점은 하나만 남긴다. */
function sanitize(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const first = cleaned.indexOf('.');
  if (first === -1) return cleaned;
  return cleaned.slice(0, first + 1) + cleaned.slice(first + 1).replace(/\./g, '');
}

function parse(text: string): number | null {
  if (text === '' || text === '.') return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

function toText(v: number | null): string {
  return v == null ? '' : String(v);
}

/** 0.1 + 0.2 같은 부동소수 잡음을 없앤다(2.5kg 스텝에서 2.4999… 방지). */
function roundStep(n: number): number {
  return Number(n.toFixed(3));
}

export function NumberField({
  value,
  onChange,
  placeholder,
  suffix,
  step = 1,
  showStepper = false,
  align,
  maxLength = 7,
  style,
}: NumberFieldProps): ReactElement {
  const colors = useColors();
  const [text, setText] = useState(() => toText(value));
  const [focused, setFocused] = useState(false);
  const [lastValue, setLastValue] = useState(value);

  // 밖에서 value 가 바뀐 경우에만 표시 문자열을 맞춘다. 내가 타이핑해서 바뀐 것이면
  // 이미 같은 숫자를 뜻하므로 건드리지 않는다('12.' 같은 중간 입력이 지워지면 안 된다).
  // effect 가 아니라 렌더 중 상태 조정(React 공식 패턴)이라 추가 렌더 없이 즉시 반영된다.
  if (value !== lastValue) {
    setLastValue(value);
    if (parse(text) !== value) setText(toText(value));
  }

  const handleChange = (raw: string) => {
    const next = sanitize(raw);
    setText(next);
    onChange(parse(next));
  };

  const bump = (dir: 1 | -1) => {
    const base = value ?? 0;
    const next = Math.max(0, roundStep(base + dir * step));
    setText(toText(next));
    onChange(next);
  };

  const textAlign: FieldAlign = align ?? (showStepper ? 'center' : 'left');

  const field = (
    <View style={styles.fieldRow}>
      <TextInput
        value={text}
        onChangeText={handleChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textFaint}
        keyboardType="decimal-pad"
        inputMode="decimal"
        maxLength={maxLength}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        selectTextOnFocus
        selectionColor={colors.primary}
        style={[styles.numberInput, { color: colors.text, textAlign }]}
      />
      {suffix ? (
        <Text variant="footnote" color="textDim">
          {suffix}
        </Text>
      ) : null}
    </View>
  );

  if (!showStepper) {
    return (
      <View
        style={[
          styles.box,
          { backgroundColor: colors.surfaceAlt, borderColor: focused ? colors.primary : colors.border },
          style,
        ]}>
        {field}
      </View>
    );
  }

  return (
    <View
      style={[
        styles.stepperBox,
        { backgroundColor: colors.surfaceAlt, borderColor: focused ? colors.primary : colors.border },
        style,
      ]}>
      <StepperButton icon="remove" onPress={() => bump(-1)} disabled={(value ?? 0) <= 0} />
      {field}
      <StepperButton icon="add" onPress={() => bump(1)} />
    </View>
  );
}

function StepperButton({
  icon,
  onPress,
  disabled = false,
}: {
  icon: string;
  onPress: () => void;
  disabled?: boolean;
}): ReactElement {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={icon === 'add' ? '늘리기' : '줄이기'}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.stepperButton,
        {
          backgroundColor: pressed && !disabled ? colors.surfaceActive : 'transparent',
          opacity: disabled ? 0.35 : 1,
        },
      ]}>
      <Ionicons name={icon as never} size={18} color={colors.textDim} />
    </Pressable>
  );
}

const inputBase: TextStyle = {
  flex: 1,
  fontSize: FontSize.body,
  fontWeight: FontWeight.medium,
  // 안드로이드에서 위아래로 붙는 기본 여백을 없애 높이를 정확히 맞춘다.
  includeFontPadding: false,
  padding: 0,
};

const boxBase: ViewStyle = {
  minHeight: 48,
  borderRadius: Radius.md,
  borderWidth: 1,
  flexDirection: 'row',
  alignItems: 'center',
};

const styles = StyleSheet.create({
  box: {
    ...boxBase,
    paddingHorizontal: Spacing.md,
    gap: Spacing.sm,
  },
  boxMultiline: {
    minHeight: 108,
    alignItems: 'flex-start',
    paddingVertical: Spacing.md,
  },
  input: inputBase,
  inputMultiline: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  fieldRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  numberInput: {
    ...inputBase,
    ...TabularNums,
    fontWeight: FontWeight.semibold,
  },
  stepperBox: {
    ...boxBase,
    overflow: 'hidden',
  },
  stepperButton: {
    width: 44,
    alignSelf: 'stretch',
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
