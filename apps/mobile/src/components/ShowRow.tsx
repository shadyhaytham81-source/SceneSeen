import { FlatList, StyleSheet } from "react-native";
import type { Show } from "@sceneseen/api-client";
import { ShowCard } from "./ShowCard";
import { space } from "../theme";

export function ShowRow({ items, width = 132 }: { items: Show[]; width?: number }) {
  return <FlatList horizontal data={items} keyExtractor={(s) => s.id} showsHorizontalScrollIndicator={false} contentContainerStyle={s.row} initialNumToRender={4} windowSize={5} renderItem={({ item }) => <ShowCard show={item} width={width} />} />;
}
const s = StyleSheet.create({ row: { paddingHorizontal: space[4], gap: space[4] } });
