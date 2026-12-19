import { useEffect, useRef } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import { objectLabel, type SceneObject } from "@sceneseen/api-client";
import { Frame } from "../../components/Frame";
import { Pressy } from "../../components/Pressy";
import { Text } from "../../components/Text";
import { useT } from "../../i18n";
import { color, space } from "../../theme";

/** Several objects in one scene: a horizontal selector of their crops. Selected = gold ring. Selection ticks (haptic) only on change. */
export function ObjectSelector({ objects, selected, onSelect }: { objects: SceneObject[]; selected: string; onSelect: (id: string) => void }) {
  const { locale } = useT();
  const list = useRef<FlatList<SceneObject>>(null);
  // A selection made elsewhere (a tapped hotspot, a new "Your selection") scrolls into view.
  useEffect(() => {
    const index = objects.findIndex((o) => o.instance_id === selected);
    if (index > 0) list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true });
  }, [selected, objects]);
  return (
    <FlatList ref={list} onScrollToIndexFailed={() => {}} getItemLayout={(_d, index) => ({ length: 76 + space[3], offset: (76 + space[3]) * index, index })} horizontal data={objects} keyExtractor={(o) => o.instance_id} showsHorizontalScrollIndicator={false} contentContainerStyle={s.rail} accessibilityRole="radiogroup"
      renderItem={({ item: o }) => {
        const on = o.instance_id === selected;
        return (
          <Pressy label={objectLabel(o.label, locale)} role="radio" selected={on} haptic={!on} onPress={() => { if (!on) onSelect(o.instance_id); }} style={s.item}>
            <View style={[s.ring, on && s.ringOn]}><Frame uri={o.crop_url} title={o.label} aspect={1} width={44} decorative round={10} /></View>
            <Text variant="label" numberOfLines={2} tone={on ? color.text : color.muted} style={s.l}>{objectLabel(o.label, locale)}</Text>
          </Pressy>
        );
      }} />
  );
}
const s = StyleSheet.create({
  rail: { gap: space[3] },
  item: { alignItems: "center", gap: 4, width: 76, minHeight: 44 },
  ring: { padding: 2, borderRadius: 14, borderWidth: 2, borderColor: "transparent" }, ringOn: { borderColor: color.gold },
  l: { fontSize: 11, lineHeight: 14, textAlign: "center" },
});
