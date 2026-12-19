import { Platform } from "react-native";
import { File } from "expo-file-system";

/**
 * The image part of a multipart upload.
 * Expo SDK 58 replaces `fetch` with `expo/fetch`, which does NOT accept React Native's `{uri, name, type}` file objects
 * ("`uri` is not supported for React Native's FormData", expo/src/winter/fetch/convertFormData.ts): the request failed
 * on the iPhone before it left the phone. It accepts a Blob, and expo-file-system's `File` is one. A browser gets a Blob
 * from the object URL.
 */
export async function toUpload(uri: string): Promise<Blob> {
  if (Platform.OS === "web") return (await fetch(uri)).blob();
  return new File(uri) as unknown as Blob;
}
