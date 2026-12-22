import { Text, type TextProps, type TextStyle } from 'react-native';
import { useColors } from '@/settings';
import { fonts } from '@/theme';

const variants = {
  amount: { ...fonts.bold, fontSize: 46, lineHeight: 54, letterSpacing: -1.2 },
  title: { ...fonts.medium, fontSize: 17, lineHeight: 22 },
  body: { ...fonts.regular, fontSize: 16, lineHeight: 21 },
  strong: { ...fonts.medium, fontSize: 16, lineHeight: 21 },
  small: { ...fonts.regular, fontSize: 14, lineHeight: 18 },
  smallStrong: { ...fonts.medium, fontSize: 14, lineHeight: 18 },
  tab: { ...fonts.medium, fontSize: 11, lineHeight: 14 },
} satisfies Record<string, TextStyle>;

export function T({ variant = 'body', soft, color, style, ...props }: TextProps & {
  variant?: keyof typeof variants;
  soft?: boolean;
  color?: string;
}) {
  const colors = useColors();
  return (
    <Text
      maxFontSizeMultiplier={1.3}
      {...props}
      style={[variants[variant], { color: color ?? (soft ? colors.soft : colors.text) }, style]}
    />
  );
}
