import { notFound } from "next/navigation";
import { ownerAccount, ownerSetupEnabled, previewEnabled } from "@/lib/preview";
import { Switcher } from "./switcher";
import { OwnerSetup } from "./owner-setup";
export default async function Preview(){
  if(!await previewEnabled())notFound();
  const owner = await ownerSetupEnabled();
  return <Switcher setup={owner ? <OwnerSetup existing={await ownerAccount()} /> : null}/>;
}
