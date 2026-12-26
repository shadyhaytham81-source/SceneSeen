import { View } from 'react-native';

import { bright, usePalette } from '@/theme';

import { Icon, type IconName } from './Icon';
import { Press } from './Press';

type Props = {
  icon: IconName;
  label: string;
  onPress: () => void;
  selected?: boolean;
  /** On a bright tile or a coloured page: a white disc behind it. */
  plate?: boolean;
};

export function IconButton({ icon, label, onPress, selected, plate }: Props) {
  const c = usePalette();
  return (
    <Press
      accessibilityLabel={label}
      accessibilityState={{ selected: Boolean(selected) }}
      onPress={onPress}
      to={0.86}
      style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
      <View style={plate && { padding: 8, borderRadius: 18, backgroundColor: bright.white }}>
        <Icon name={icon} size={plate ? 19 : 25} color={plate ? bright.ink : c.text} filled={selected} />
      </View>
    </Press>
  );
}
