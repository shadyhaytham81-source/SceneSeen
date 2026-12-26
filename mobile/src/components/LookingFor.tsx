import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Choice, ItemResult } from '@/api/types';
import { copy } from '@/copy';
import { tick } from '@/lib/tap';
import { bright, maxWidth, radius, space, swatches, usePalette } from '@/theme';

import { Button } from './Button';
import { Icon } from './Icon';
import { Press } from './Press';
import { Swatch } from './Swatch';
import { Txt } from './Txt';

const typeName = (t: string | null) => (t ? (copy.types[t] ?? t.replace(/_/g, ' ')) : '');

/** What the search is using now: the viewer's choice, else the detector's guess. */
export function current(result: ItemResult): Choice {
  if (result.chosen) return result.chosen;
  return { type: result.guess?.types[0] ?? result.item.category, colour: result.guess?.colour ?? null, pattern: result.guess?.pattern ?? null };
}

const lower = (word: string) => word.charAt(0).toLowerCase() + word.slice(1);

/** "Striped blue shirt" */
export function describe({ type, colour, pattern }: Choice): string {
  const words = [pattern && (copy.patterns[pattern] ?? pattern), colour && (copy.colours[colour] ?? colour), typeName(type)].filter((w): w is string => Boolean(w));
  return words.map((w, n) => (n ? lower(w) : w)).join(' ');
}

/** What a garment is called in a list: the viewer's words, else the detector's ("Blue shirt") with the pattern in front. */
export function nameOf(result: ItemResult): string {
  if (result.chosen) return describe(current(result));
  const label = result.item.label ?? typeName(result.item.category);
  const pattern = result.guess?.pattern;
  return pattern ? `${copy.patterns[pattern] ?? pattern} ${lower(label)}` : label;
}

/** Every type, by group: the group of the garment comes first. */
function groupsFor(type: string | null) {
  const listed = new Set(copy.typeGroups.flatMap((g) => g.types));
  const rest = Object.keys(copy.types).filter((t) => !listed.has(t));
  const all = rest.length ? [...copy.typeGroups, { name: copy.otherTypes, types: rest }] : copy.typeGroups;
  return [...all].sort((a, b) => Number(b.types.includes(type ?? '')) - Number(a.types.includes(type ?? '')));
}

type Props = {
  result: ItemResult;
  /** False for scans made before tap to fix: the guess is shown but can't be changed. */
  editable: boolean;
  onChange: (choice: Choice) => void;
};

/** The tag that says what is being looked for. Tap it to change the type, the colour and the pattern together. */
export function LookingFor({ result, editable, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const now = current(result);
  const name = describe(now);
  return (
    <>
      <Press disabled={!editable} accessibilityLabel={copy.look.change(name)} onPress={() => setOpen(true)} style={styles.tag}>
        {now.colour && <Swatch colour={now.colour} />}
        {now.pattern && <Swatch pattern={now.pattern} />}
        <Txt kind="label" tone="ink" numberOfLines={1} style={styles.shrink}>
          {name}
        </Txt>
        {editable && <Icon name="chevron" size={20} color={bright.ink} />}
      </Press>
      {open && (
        <Sheet
          result={result}
          onClose={() => setOpen(false)}
          onApply={(choice) => {
            setOpen(false);
            if (choice.type !== now.type || choice.colour !== now.colour || (choice.pattern ?? null) !== (now.pattern ?? null)) onChange(choice);
          }}
        />
      )}
    </>
  );
}

function Sheet({ result, onClose, onApply }: { result: ItemResult; onClose: () => void; onApply: (choice: Choice) => void }) {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const [choice, setChoice] = useState(() => current(result));
  const likely = [...new Set([choice.type, ...(result.guess?.types ?? [])])].filter((t): t is string => Boolean(t && copy.types[t])).slice(0, 5);
  const [near] = useState(likely); // the short list does not jump around while choosing
  const [all, setAll] = useState(false);
  const [groups] = useState(() => groupsFor(choice.type));
  const short = choice.type && !near.includes(choice.type) ? [choice.type, ...near] : near;
  const pick = (change: Partial<Choice>) => {
    tick();
    setChoice({ ...choice, ...change });
  };

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut} style={styles.shade}>
        <Pressable accessibilityRole="button" accessibilityLabel={copy.look.close} style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>
      <View style={styles.bottom} pointerEvents="box-none">
        <Animated.View entering={SlideInDown.springify().damping(21).stiffness(190)} style={[styles.sheet, { backgroundColor: c.background }]}>
          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            <Txt kind="title" accessibilityRole="header">
              {copy.look.title}
            </Txt>
            <Txt kind="heading" style={styles.section}>
              {copy.look.type}
            </Txt>
            {all ? (
              groups.map((g, n) => (
                <Animated.View key={g.name} entering={FadeIn.delay(40 * Math.min(n, 4)).duration(200)} style={n > 0 && styles.group}>
                  <Txt kind="smallStrong" style={styles.groupName}>
                    {g.name}
                  </Txt>
                  <View style={styles.chips}>
                    {g.types.map((t) => (
                      <Chip
                        key={t}
                        label={typeName(t)}
                        on={t === choice.type}
                        onPress={() => {
                          pick({ type: t });
                          setAll(false); // back to the short list, so colour and pattern are in reach again
                        }}
                      />
                    ))}
                  </View>
                </Animated.View>
              ))
            ) : (
              <View style={styles.chips}>
                {short.map((t) => (
                  <Chip key={t} label={typeName(t)} on={t === choice.type} onPress={() => pick({ type: t })} />
                ))}
                <Chip label={copy.look.allTypes} onPress={() => setAll(true)} more />
              </View>
            )}
            <Txt kind="heading" style={styles.section}>
              {copy.look.colour}
            </Txt>
            <View style={styles.chips}>
              <Chip label={copy.look.anyColour} on={choice.colour === null} onPress={() => pick({ colour: null })} />
              {Object.keys(swatches).map((k) => (
                <Chip key={k} label={copy.colours[k]} swatch={<Swatch colour={k} />} on={k === choice.colour} onPress={() => pick({ colour: k })} />
              ))}
            </View>
            <Txt kind="heading" style={styles.section}>
              {copy.look.pattern}
            </Txt>
            <View style={styles.chips}>
              <Chip label={copy.look.anyPattern} on={!choice.pattern} onPress={() => pick({ pattern: null })} />
              {Object.keys(copy.patterns).map((k) => (
                <Chip key={k} label={copy.patterns[k]} swatch={<Swatch pattern={k} />} on={k === choice.pattern} onPress={() => pick({ pattern: k })} />
              ))}
            </View>
          </ScrollView>
          <View style={{ padding: space.l, paddingTop: space.m, paddingBottom: insets.bottom + space.l }}>
            <Button label={copy.look.apply} onPress={() => onApply(choice)} />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

function Chip({ label, on, onPress, swatch, more }: { label: string; on?: boolean; onPress: () => void; swatch?: React.ReactNode; more?: boolean }) {
  const c = usePalette();
  return (
    <Press accessibilityState={{ selected: Boolean(on) }} onPress={onPress} to={0.93} style={[styles.chip, { backgroundColor: on ? bright.sun : more ? 'transparent' : c.surface, borderColor: on ? bright.sun : more ? c.text : c.surface }]}>
      {swatch}
      <Txt kind="smallStrong" tone={on ? 'ink' : 'text'}>
        {label}
      </Txt>
    </Press>
  );
}

const styles = StyleSheet.create({
  tag: { height: 50, borderRadius: 25, backgroundColor: bright.white, flexDirection: 'row', alignItems: 'center', gap: 9, paddingLeft: 14, paddingRight: 14, flexShrink: 1 },
  shrink: { flexShrink: 1 },
  shade: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(12, 19, 48, 0.5)' },
  bottom: { flex: 1, justifyContent: 'flex-end' },
  sheet: { width: '100%', maxWidth, maxHeight: '86%', alignSelf: 'center', borderTopLeftRadius: 32, borderTopRightRadius: 32, overflow: 'hidden' },
  body: { padding: space.l, paddingBottom: 0 },
  section: { marginTop: space.l, marginBottom: space.m },
  group: { marginTop: space.l },
  groupName: { marginBottom: space.s },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  chip: { minHeight: 44, borderRadius: radius.m, borderWidth: 1.5, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
});
