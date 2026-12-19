import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { ApiError } from "@sceneseen/api-client";
import { Text } from "./Text";
import { Button } from "./Button";
import { Icon, type IconName } from "./Icon";
import { Skeleton } from "./Skeleton";
import { color, radius, space } from "../theme";
import { useT } from "../i18n";
import type { QueryResult } from "../lib/cache";

/** A calm card for empty / error / offline. Never apologetic, always with a next step. */
export function StateCard({ icon = "film", title, body, action, onAction }: { icon?: IconName; title: string; body?: string; action?: string; onAction?: () => void }) {
  return (
    <View style={s.card} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Icon name={icon} size={28} tone={color.muted} />
      <Text variant="heading" style={s.c}>{title}</Text>
      {body ? <Text variant="caption" style={s.c}>{body}</Text> : null}
      {action && onAction ? <Button title={action} kind="secondary" onPress={onAction} /> : null}
    </View>
  );
}
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useT();
  const e = error instanceof ApiError ? error : null;
  if (e?.status === 0) return <StateCard icon="wifi-off" title={t("state.offline")} body={t("state.offlineBody")} action={t("common.retry")} onAction={onRetry} />;
  if (e?.status === 404) return <StateCard icon="search" title={t("state.notFound")} body={e.message || t("state.notFoundBody")} />;
  return <StateCard icon="alert-triangle" title={t("state.error")} body={e?.message} action={t("common.retry")} onAction={onRetry} />;
}
export function ListSkeleton({ rows = 3, ratio = 16 / 9 }: { rows?: number; ratio?: number }) {
  const { t } = useT();
  return (
    <View style={s.skel} accessible accessibilityLabel={t("common.loading")} accessibilityRole="progressbar">
      {Array.from({ length: rows }, (_, i) => (<View key={i} style={{ gap: space[2] }}><Skeleton height={undefined} style={{ aspectRatio: ratio, width: "100%" }} /><Skeleton width="60%" /></View>))}
    </View>
  );
}
/** Loading -> skeleton, error -> ErrorState, data -> render. */
export function Async<T>({ q, children, skeleton }: { q: QueryResult<T>; children: (data: T) => ReactNode; skeleton?: ReactNode }) {
  if (q.data !== undefined) return <>{children(q.data)}</>;
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return <>{skeleton ?? <ListSkeleton />}</>;
}
const s = StyleSheet.create({
  card: { marginHorizontal: space[4], padding: space[5], borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.hair, alignItems: "center", gap: space[2] },
  c: { textAlign: "center" },
  skel: { paddingHorizontal: space[4], gap: space[4] },
});
