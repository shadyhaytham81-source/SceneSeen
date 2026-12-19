import { AdminRouter } from "@/components/work/admin/router";

export default async function Page({ params }: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await params;
  return <AdminRouter path={path} />;
}
