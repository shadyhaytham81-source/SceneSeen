import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { bright, swatches } from '@/theme';

const ink = bright.ink;

/** Small drawings of the patterns in the backend's clip_pattern.py, 22 x 22. */
const drawings: Record<string, React.ReactNode> = {
  plain: null,
  striped: [2, 8, 14, 20].map((y) => <Rect key={y} x={0} y={y - 1.5} width={22} height={3} fill={ink} />),
  checked: [4, 14].flatMap((n) => [
    <Rect key={`h${n}`} x={0} y={n} width={22} height={4} fill={ink} opacity={0.55} />,
    <Rect key={`v${n}`} x={n} y={0} width={4} height={22} fill={ink} opacity={0.55} />,
  ]),
  polka_dot: [[5, 5], [16, 5], [11, 11], [5, 17], [16, 17]].map(([x, y]) => <Circle key={`${x}-${y}`} cx={x} cy={y} r={2.3} fill={ink} />),
  floral: (
    <>
      {[[11, 6.4], [15.4, 9.6], [13.7, 14.7], [8.3, 14.7], [6.6, 9.6]].map(([x, y]) => <Circle key={`${x}-${y}`} cx={x} cy={y} r={3.2} fill="#E8638F" />)}
      <Circle cx={11} cy={11} r={2.4} fill="#F2C230" />
    </>
  ),
  animal_print: (
    <>
      <Rect x={0} y={0} width={22} height={22} fill="#E3B677" />
      <Path d="M4 6c1.500-2 4-2 5-.5M13 4.500c2-1 4 0 4.500 1.500M5 13c-.5 2 1 4 3 3.500M12 11c1.500-1.500 4-1 4.500 1M12.500 17.500c1.500 1 3.500.5 4-1" stroke="#4A2C12" strokeWidth={2.4} strokeLinecap="round" fill="none" />
    </>
  ),
  camo: (
    <>
      <Rect x={0} y={0} width={22} height={22} fill="#A9A777" />
      <Path d="M0 4c4-3 8 1 7 4s-5 2-7 3zM12 0c6 0 10 3 10 7-4 2-6-1-8-2s-3-3-2-5zM6 15c3-3 8-1 9 2s-2 5-5 5-6-4-4-7z" fill="#4F6138" />
      <Path d="M16 11c3-1 6 1 6 4s-4 2-6 0-2-3 0-4z" fill="#5C4327" />
    </>
  ),
  graphic: <Path d="M11 4.500l1.900 4.200 4.600.5-3.400 3.100.9 4.500-4-2.300-4 2.300.9-4.500-3.400-3.100 4.600-.5z" fill={ink} />,
};

/** The round sample of a colour, or of a pattern. */
export function Swatch({ colour, pattern }: { colour?: string; pattern?: string }) {
  return (
    <View style={[styles.dot, { backgroundColor: colour ? swatches[colour] : bright.white }]}>
      {pattern && (
        <Svg width={22} height={22}>
          {drawings[pattern]}
        </Svg>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, borderColor: 'rgba(19, 32, 74, 0.18)', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
});
