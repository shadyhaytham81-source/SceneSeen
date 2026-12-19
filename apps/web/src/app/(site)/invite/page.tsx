import type { Metadata } from "next";
import { InviteView } from "@/components/site/invite-view";

export const metadata: Metadata = { title: "Invitation", robots: { index: false } };
export default function Page() { return <div className="wrap py-12"><InviteView /></div>; }
