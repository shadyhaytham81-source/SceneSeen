import { Pressable, View } from 'react-native';

import { usePalette } from '@/theme';

import { Icon, type IconName } from './Icon';

type Props = { icon: IconName; label: string; onPress: () => void; selected?: boolean; plate?: boolean };

/** `plate` adds a background, for buttons that sit on a photo. */
export function IconButton({ icon, label, onPress, selected, plate }: Props) {
  const c = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.6 : 1,
      })}>
      <View style={plate && { padding: 8, borderRadius: 17, backgroundColor: c.background }}>
        <Icon name={icon} size={plate ? 18 : 24} color={selected ? c.accent : c.text} filled={selected} />
      </View>
    </Pressable>
  );
}
