import { View } from 'react-native';

import { Button } from '@/components/Button';
import { Message } from '@/components/Message';
import { ProductCard, ProductGrid } from '@/components/ProductCard';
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
    <Screen title={copy.saved.title}>
      {saved.length === 0 ? (
        <Message title={copy.saved.emptyTitle} body={copy.saved.emptyBody}>
          <Button icon="camera" label={copy.saved.scan} onPress={() => start('camera')} />
          {notice && <Txt accessibilityRole="alert">{notice}</Txt>}
        </Message>
      ) : (
        <View style={{ paddingTop: space.m }}>
          <ProductGrid>
            {saved.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </ProductGrid>
        </View>
      )}
    </Screen>
  );
}
