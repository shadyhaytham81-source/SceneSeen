import { StyleSheet, Text, View } from 'react-native';

import { stage, type } from '@/theme';

/** A line of text set like a TV subtitle: in the black bar under a photo, or over it. */
export function Subtitle({ children, overlay }: { children: string; overlay?: boolean }) {
  return (
    <View style={overlay ? styles.overlay : styles.bar} accessibilityLiveRegion="polite">
      <Text style={styles.text}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { minHeight: 60, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  overlay: { position: 'absolute', left: 16, right: 16, bottom: 18, alignItems: 'center', pointerEvents: 'none' },
  text: {
    ...type.caption,
    color: stage.captionText,
    backgroundColor: stage.captionBackground,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 4,
    overflow: 'hidden',
    textAlign: 'center',
  },
});
