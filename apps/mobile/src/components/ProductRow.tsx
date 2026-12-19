import type { ReactNode } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import type { Label, Product } from "@sceneseen/api-client";
import { ProductCard } from "./ProductCard";
import { space } from "../theme";

export const chunk = <T,>(a: T[], n: number): T[][] => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** Horizontal rail of products (windowed). */
export function ProductRow({ items, label, episodeId, width = 150 }: { items: Product[]; label?: Label; episodeId?: string; width?: number }) {
  return <FlatList horizontal data={items} keyExtractor={(p) => p.id} showsHorizontalScrollIndicator={false} contentContainerStyle={s.row} initialNumToRender={4} windowSize={5}
    renderItem={({ item }) => <ProductCard product={item} label={label} episodeId={episodeId} width={width} />} />;
}
const PairRow = ({ children }: { children: ReactNode }) => <View style={s.pair}>{children}</View>;
/** Two-column grid built with plain views so it can live inside a ScrollView. Each item may carry its own label. */
export function ProductGrid({ items, label, labels, episodeId }: { items: Product[]; label?: Label; labels?: Record<string, Label>; episodeId?: string }) {
  return (
    <>{chunk(items, 2).map((pair, i) => (
      <PairRow key={i}>{pair.map((p) => <ProductCard key={p.id} product={p} label={labels?.[p.id] ?? label} episodeId={episodeId} width="47.5%" />)}</PairRow>
    ))}</>
  );
}
const s = StyleSheet.create({ row: { paddingHorizontal: space[4], gap: space[4] }, pair: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: space[4], marginBottom: space[4] } });
