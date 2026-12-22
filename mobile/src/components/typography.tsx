import React from 'react';
import {
  Alert as NativeAlert,
  PixelRatio,
  Platform,
  StyleSheet,
  Text as NativeText,
  TextInput as NativeTextInput,
  type TextProps,
  type TextInputProps,
  type TextInputInstance,
  type TextStyle,
  type StyleProp,
} from 'react-native';
import { useT, translate } from '@/lib/i18n';
import { useLocale } from '@/store/locale';
import { colors, useThemedStyle, useThemeColor, useThemeMode } from '@/theme';

type Typography = {
  fontSize: number;
  lineHeight: number;
  fontWeight: TextStyle['fontWeight'];
  fontFamily: string;
};

// A nested Text is an inline span: it inherits the parent's size and weight.
const TypographyContext = React.createContext<Typography | undefined>(undefined);
const TAILWIND_LINE_HEIGHT: Record<number, number> = { 12: 16, 14: 20, 16: 24, 18: 28, 20: 28, 24: 32 };

function pwaLineHeight(size: number) {
  return TAILWIND_LINE_HEIGHT[size] ?? size * 1.4;
}

type TypographyFields = Pick<TextStyle, 'fontSize' | 'fontWeight' | 'fontFamily' | 'lineHeight'>;
const TYPOGRAPHY_KEYS = ['fontSize', 'fontWeight', 'fontFamily', 'lineHeight'] as const;
const typographyFields = new WeakMap<object, TypographyFields>();

/**
 * The four font fields StyleSheet.flatten would return, read without building a merged style
 * object on every render of every Text. A later style wins, also with an explicit undefined.
 */
function readTypography(style: unknown, into: TypographyFields) {
  if (!style) return;
  if (Array.isArray(style)) {
    for (const item of style) readTypography(item, into);
    return;
  }
  if (typeof style === 'number') {
    readTypography(StyleSheet.flatten(style as unknown as TextStyle), into);
    return;
  }
  if (typeof style !== 'object') return;
  let fields = typographyFields.get(style);
  if (!fields) {
    fields = {};
    for (const key of TYPOGRAPHY_KEYS) if (key in style) (fields as Record<string, unknown>)[key] = (style as Record<string, unknown>)[key];
    typographyFields.set(style, fields);
  }
  Object.assign(into, fields);
}

// Shared per font, so the themed style array keeps the same objects between renders.
const nativeStyles = new Map<string, TextStyle>();
function nativeTextStyle(family: string, weight: TextStyle['fontWeight'], lineHeight: number): TextStyle {
  const key = `${family}|${weight}|${lineHeight}`;
  let style = nativeStyles.get(key);
  if (!style) {
    style = { fontFamily: family, fontWeight: family.startsWith('Inter') ? 'normal' : weight, lineHeight, includeFontPadding: false };
    nativeStyles.set(key, style);
  }
  return style;
}
/**
 * Below 213 dpi (a common 10" 1280x800 till tablet) Android rounds every letter, and a line measured to the pixel
 * no longer fits its own width: «Заявки на возврат» lost its last word. A hair space at the end, which never takes
 * part in line breaking, leaves that pixel.
 */
const LINE_SLACK = Platform.OS === 'android' && PixelRatio.get() < 1.33 ? '\u200A' : null;
const ROOT_TEXT_STYLE: TextStyle = { fontSize: 15, color: colors.textPrimary };

/** Android selects actual Inter weights by family, rather than synthesizing them. */
function typographyStyle(style: StyleProp<TextStyle>, parent?: Typography) {
  const resolved: TypographyFields = {};
  readTypography(style, resolved);
  const size = resolved.fontSize ?? parent?.fontSize ?? 15;
  const weight = resolved.fontWeight ?? parent?.fontWeight ?? '400';
  const numericWeight = Number(weight === 'bold' ? 700 : weight) || 400;
  const inheritedFamily = resolved.fontFamily ?? parent?.fontFamily;
  const family = inheritedFamily && !inheritedFamily.startsWith('Inter')
    ? inheritedFamily
    : inheritedFamily && resolved.fontWeight === undefined
      ? inheritedFamily
      : numericWeight >= 700 ? 'Inter-Bold' : numericWeight >= 600 ? 'Inter-SemiBold' : numericWeight >= 500 ? 'Inter-Medium' : 'Inter';
  const lineHeight = resolved.lineHeight
    ?? (resolved.fontSize === undefined ? parent?.lineHeight : undefined)
    ?? pwaLineHeight(size);
  const typography: Typography = { fontSize: size, lineHeight, fontWeight: weight, fontFamily: family };
  return { typography, nativeStyle: nativeTextStyle(family, weight, lineHeight) };
}

export type Text = React.ElementRef<typeof NativeText>;
export const Text = React.forwardRef<Text, TextProps & { translate?: boolean }>(function Text(
  { children, style, translate: localized = false, accessibilityLabel, accessibilityHint, ...props }, ref,
) {
  const parent = React.useContext(TypographyContext);
  const { typography, nativeStyle } = typographyStyle(style, parent);
  const t = useT();
  const themedStyle = useThemedStyle([!parent && ROOT_TEXT_STYLE, style, nativeStyle]);
  const content = localized ? React.Children.map(children, child => typeof child === 'string' ? t(child) : child) : children;
  return (
    <TypographyContext.Provider value={typography}>
      <NativeText
        {...props}
        ref={ref}
        style={themedStyle}
        accessibilityLabel={accessibilityLabel ? t(accessibilityLabel) : undefined}
        accessibilityHint={accessibilityHint ? t(accessibilityHint) : undefined}
      >
        {content}
        {parent || props.numberOfLines === 1 ? null : LINE_SLACK}
      </NativeText>
    </TypographyContext.Provider>
  );
});

export type TextInput = TextInputInstance;
export const TextInput = Object.assign(React.forwardRef<TextInput, TextInputProps>(function TextInput(
  { style, placeholder, placeholderTextColor, selectionColor, keyboardAppearance, accessibilityLabel, accessibilityHint, ...props }, ref,
) {
  const t = useT();
  const { nativeStyle } = typographyStyle(style);
  const mapColor = useThemeColor();
  const mode = useThemeMode();
  const themedStyle = useThemedStyle([ROOT_TEXT_STYLE, style, nativeStyle]);
  return <NativeTextInput {...props} ref={ref} style={themedStyle} placeholderTextColor={mapColor(placeholderTextColor ?? colors.textLight)} selectionColor={mapColor(selectionColor ?? colors.primary)} keyboardAppearance={keyboardAppearance ?? mode} placeholder={placeholder ? t(placeholder) : undefined} accessibilityLabel={accessibilityLabel ? t(accessibilityLabel) : undefined} accessibilityHint={accessibilityHint ? t(accessibilityHint) : undefined} />;
}), { State: NativeTextInput.State });

/** Native confirmation dialogs read the current locale at the moment they open. */
export const Alert: Pick<typeof NativeAlert, 'alert' | 'prompt'> = {
  prompt: NativeAlert.prompt,
  alert(title, message, buttons, options) {
    const locale = useLocale.getState().locale;
    NativeAlert.alert(title ? translate(title, locale) : title, message ? translate(message, locale) : message, buttons?.map(button => ({ ...button, text: button.text ? translate(button.text, locale) : button.text })), options);
  },
};
