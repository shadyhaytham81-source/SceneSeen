"use client";
import { EpisodeWorkspace } from "./episode";
import { JobsPage } from "./jobs";
import { ShowPage } from "./show";
import { ShowsPage } from "./shows";
import { UploadPage } from "./upload";
import { MembersPage } from "../members";
import { studioOps } from "@/components/ops/router";
import { isOperator } from "@/lib/ops/nav";
import { useMe } from "@/lib/work/context";

export function StudioRouter({ path }: { path: string[] }) {
  const [a, id] = path;
  const me = useMe();
  /** Operators keep their internal tools. Administrators see Production as a production member does, so they can test it. */
  const own = me.role === "admin" && (!a || a === "upload");
  if (isOperator(me) && !own) { const x = studioOps(path); if (x) return x; }
  if (!a || a === "upload") return <UploadPage />;
  if (a === "shows" && !id) return <ShowsPage />;
  if (a === "shows" && id) return <ShowPage showId={id} />;
  if (a === "episodes" && id) return <EpisodeWorkspace episodeId={id} />;
  if (a === "jobs") return <JobsPage />;
  if (a === "members") return <MembersPage kind="production" />;
  return <p>That page does not exist.</p>;
}
