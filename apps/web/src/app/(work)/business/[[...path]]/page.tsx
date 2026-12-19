import { BrandRouter } from "@/components/work/brand/router";

export default async function Page({ params }: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await params;
  return <BrandRouter path={path} />;
}
