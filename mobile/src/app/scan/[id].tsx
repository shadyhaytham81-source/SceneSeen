import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { ItemTag } from '@/components/ItemTag';
import { Message } from '@/components/Message';
import { ProductCard, ProductGrid } from '@/components/ProductCard';
import { goBack, Screen } from '@/components/Screen';
import { RateMatch } from '@/components/RateMatch';
import { ScanPhoto } from '@/components/ScanPhoto';
import { Txt } from '@/components/Txt';
import { copy } from '@/copy';
import { useStartScan } from '@/lib/useStartScan';
import { rateMatch, removeScan, runScan, useScans, useScansReady } from '@/state/scans';
import { space, usePalette } from '@/theme';

export default function ScanResults() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const scan = useScans().find((s) => s.id === id);
  const ready = useScansReady();
  const { start, notice } = useStartScan(true);
  const [selected, setSelected] = useState(0);

  if (!scan) return <Screen>{ready && <Message title={copy.scan.missing} />}</Screen>;

  const result = scan.items[selected];
  const label = result && (result.item.label ?? result.item.category);
  const subtitle = result?.matches.length ? copy.scan.similarTo(label ?? '') : label;

  const scanAgain = (
    <>
      <Button icon="camera" label={copy.scan.again} onPress={() => start('camera')} />
      {notice && <Txt accessibilityRole="alert">{notice}</Txt>}
    </>
  );

  return (
    <Screen
      right={
        <IconButton
          icon="trash"
          label={copy.scan.remove}
          onPress={() => {
            goBack();
            removeScan(scan.id);
          }}
        />
      }>
      <ScanPhoto
        photo={scan.photo}
        working={scan.status === 'working'}
        subtitle={scan.status === 'working' ? copy.scan.working : subtitle}
        items={scan.items.map((i) => i.item)}
        selected={selected}
        onSelect={setSelected}
      />

      {scan.items.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {scan.items.map((i, n) => (
            <Chip key={i.item.id} number={n + 1} label={i.item.label ?? i.item.category} on={n === selected} onPress={() => setSelected(n)} />
          ))}
        </ScrollView>
      )}

      {result && result.matches.length > 0 && (
        <View style={styles.results}>
          <Txt kind="small" tone="muted" style={styles.question}>
            {copy.rate.question}
          </Txt>
          <ProductGrid>
            {result.matches.map((m) => (
              <ProductCard key={m.id} product={m.product} matchId={m.id} badge={m.label === 'Exact' ? copy.scan.exact : undefined}>
                <RateMatch
                  productTitle={m.product.title}
                  value={scan.ratings?.[m.id] ?? undefined}
                  onRate={(verdict) => rateMatch(scan.id, result.item.id, m, verdict)}
                />
              </ProductCard>
            ))}
          </ProductGrid>
        </View>
      )}
      {result && result.matches.length === 0 && (
        <Message
          title={copy.scan.noMatchTitle}
          body={scan.items.length > 1 ? `${copy.scan.noMatchBody} ${copy.scan.noMatchOther}` : copy.scan.noMatchBody}>
          {scanAgain}
        </Message>
      )}
      {scan.status === 'done' && !result && (
        <Message title={copy.scan.nothingTitle} body={copy.scan.nothingBody}>
          {scanAgain}
        </Message>
      )}
      {scan.status === 'offline' && (
        <Message title={copy.scan.failedTitle} body={copy.scan.offline}>
          <Button label={copy.scan.retry} onPress={() => runScan(scan.id)} />
        </Message>
      )}
      {scan.status === 'unreadable' && (
        <Message title={copy.scan.failedTitle} body={copy.scan.unreadable}>
          {scanAgain}
        </Message>
      )}
    </Screen>
  );
}

function Chip({ number, label, on, onPress }: { number: number; label: string; on: boolean; onPress: () => void }) {
  const c = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={[styles.chip, { backgroundColor: on ? c.text : c.surface }]}>
      <ItemTag number={number} on={on} />
      <Txt kind="smallStrong" style={{ color: on ? c.background : c.text }}>
        {label}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chips: { paddingHorizontal: space.l, paddingTop: space.m, gap: space.s },
  chip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 9, paddingRight: 16, borderRadius: 22 },
  results: { paddingTop: space.m, gap: space.m },
  question: { paddingHorizontal: space.l },
});
