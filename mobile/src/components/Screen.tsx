import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { copy } from '@/copy';
import { maxWidth, space, usePalette } from '@/theme';

import { IconButton } from './IconButton';
import { Txt } from './Txt';

type Props = {
  children: ReactNode;
  /** Replaces the back button, on the first screen. */
  left?: ReactNode;
  title?: string;
  right?: ReactNode;
  /** Stays visible at the bottom. */
  footer?: ReactNode;
};

export const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

export function Screen({ children, left, title, right, footer }: Props) {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: c.background, paddingTop: insets.top }}>
      <View style={[styles.column, styles.header]}>
        <View style={styles.side}>{left ?? <IconButton icon="back" label={copy.back} onPress={goBack} />}</View>
        {title && <Txt kind="label">{title}</Txt>}
        <View style={[styles.side, styles.right]}>{right}</View>
      </View>
      <ScrollView
        contentContainerStyle={[styles.column, { paddingBottom: space.xl + (footer ? 0 : insets.bottom) }]}
        showsVerticalScrollIndicator={false}>
        {children}
      </ScrollView>
      {footer && (
        <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line }}>
          <View style={[styles.column, { padding: space.m, paddingHorizontal: space.l, paddingBottom: space.m + insets.bottom }]}>
            {footer}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  column: { width: '100%', maxWidth, alignSelf: 'center' },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.s },
  side: { flex: 1, flexDirection: 'row' },
  right: { justifyContent: 'flex-end' },
});
