import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

export type PickedPhoto = {
  kind: 'camera' | 'screenshot' | 'video';
  uploadUri: string;
  preview: { uri: string; width: number; height: number }; // small copy, kept in Recent scans
};

export class NoCameraAccess extends Error {}

async function resized(uri: string, width: number, height: number, longSide: number, compress: number, base64 = false) {
  const context = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > longSide) context.resize(width >= height ? { width: longSide } : { height: longSide });
  return (await context.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress, base64 });
}

/** Seconds of video a video scan records. */
export const VIDEO_SECONDS = 3;

/** While a video scan runs there is no photo yet; the server sends back the frame it used. */
const NO_PREVIEW = { uri: '', width: 16, height: 9 };

/** Returns null when the person closes the camera or photo library without choosing. */
export async function pickPhoto(kind: PickedPhoto['kind']): Promise<PickedPhoto | null> {
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
  if (kind !== 'screenshot' && Platform.OS !== 'web' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
    throw new NoCameraAccess();
  }
  if (kind === 'video') {
    const video: ImagePicker.ImagePickerOptions = { mediaTypes: ['videos'], videoMaxDuration: VIDEO_SECONDS };
    // The web has no video camera: choosing a clip stands in for it (for testing).
    const picked =
      Platform.OS === 'web' ? await ImagePicker.launchImageLibraryAsync(video) : await ImagePicker.launchCameraAsync(video);
    const clip = picked.canceled ? undefined : picked.assets[0];
    return clip ? { kind, uploadUri: clip.uri, preview: NO_PREVIEW } : null;
  }
  const result =
    kind === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;

  const upload = await resized(asset.uri, asset.width, asset.height, 1600, 0.88);
  const small = await resized(upload.uri, upload.width, upload.height, 900, 0.7, true);
  const data = small.base64?.startsWith('data:') ? small.base64 : `data:image/jpeg;base64,${small.base64}`;
  return { kind, uploadUri: upload.uri, preview: { uri: data, width: small.width, height: small.height } };
}
