import { useEffect, useRef } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Screen } from "../../src/components/Screen";
import { ErrorState, ListSkeleton } from "../../src/components/Async";
import { useQuery } from "../../src/lib/cache";
import { api } from "../../src/lib/api";
import { firstTime } from "../../src/lib/qr";
import { success } from "../../src/lib/haptics";

/** Deep link target for https://<web>/q/CODE and sceneseen://q/CODE, and where the in-app QR scanner lands. */
export default function QrRoute() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const c = String(code);
  const router = useRouter();
  const q = useQuery(`qr:${c}`, () => api.discover.qr(c), { staleMs: 0, retries: 1 });
  const done = useRef(false);
  useEffect(() => {
    const target = q.data;
    if (!target || done.current) return;
    done.current = true;
    // POST /scan is what counts a scan (the GET only resolves), so it is sent once per code.
    if (firstTime(c)) void api.discover.qrScanned(c).catch(() => {});
    success();
    router.replace(target.path as never);
  }, [q.data, c, router]);
  return <Screen top>{q.error ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <ListSkeleton rows={1} />}</Screen>;
}
