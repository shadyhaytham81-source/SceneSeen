"use client";
import { Suspense, type ReactNode } from "react";
import { LoadMark } from "../work/kit";
import { Catalogue } from "./catalogue";
import { Health } from "./health";
import { Applications, Claims } from "./lifecycle";
import { PlatformAnalytics } from "./platform";
import { BrandHub, BrandPage } from "./hub";
import { EpisodePage, Library, ShowDetail } from "./library";
import { Publishing } from "./publishing";
import { Queue } from "./queue";
import { RecognitionLab } from "./recognition";
import { ObjectReview } from "./review";
import { SceneExplorer } from "./scenes";
import { Scraping } from "./scraping";
import { SimilarityLab } from "./similarity";
import { UploadContent } from "./upload";

const wrap = (n: ReactNode) => <Suspense fallback={<LoadMark />}>{n}</Suspense>;
const library = ([, b, c]: string[]) => (b === "shows" && c ? <ShowDetail showId={c} /> : b === "episodes" && c ? <EpisodePage episodeId={c} /> : <Library />);

/** Operator pages inside /studio (content). Returns null for paths it does not own. */
export function studioOps(path: string[]): ReactNode | null {
  switch (path[0]) {
    case undefined: return wrap(<Library />);
    case "library": return wrap(library(path));
    case "upload": return wrap(<UploadContent />);
    case "queue": return wrap(<Queue />);
    case "scenes": return wrap(<SceneExplorer />);
    case "review": return wrap(<ObjectReview />);
    case "publishing": return wrap(<Publishing />);
    case "recognition": return wrap(<RecognitionLab />);
    default: return null;
  }
}
/** Operator pages inside /control (platform data). Returns null for paths it does not own. */
export function controlOps(path: string[]): ReactNode | null {
  switch (path[0]) {
    case "brands": return wrap(path[1] ? <BrandPage brandId={path[1]} /> : <BrandHub />);
    case "catalogue": return wrap(<Catalogue />);
    case "scraping": return wrap(<Scraping />);
    case "similarity": return wrap(<SimilarityLab />);
    case "recognition": return wrap(<RecognitionLab />);
    case "health": return wrap(<Health />);
    case "applications": return wrap(<Applications />);
    case "claims": return wrap(<Claims />);
    case "analytics": return wrap(<PlatformAnalytics />);
    case "queue": return wrap(<Queue />);
    case "library": return wrap(library(path));
    case "upload": return wrap(<UploadContent />);
    default: return null;
  }
}
