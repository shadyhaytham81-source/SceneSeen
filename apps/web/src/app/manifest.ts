import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return { name: "SceneSeen", short_name: "SceneSeen", description: "See it. Scan it. Shop it.", start_url: "/", display: "standalone", background_color: "#090909", theme_color: "#090909", icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }] };
}
