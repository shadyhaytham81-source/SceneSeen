import { Text, type TextProps } from 'react-native';

import { type as styles, usePalette } from '@/theme';

type Props = TextProps & { kind?: keyof typeof styles; tone?: 'text' | 'muted' | 'onAccent' };

export function Txt({ kind = 'body', tone = 'text', style, ...rest }: Props) {
  const c = usePalette();
  return <Text {...rest} style={[styles[kind], { color: c[tone] }, style]} />;
}
