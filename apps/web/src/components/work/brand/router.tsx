"use client";
import { MembersPage } from "../members";
import { Analytics } from "./analytics";
import { ScreenCredits } from "./credits";
import { BrandPicker } from "./picker";
import { ImportWizard } from "./import";
import { Placements } from "./placements";
import { ProductPage } from "./product";
import { Products } from "./products";
import { Profile } from "./profile";
import { Report } from "./report";

export function BrandRouter({ path }: { path: string[] }) {
  const [id, section, pid] = path;
  if (!id) return <BrandPicker />;
  if (id === "members") return <MembersPage kind="brand" />;
  if (!section) return <ScreenCredits id={id} />;
  if (section === "profile") return <Profile id={id} />;
  if (section === "products") return pid ? <ProductPage id={id} pid={pid} /> : <Products id={id} />;
  if (section === "import") return <ImportWizard id={id} />;
  if (section === "placements") return <Placements id={id} />;
  if (section === "report") return <Report id={id} />;
  if (section === "analytics") return <Analytics id={id} />;
  return <p>That page does not exist.</p>;
}
