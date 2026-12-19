import { Modal, StyleSheet, View } from "react-native";
import { Text } from "./Text";
import { Button } from "./Button";
import { color, radius, space } from "../theme";
import { useT } from "../i18n";

/** Our own confirm dialog: Alert.alert has no buttons on web, and this one is themed and labelled the same everywhere. */
export function Confirm({ visible, title, body, confirmLabel, onConfirm, onCancel, danger, busy }: { visible: boolean; title: string; body: string; confirmLabel: string; onConfirm: () => void; onCancel: () => void; danger?: boolean; busy?: boolean }) {
  const { t } = useT();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} accessibilityViewIsModal>
      <View style={s.scrim}>
        <View style={s.box} accessibilityRole="alert">
          <Text variant="title" accessibilityRole="header">{title}</Text>
          <Text variant="body" tone={color.muted}>{body}</Text>
          <View style={s.row}>
            <Button title={t("common.cancel")} kind="ghost" onPress={onCancel} />
            <Button title={confirmLabel} kind={danger ? "danger" : "primary"} onPress={onConfirm} busy={busy} />
          </View>
        </View>
      </View>
    </Modal>
  );
}
const s = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: "rgba(9,9,9,.78)", justifyContent: "center", padding: space[4] },
  box: { backgroundColor: color.surface, borderRadius: radius.card, padding: space[5], gap: space[3], borderWidth: 1, borderColor: color.hair, maxWidth: 480, width: "100%", alignSelf: "center" },
  row: { flexDirection: "row", justifyContent: "flex-end", gap: space[2], flexWrap: "wrap" },
});
