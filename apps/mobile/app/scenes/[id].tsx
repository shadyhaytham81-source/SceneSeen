import { useLocalSearchParams } from "expo-router";
import { Async } from "../../src/components/Async";
import { Browse } from "../../src/features/browse/Browse";
import { useScene } from "../../src/lib/queries";

/** A scene resolves its episode, then the shared browser opens on "This scene". */
export default function SceneScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useScene(String(id));
  return (
    <Async q={q}>{(sc) => <Browse episodeId={sc.episode.id} sceneId={sc.id} initialScope="scene" />}</Async>
  );
}
