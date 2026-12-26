import { Text, type TextProps } from 'react-native';

import { bright, type as styles, usePalette } from '@/theme';

type Props = TextProps & {
  kind?: keyof typeof styles;
  /** `ink`: on a bright tile, which stays bright in dark mode. */
  tone?: 'text' | 'muted' | 'onAccent' | 'ink';
};

export function Txt({ kind = 'body', tone = 'text', style, ...rest }: Props) {
  const c = usePalette();
  return <Text {...rest} style={[styles[kind], { color: tone === 'ink' ? bright.ink : c[tone] }, style]} />;
}
