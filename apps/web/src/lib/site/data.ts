import "server-only";
import { cache } from "react";
import { freshApi, orNull, publicApi } from "../server-api";

/** One fetch per request, shared by generateMetadata and the page. */
export const getHome = cache(() => publicApi.discover.home());
export const getShow = cache((slug: string) => orNull(publicApi.discover.show(slug)));
export const getEpisode = cache((id: string) => orNull(publicApi.discover.episode(id, "web")));
export const getScene = cache((id: string) => orNull(publicApi.discover.scene(id)));
/** The API counts a product view on this call, so it is uncached and made once per request. */
export const getProduct = cache((id: string, episode?: string, label?: "exact" | "similar") => orNull(freshApi.discover.product(id, { surface: "web", episode_id: episode, label })));
export const getBrand = cache((slug: string) => orNull(publicApi.discover.brand(slug)));
