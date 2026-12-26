import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { copy } from '@/copy';
import { maxWidth, space, usePalette } from '@/theme';

import { IconButton } from './IconButton';

type Props = {
  children: ReactNode;
  right?: ReactNode;
  /** Behind the header and, unless `body` is set, behind everything. */
  top?: string;
};

export const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

export function Header({ left, right }: { left?: ReactNode; right?: ReactNode }) {
  return (
    <View style={[styles.column, styles.header]}>
      {left ?? <IconButton icon="back" label={copy.back} onPress={goBack} />}
      <View style={styles.right}>{right}</View>
    </View>
  );
}

export function Screen({ children, right, top }: Props) {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: top ?? c.background, paddingTop: insets.top }}>
      <Header right={right} />
      <ScrollView
        contentContainerStyle={[styles.column, { flexGrow: 1, paddingBottom: space.xl + insets.bottom }]}
        showsVerticalScrollIndicator={false}>
        {children}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  column: { width: '100%', maxWidth, alignSelf: 'center' },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.s },
  right: { flexDirection: 'row', alignItems: 'center' },
});
