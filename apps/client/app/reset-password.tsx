import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Link, useLocalSearchParams } from "expo-router";
import { completePasswordReset } from "../services/auth";

function getTokenValue(token: string | string[] | undefined): string {
  return Array.isArray(token) ? (token[0] ?? "") : (token ?? "");
}

export default function ResetPasswordScreen() {
  const params = useLocalSearchParams<{ token?: string | string[] }>();
  const [token, setToken] = useState(() => getTokenValue(params.token));
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const value = getTokenValue(params.token);
    if (value) {
      setToken(value);
    }
  }, [params.token]);

  const submit = async () => {
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      setMessage(await completePasswordReset(token, password));
      setPassword("");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not reset password.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.card}>
        <Text style={styles.eyebrow}>ACCOUNT SECURITY</Text>
        <Text accessibilityRole="header" style={styles.title}>
          Choose a new password
        </Text>
        <Text style={styles.description}>
          Reset links expire after 30 minutes. Your existing sessions will be
          signed out when the password changes.
        </Text>
        <TextInput
          accessibilityLabel="Reset token"
          autoCapitalize="none"
          onChangeText={setToken}
          placeholder="Reset token"
          placeholderTextColor="#7b8795"
          style={styles.input}
          value={token}
        />
        <TextInput
          accessibilityLabel="New password"
          autoCapitalize="none"
          autoComplete="new-password"
          onChangeText={setPassword}
          placeholder="New password (at least 12 characters)"
          placeholderTextColor="#7b8795"
          secureTextEntry
          style={styles.input}
          textContentType="newPassword"
          value={password}
        />
        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}
        {message ? (
          <Text accessibilityLiveRegion="polite" style={styles.success}>
            {message}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          disabled={loading || token.length < 32 || password.length < 12}
          onPress={() => void submit()}
          style={[
            styles.button,
            (loading || token.length < 32 || password.length < 12) &&
              styles.disabled,
          ]}
        >
          {loading ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.buttonText}>Reset password</Text>
          )}
        </Pressable>
        <Link href="/" style={styles.link}>
          Back to sign in
        </Link>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 28,
    backgroundColor: "#f4f7f6",
  },
  card: {
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    backgroundColor: "#ffffff",
    borderColor: "#dce6e2",
    borderWidth: 1,
    borderRadius: 14,
    padding: 24,
    gap: 14,
  },
  eyebrow: {
    color: "#176b58",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.4,
  },
  title: {
    color: "#172b4d",
    fontSize: 28,
    fontWeight: "700",
  },
  description: {
    color: "#5c6978",
    fontSize: 14,
    lineHeight: 21,
  },
  input: {
    minHeight: 48,
    borderColor: "#cbd6d1",
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 14,
    color: "#172b4d",
    fontSize: 15,
  },
  button: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#176b58",
    borderRadius: 9,
  },
  disabled: {
    opacity: 0.55,
  },
  buttonText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "700",
  },
  error: {
    color: "#a12622",
    fontSize: 14,
  },
  success: {
    color: "#176b58",
    fontSize: 14,
  },
  link: {
    alignSelf: "center",
    color: "#176b58",
    fontSize: 14,
    fontWeight: "600",
    padding: 8,
  },
});
