import { BrandMark } from "@/components/brand/logo";

export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading" className="grid min-h-dvh place-items-center">
      <BrandMark animate="load" className="w-16" />
    </div>
  );
}
