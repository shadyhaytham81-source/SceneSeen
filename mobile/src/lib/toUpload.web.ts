export async function toUpload(uri: string): Promise<Blob> {
  return (await fetch(uri)).blob();
}
