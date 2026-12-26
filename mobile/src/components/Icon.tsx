import Svg, { Path } from 'react-native-svg';

const paths = {
  back: 'M15 5l-7 7 7 7',
  bookmark: 'M7 4h10v16l-5-3.6L7 20z',
  camera: 'M4 8h3.5L9 5.5h6L16.5 8H20v11H4zM12 16.5a3.3 3.3 0 1 0 0-6.6 3.3 3.3 0 0 0 0 6.6z',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15.5 9.5h.01',
  external: 'M8 16L17 7M9.5 7H17v7.5',
  trash: 'M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7',
  chevron: 'M7 10l5 5 5-5',
  video: 'M4 7h11v10H4zM15 10.5l5-3v9l-5-3',
  next: 'M10 6l6 6-6 6',
  star: 'M12 4.5l2.3 4.8 5.2.7-3.8 3.7.9 5.3-4.6-2.5L7.4 19l.9-5.3L4.5 10l5.2-.7z',
  check: 'M5 12.5l4.5 4.5L19 7',
};

export type IconName = keyof typeof paths;

export function Icon({ name, color, size = 24, filled = false }: { name: IconName; color: string; size?: number; filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? color : 'none'}>
      <Path d={paths[name]} stroke={color} strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
