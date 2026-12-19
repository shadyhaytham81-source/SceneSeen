import { useLocalSearchParams } from "expo-router";
import { Browse } from "../../src/features/browse/Browse";

export default function EpisodeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Browse episodeId={String(id)} initialScope="episode" />;
}
