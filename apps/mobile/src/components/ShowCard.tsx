import { Link } from "expo-router";
import { StyleSheet } from "react-native";
import type { Show } from "@sceneseen/api-client";
import { Frame } from "./Frame";
import { Text } from "./Text";
import { Pressy } from "./Pressy";
import { ratio, space } from "../theme";
import { useT } from "../i18n";

export const showTitle = (s: Show, locale: string) => (locale === "ar" && s.title_ar ? s.title_ar : s.title);
/** A poster with its title; no card. */
export function ShowCard({ show, width = 140 }: { show: Show; width?: number }) {
  const { locale } = useT();
  const title = showTitle(show, locale);
  return (
    <Link href={{ pathname: "/shows/[slug]", params: { slug: show.slug } }} asChild>
      <Pressy label={`${title}${show.year ? `, ${show.year}` : ""}`} role="link" style={{ ...s.card, width }}>
        <Frame uri={show.poster_url} title={title} aspect={ratio.poster} decorative />
        <Text variant="bodyStrong" numberOfLines={2} style={s.t}>{title}</Text>
        {show.year ? <Text variant="caption">{show.year}</Text> : null}
      </Pressy>
    </Link>
  );
}
const s = StyleSheet.create({ card: { gap: 2, padding: 0 }, t: { fontSize: 15, lineHeight: 20, marginTop: space[2] } });
