import type { ExpoConfig } from "expo/config";
import { color } from "@sceneseen/design-tokens";

/** Replace with the real production web host before shipping universal links (/q/*). */
const WEB_HOST = process.env.EXPO_PUBLIC_WEB_HOST ?? "sceneseen.example";

const config: ExpoConfig = {
  name: "SceneSeen",
  slug: "sceneseen",
  scheme: "sceneseen",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "dark",
  backgroundColor: color.canvas,
  ios: {
    bundleIdentifier: "com.sceneseen.app",
    supportsTablet: false,
    // Placeholder: needs the matching apple-app-site-association file on the web host.
    associatedDomains: [`applinks:${WEB_HOST}`],
    infoPlist: { ITSAppUsesNonExemptEncryption: false },
  },
  android: {
    package: "com.sceneseen.app",
    adaptiveIcon: { foregroundImage: "./assets/adaptive-icon.png", backgroundColor: color.canvas },
    // Placeholder: needs /.well-known/assetlinks.json on the web host.
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: [{ scheme: "https", host: WEB_HOST, pathPrefix: "/q/" }],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
  },
  web: { bundler: "metro", output: "single", favicon: "./assets/favicon.png" },
  plugins: [
    "expo-router",
    "expo-secure-store",
    "expo-font",
    "expo-web-browser",
    [
      "expo-splash-screen",
      { image: "./assets/splash-icon.png", imageWidth: 200, resizeMode: "contain", backgroundColor: color.canvas },
    ],
    [
      "expo-camera",
      {
        cameraPermission:
          "SceneSeen uses the camera to take a photo of the TV screen or to read a QR code, so we can find the products in that scene. Photos are not stored.",
        recordAudioAndroid: false,
      },
    ],
    [
      "expo-image-picker",
      {
        photosPermission:
          "SceneSeen reads a photo or screenshot that you choose, so we can find the products in that scene. Photos are not stored.",
        cameraPermission: false,
        microphonePermission: false,
      },
    ],
  ],
  experiments: { typedRoutes: true },
};

export default config;
