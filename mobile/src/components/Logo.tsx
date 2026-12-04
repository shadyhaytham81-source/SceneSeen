import { View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';

import { logo, useIsDark } from '@/theme';

/** Temporary logo. Replace the drawing here when the real one is ready. */
export function Logo({ size = 24 }: { size?: number }) {
  const tile = useIsDark() ? null : { backgroundColor: logo.tile, padding: size * 0.2, borderRadius: size * 0.34 };
  return (
    <View style={tile}>
      <Svg width={size} height={size} viewBox="0 0 20 20">
        <Rect x={2} y={4} width={7} height={12} rx={2} fill={logo.left} />
        <Rect x={11} y={4} width={7} height={12} rx={2} fill={logo.right} />
      </Svg>
    </View>
  );
}
