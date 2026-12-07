import type { PropsWithChildren } from "react";
import { StyleSheet, View } from "react-native";

export function FoundationCard({ children }: PropsWithChildren) {
  return <View style={styles.card}>{children}</View>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#ffffff",
    borderColor: "#e1e6ed",
    borderRadius: 12,
    borderWidth: 1,
    padding: 20,
  },
});
