import { api } from "./api";
import { useQuery } from "./cache";
import { useSession } from "./api";

export const useHome = () => useQuery("home", () => api.discover.home(), { staleMs: 60_000 });
export const useRecommendations = () => { const { user } = useSession(); return useQuery(`recs:${user?.id ?? "guest"}`, () => api.discover.recommendations(12), { staleMs: 120_000 }); };
export const useFacets = () => useQuery("facets", () => api.discover.facets(), { staleMs: 600_000 });
export const useShow = (slug: string) => useQuery(slug ? `show:${slug}` : null, () => api.discover.show(slug));
export const useEpisode = (id: string) => useQuery(id ? `episode:${id}` : null, () => api.discover.episode(id, "mobile"));
export const useScene = (id: string) => useQuery(id ? `scene:${id}` : null, () => api.discover.scene(id));
export const useBrand = (slug: string) => useQuery(`brand:${slug}`, () => api.discover.brand(slug));
export const useProduct = (id: string, o: { episode_id?: string; label?: "exact" | "similar" } = {}) =>
  useQuery(`product:${id}:${o.episode_id ?? ""}:${o.label ?? ""}`, () => api.discover.product(id, { surface: "mobile", ...o }), { staleMs: 60_000 });
export const useShows = (limit = 20) => useQuery(`shows:${limit}`, () => api.discover.shows({ limit }));
