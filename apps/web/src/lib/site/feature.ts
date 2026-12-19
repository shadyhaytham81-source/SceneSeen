import "server-only";
import { getEpisode, getHome, getShow } from "./data";

/** The featured frame: a real frame of a real published episode with a real, confirmed object. Nothing here is made up. */
export async function getFeature() {
  const home = await getHome();
  const show = home.shows[0];
  const detail = show ? await getShow(show.slug) : null;
  const e = detail?.seasons.flatMap((s) => s.episodes).sort((a, b) => b.counts.exact - a.counts.exact)[0];
  const ep = e ? await getEpisode(e.id) : null;
  const all = (ep?.scenes ?? []).flatMap((scene) => scene.objects.flatMap((obj) => (obj.exact && obj.spots[0] ? [{ scene, obj, spot: obj.spots[0] }] : [])));
  const first = all[0], second = all.find((x) => x.scene.id !== first?.scene.id) ?? first;   // two different pictures on one page
  return { home, show, ep, scene: first?.scene ?? ep?.scenes[0], obj: first?.obj, spot: first?.spot, second };
}
