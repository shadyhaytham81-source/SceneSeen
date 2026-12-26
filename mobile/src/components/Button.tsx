import { StyleSheet } from 'react-native';

import { bright, usePalette } from '@/theme';

import { Icon, type IconName } from './Icon';
import { Press } from './Press';
import { Txt } from './Txt';

type Props = {
  label: string;
  onPress: () => void;
  icon?: IconName;
  /** `sun` and `rose` are the bright second choices; `quiet` is only words. */
  kind?: 'primary' | 'sun' | 'rose' | 'quiet';
  grow?: boolean;
};

export function Button({ label, onPress, icon, kind = 'primary', grow }: Props) {
  const c = usePalette();
  const fill = { primary: c.accent, sun: c.accent === bright.sun ? bright.sky : bright.sun, // in dark mode the main button is already yellow
    rose: bright.rose, quiet: 'transparent' }[kind];
  const color = kind === 'primary' ? c.onAccent : kind === 'quiet' ? c.text : bright.ink;
  const main = kind === 'primary';
  return (
    <Press onPress={onPress} style={[styles.button, main && styles.main, grow && styles.grow, { backgroundColor: fill }]}>
      {icon && <Icon name={icon} size={main ? 24 : 21} color={color} />}
      <Txt kind={main ? 'label' : 'smallStrong'} numberOfLines={1} style={{ color }}>
        {label}
      </Txt>
    </Press>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 52, paddingHorizontal: 16, borderRadius: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  main: { minHeight: 62, borderRadius: 31 },
  grow: { flex: 1 },
});
