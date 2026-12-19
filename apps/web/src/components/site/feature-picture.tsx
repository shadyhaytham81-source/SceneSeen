import { objectLabel, timecode } from "@sceneseen/api-client";
import { getFeature } from "@/lib/site/feature";
import { getT } from "@/lib/site/lang";
import { epLabel, showTitle } from "@/lib/site/format";
import { HotspotFrame } from "./hotspot-frame";

/** One real frame with its real hotspot, for pages that would otherwise be text only. Renders nothing when there is no published frame. */
export async function FeaturePicture({ className }: { className?: string }) {
  const { lang, t } = await getT();
  const { show, ep, scene, obj, spot } = await getFeature();
  if (!show || !ep || !scene) return null;
  const src = spot?.frame_url ?? scene.thumb_url; if (!src) return null;
  const name = showTitle(show, lang);
  const hot = obj && spot ? [{ id: obj.instance_id, label: objectLabel(obj.label, lang), box: spot.box }] : [];
  return (
    <figure className={className}>
      <HotspotFrame src={src} alt={name} hots={hot} selectedId={hot[0]?.id} hrefs={hot[0] ? { [hot[0].id]: `/scenes/${scene.id}` } : undefined} tc={spot ? timecode(spot.time) : undefined} />
      <figcaption className="mt-2 text-xs text-muted">{name} · {epLabel(ep, t)}</figcaption>
    </figure>
  );
}
