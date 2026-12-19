import { Pressable, StyleSheet } from 'react-native';

import { radius, usePalette } from '@/theme';

import { Icon, type IconName } from './Icon';
import { Txt } from './Txt';

type Props = { label: string; onPress: () => void; icon?: IconName; kind?: 'primary' | 'secondary' };

export function Button({ label, onPress, icon, kind = 'primary' }: Props) {
  const c = usePalette();
  const primary = kind === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: primary ? c.accent : c.surface, opacity: pressed ? 0.8 : 1 }]}>
      {icon && <Icon name={icon} size={22} color={primary ? c.onAccent : c.text} />}
      <Txt kind="label" tone={primary ? 'onAccent' : 'text'}>
        {label}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 54,
    paddingHorizontal: 20,
    borderRadius: radius.m,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
});
