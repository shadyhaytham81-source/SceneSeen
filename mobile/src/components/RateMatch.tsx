import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { Verdict } from '@/api/types';
import { copy } from '@/copy';
import { radius, usePalette } from '@/theme';

import { Txt } from './Txt';

const OPTIONS: Verdict[] = ['yes', 'mid', 'no'];

type Props = {
  value?: Verdict;
  /** Resolves to a message when the rating could not be saved. Null takes a rating back. */
  onRate: (verdict: Verdict | null) => Promise<string | null>;
  productTitle: string;
};

/** Is this suggestion a match? The answers are the training data for backend/train_matcher.py. */
export function RateMatch({ value, onRate, productTitle }: Props) {
  const c = usePalette();
  const [error, setError] = useState<string | null>(null);
  return (
    <View>
      <View style={[styles.row, { backgroundColor: c.surface }]}>
        {OPTIONS.map((option) => {
          const on = option === value;
          return (
            <Pressable
              key={option}
              accessibilityRole="button"
              accessibilityLabel={copy.rate.label(copy.rate[option], productTitle)}
              accessibilityState={{ selected: on }}
              onPress={async () => setError(await onRate(on ? null : option))}
              style={[styles.option, on && { backgroundColor: c.text }]}>
              <Txt kind="smallStrong" style={{ color: on ? c.background : c.text }}>
                {copy.rate[option]}
              </Txt>
            </Pressable>
          );
        })}
      </View>
      {error && (
        <Txt kind="small" accessibilityRole="alert" style={styles.error}>
          {error}
        </Txt>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', borderRadius: radius.m, marginTop: 10, overflow: 'hidden' },
  option: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.m },
  error: { marginTop: 6 },
});
