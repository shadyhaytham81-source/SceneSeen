import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { Message } from '@/components/Message';
import { ProductTiles } from '@/components/ProductTiles';
import { Screen } from '@/components/Screen';
import { Txt } from '@/components/Txt';
import { copy } from '@/copy';
import { useStartScan } from '@/lib/useStartScan';
import { useSaved } from '@/state/saved';
import { space } from '@/theme';

export default function Saved() {
  const saved = useSaved();
  const { start, notice } = useStartScan();
  return (
    <Screen>
      {saved.length === 0 ? (
        <Message person title={copy.saved.emptyTitle} body={copy.saved.emptyBody}>
          <Button icon="camera" label={copy.home.camera} onPress={() => start('camera')} />
          {notice && <Txt accessibilityRole="alert">{notice}</Txt>}
        </Message>
      ) : (
        <View style={styles.list}>
          <Txt kind="title" accessibilityRole="header" style={styles.title}>
            {copy.saved.title}
          </Txt>
          <ProductTiles items={saved.map((product) => ({ product }))} />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({ list: { gap: space.l }, title: { paddingHorizontal: space.l } });
