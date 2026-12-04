import type { ReactNode } from 'react';
import { View } from 'react-native';

import { space } from '@/theme';

import { Txt } from './Txt';

/** Empty and error states: what happened, what to do next. */
export function Message({ title, body, children }: { title: string; body?: string; children?: ReactNode }) {
  return (
    <View style={{ padding: space.l, paddingTop: space.xl, gap: space.s }}>
      <Txt kind="heading">{title}</Txt>
      {body && <Txt tone="muted">{body}</Txt>}
      {children && <View style={{ marginTop: space.m, gap: space.m }}>{children}</View>}
    </View>
  );
}
