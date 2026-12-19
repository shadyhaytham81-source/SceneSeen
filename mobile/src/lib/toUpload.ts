import { File } from 'expo-file-system';

/** iOS and Android: Expo's fetch sends a File from its path. */
export async function toUpload(uri: string): Promise<Blob> {
  return new File(uri) as unknown as Blob;
}
