import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

export type PickedPhoto = {
  kind: 'camera' | 'screenshot';
  uploadUri: string;
  preview: { uri: string; width: number; height: number }; // small copy, kept in Recent scans
};

export class NoCameraAccess extends Error {}

async function resized(uri: string, width: number, height: number, longSide: number, compress: number, base64 = false) {
  const context = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > longSide) context.resize(width >= height ? { width: longSide } : { height: longSide });
  return (await context.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress, base64 });
}

/** Returns null when the person closes the camera or photo library without choosing. */
export async function pickPhoto(kind: PickedPhoto['kind']): Promise<PickedPhoto | null> {
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
  if (kind === 'camera' && Platform.OS !== 'web' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
    throw new NoCameraAccess();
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
