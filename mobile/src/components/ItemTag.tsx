import { StyleSheet, Text, View } from 'react-native';

import { fonts, stage } from '@/theme';

/** The number that ties an item on the photo to its filter below. */
export function ItemTag({ number, on }: { number: number; on: boolean }) {
  return (
    <View style={[styles.tag, on ? styles.on : styles.off]}>
      <Text style={[styles.text, { color: on ? stage.background : stage.dot }]}>{number}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
  on: { backgroundColor: stage.bracket, borderColor: stage.bracket },
  off: { backgroundColor: stage.captionBackground, borderColor: stage.dot },
  text: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18 },
});
