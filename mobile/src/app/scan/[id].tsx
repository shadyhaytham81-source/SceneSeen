import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, interpolateColor, useAnimatedStyle, useDerivedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Choice, ItemResult, Option } from '@/api/types';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { IconButton } from '@/components/IconButton';
import { current, describe, LookingFor, nameOf } from '@/components/LookingFor';
import { Message } from '@/components/Message';
import { Press } from '@/components/Press';
import { ProductTiles } from '@/components/ProductTiles';
import { Question } from '@/components/Question';
import { RateMatch } from '@/components/RateMatch';
import { ScanPhoto, ScanSpotlight } from '@/components/ScanPhoto';
import { goBack, Header, Screen } from '@/components/Screen';
import { Txt } from '@/components/Txt';
import { Waiting } from '@/components/Waiting';
import { copy } from '@/copy';
import { tick } from '@/lib/tap';
import { useStartScan } from '@/lib/useStartScan';
import { questionFor, rateMatch, refineItem, removeScan, runScan, type Scan, settle, useScans, useScansReady } from '@/state/scans';
import { bright, maxWidth, radius, space, usePalette } from '@/theme';

/** One scan, step by step: looking, what caught your eye, pick the closest one, the products. */
export default function ScanScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const scan = useScans().find((s) => s.id === id);
  const ready = useScansReady();
  if (!scan) return <Screen>{ready && <Message title={copy.scan.missing} />}</Screen>;
  return <Steps scan={scan} />;
}

function Steps({ scan }: { scan: Scan }) {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const room = Math.min(window.width, maxWidth) - 2 * space.l;
  const wide = scan.photo.width > scan.photo.height; // a wide photo gets the full width, a tall one stands beside the words
  const [picked, setPicked] = useState<string | null>(null);
  const [asked, setAsked] = useState<{ itemId: string; options: Option[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // One garment: nothing to pick.
  const itemId = picked ?? (scan.status === 'done' && scan.items.length === 1 ? scan.items[0].item.id : null);
  const result = scan.items.find((i) => i.item.id === itemId);
  const settled = Boolean(itemId && scan.settled?.includes(itemId));

  // The choices are fetched as soon as the garments are known, so they are there when one is tapped.
  const itemIds = scan.items.map((i) => i.item.id).join();
  useEffect(() => {
    if (scan.status === 'done') for (const i of itemIds.split(',').slice(0, 6)) if (i) void questionFor(scan.id, i);
  }, [scan.status, scan.id, itemIds]);

  useEffect(() => {
    if (!itemId || settled) return;
    let here = true;
    void questionFor(scan.id, itemId).then((options) => {
      if (!here) return;
      if (options.length) setAsked({ itemId, options });
      else settle(scan.id, itemId);
    });
    return () => {
      here = false;
    };
  }, [scan.id, itemId, settled]);

  const question = !settled && asked && asked.itemId === itemId ? asked.options : null;
  const step = scan.status === 'working' || (result && !settled && !question) ? 'looking' : question ? 'question' : result ? 'results' : 'pick';

  const change = async (choice: Choice, fromQuestion = false) => {
    if (!result) return;
    setProblem(null);
    setBusy(true);
    if (fromQuestion) settle(scan.id, result.item.id);
    setProblem(await refineItem(scan.id, result.item.id, choice, fromQuestion));
    setBusy(false);
  };

  const ask = useDerivedValue(() => withTiming(step === 'question' ? 1 : 0, { duration: 320 }));
  const colour = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(ask.value, [0, 1], [c.hero, c.ask]) }));

  const failed = scan.status === 'offline' || scan.status === 'unreadable' || (scan.status === 'done' && scan.items.length === 0);

  return (
    <Animated.View style={[styles.fill, { paddingTop: insets.top }, failed ? { backgroundColor: c.background } : colour]}>
      <Header
        right={
          step !== 'question' && (
            <IconButton
              icon="trash"
              label={copy.scan.remove}
              onPress={() => {
                goBack();
                removeScan(scan.id);
              }}
            />
          )
        }
      />
      {failed ? (
        <Failed scan={scan} />
      ) : step === 'question' && question && result ? (
        <View style={styles.fill}>
          <View style={[styles.column, styles.askTop]}>
            <Animated.View entering={FadeInDown.duration(320)} style={styles.askWords}>
              <Txt kind="display" accessibilityRole="header" style={styles.askTitle}>
                {copy.ask.title}
              </Txt>
            </Animated.View>
            <View style={wide ? styles.askWide : styles.askRow}>
              <View style={styles.frame}>
                <ScanSpotlight key={result.item.id} photo={scan.photo} scanId={scan.serverId} item={result.item} maxWidth={room - 24} maxHeight={window.height * 0.2} />
              </View>
              {!wide && <Txt style={styles.fill}>{copy.ask.body}</Txt>}
            </View>
          </View>
          <Question
            key={result.item.id}
            options={question}
            onPick={(type) => change({ type, colour: result.guess?.colour ?? null, pattern: result.guess?.pattern ?? null }, true)}
            onSkip={() => settle(scan.id, result.item.id)}
          />
        </View>
      ) : step === 'results' && result ? (
        <Results scan={scan} result={result} busy={busy} problem={problem} onChange={change} onPick={setPicked} />
      ) : (
        <ScrollView contentContainerStyle={styles.grow} showsVerticalScrollIndicator={false}>
          <View style={[styles.column, styles.photo]}>
            <ScanPhoto
              photo={scan.photo}
              working={step === 'looking'}
              items={scan.items.map((i) => i.item)}
              onSelect={(n) => {
                tick();
                setPicked(scan.items[n].item.id);
              }}
            />
          </View>
          {step === 'looking' ? (
            <Animated.View key="looking" entering={FadeIn.duration(250)} style={styles.looking} accessibilityLiveRegion="polite">
              <Txt kind="title">{copy.scan.working}</Txt>
            </Animated.View>
          ) : (
            <Animated.View
              key="pick"
              entering={FadeInDown.springify().damping(19)}
              style={[styles.panel, { backgroundColor: c.background, paddingBottom: insets.bottom + space.l }]}>
              <View style={[styles.column, styles.rows]}>
                <Txt kind="title" accessibilityRole="header">
                  {copy.scan.pick}
                </Txt>
                {scan.items.map((i, n) => (
                  <Press
                    key={i.item.id}
                    onPress={() => {
                      tick();
                      setPicked(i.item.id);
                    }}
                    to={0.98}
                    style={[styles.row, { backgroundColor: c.surface }]}>
                    <View style={[styles.number, { backgroundColor: c.accent }]}>
                      <Txt kind="smallStrong" tone="onAccent">
                        {n + 1}
                      </Txt>
                    </View>
                    <Txt kind="label" style={styles.fill}>
                      {nameOf(i)}
                    </Txt>
                    <Icon name="next" color={c.text} size={22} />
                  </Press>
                ))}
              </View>
            </Animated.View>
          )}
        </ScrollView>
      )}
    </Animated.View>
  );
}

type ResultsProps = {
  scan: Scan;
  result: ItemResult;
  busy: boolean;
  problem: string | null;
  onChange: (choice: Choice) => void;
  onPick: (itemId: string) => void;
};

function Results({ scan, result, busy, problem, onChange, onPick }: ResultsProps) {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const room = Math.min(window.width, maxWidth) - 2 * space.l;
  const { start, notice } = useStartScan(true);
  const [rating, setRating] = useState(false);
  const now = current(result);
  const others = scan.items.filter((i) => i.item.id !== result.item.id);

  return (
    <ScrollView contentContainerStyle={styles.grow} showsVerticalScrollIndicator={false}>
      <View style={[styles.column, styles.top]}>
        <ScanSpotlight
          key={`photo-${result.item.id}`}
          photo={scan.photo}
          scanId={scan.serverId}
          item={result.item}
          maxWidth={room}
          maxHeight={window.height * 0.26}
        />
        <LookingFor key={`tag-${result.item.id}`} result={result} editable={Boolean(scan.serverId) && !busy} onChange={onChange} />
      </View>
      <View style={[styles.sheet, { backgroundColor: c.background, paddingBottom: insets.bottom + space.xl }]}>
        <View style={[styles.column, styles.gap]}>
          {problem && (
            <Txt accessibilityRole="alert" style={styles.note}>
              {problem}
            </Txt>
          )}
          {!busy && (result.other_colours || result.other_patterns) && (
            <Txt style={styles.note}>
              {(result.other_colours && result.other_patterns ? copy.look.otherBoth : result.other_colours ? copy.look.otherColours : copy.look.otherPatterns)(describe(now))}
            </Txt>
          )}
          {busy ? (
            <Waiting />
          ) : result.matches.length > 0 ? (
            <>
              {rating && <Txt style={styles.note}>{copy.rate.question}</Txt>}
              <ProductTiles
                key={result.matches[0].id}
                items={result.matches.map((m) => ({
                  product: m.product,
                  matchId: m.id,
                  badge: m.label === 'Exact' ? copy.scan.exact : undefined,
                  below: rating && (
                    <RateMatch
                      productTitle={m.product.title}
                      value={scan.ratings?.[m.id] ?? undefined}
                      onRate={(verdict) => rateMatch(scan.id, result.item.id, m, verdict)}
                    />
                  ),
                }))}
              />
              <Button kind="quiet" icon="star" label={rating ? copy.rate.done : copy.rate.open} onPress={() => setRating(!rating)} />
            </>
          ) : (
            <Message title={copy.scan.noMatchTitle} body={others.length ? `${copy.scan.noMatchBody} ${copy.scan.noMatchOther}` : copy.scan.noMatchBody}>
              <Button icon="camera" label={copy.scan.again} onPress={() => start('camera')} />
              {notice && <Txt accessibilityRole="alert">{notice}</Txt>}
            </Message>
          )}
          {others.length > 0 && !busy && (
            <View style={styles.others}>
              <Txt kind="heading" style={styles.note}>
                {copy.scan.others}
              </Txt>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
                {others.map((i) => (
                  <Press key={i.item.id} onPress={() => onPick(i.item.id)} style={[styles.other, { backgroundColor: c.surface }]}>
                    <Txt kind="smallStrong">{nameOf(i)}</Txt>
                  </Press>
                ))}
              </ScrollView>
            </View>
          )}
        </View>
      </View>
    </ScrollView>
  );
}

function Failed({ scan }: { scan: Scan }) {
  const { start, notice } = useStartScan(true);
  const offline = scan.status === 'offline';
  const [title, body] = offline
    ? [copy.scan.failedTitle, copy.scan.offline]
    : scan.status === 'unreadable'
      ? [copy.scan.failedTitle, copy.scan.unreadable]
      : [copy.scan.nothingTitle, copy.scan.nothingBody];
  return (
    <ScrollView contentContainerStyle={styles.column}>
      <Message person title={title} body={body}>
        {offline ? (
          <Button label={copy.scan.retry} onPress={() => runScan(scan.id)} />
        ) : (
          <Button icon="camera" label={copy.scan.again} onPress={() => start('camera')} />
        )}
        {notice && <Txt accessibilityRole="alert">{notice}</Txt>}
      </Message>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flexGrow: 1 },
  column: { width: '100%', maxWidth, alignSelf: 'center' },
  photo: { paddingTop: space.s, paddingBottom: space.l },
  looking: { alignItems: 'center', padding: space.l },
  panel: { flexGrow: 1, borderTopLeftRadius: radius.l, borderTopRightRadius: radius.l, paddingTop: space.l },
  rows: { paddingHorizontal: space.l, gap: space.s },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 60, paddingHorizontal: 14, borderRadius: radius.m },
  number: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  askTop: { paddingHorizontal: space.l, gap: space.l },
  askWords: { gap: space.s },
  askRow: { flexDirection: 'row', alignItems: 'center', gap: space.l },
  askWide: { alignItems: 'center', paddingTop: space.s },
  askTitle: { fontSize: 42, lineHeight: 44, letterSpacing: -1.8 },
  frame: { padding: 4, borderRadius: radius.m + 4, backgroundColor: bright.white, transform: [{ rotate: '-1.5deg' }] },
  top: { alignItems: 'center', gap: space.m, paddingHorizontal: space.l, paddingBottom: space.l },
  sheet: { flexGrow: 1, borderTopLeftRadius: radius.l, borderTopRightRadius: radius.l, paddingTop: space.m },
  gap: { gap: space.m },
  note: { paddingHorizontal: space.l },
  others: { gap: space.m, paddingTop: space.m },
  strip: { paddingHorizontal: space.l, gap: space.s },
  other: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 24 },
});
