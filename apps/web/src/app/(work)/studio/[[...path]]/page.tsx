import { StudioRouter } from "@/components/work/studio/router";

export default async function Page({ params }: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await params;
  return <StudioRouter path={path} />;
}
