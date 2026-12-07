import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import type {
  BusinessConnection,
  BusinessDirectoryEntry,
  NetworkActivity,
  RelationshipType,
} from "../../services/network";
import type { OrganizationProfile } from "../../services/organizations";
import {
  cancelConnection,
  disconnectBusiness,
  discoverBusinesses,
  listConnections,
  listNetworkActivity,
  postAnnouncement,
  requestConnection,
  respondToConnection,
} from "../../services/network";
import { updateOrganization } from "../../services/organizations";

const RELATIONSHIP_TYPES: RelationshipType[] = [
  "supplier",
  "customer",
  "partner",
  "other",
];

interface NetworkPanelProps {
  accessToken: string;
  organization: OrganizationProfile;
}

export function NetworkPanel({ accessToken, organization }: NetworkPanelProps) {
  const [connections, setConnections] = useState<BusinessConnection[]>([]);
  const [activity, setActivity] = useState<NetworkActivity[]>([]);
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<BusinessDirectoryEntry[]>([]);
  const [relationshipType, setRelationshipType] =
    useState<RelationshipType>("supplier");
  const [selectedConnectionId, setSelectedConnectionId] = useState<
    string | null
  >(null);
  const [announcement, setAnnouncement] = useState("");
  const [isDiscoverable, setIsDiscoverable] = useState(
    organization.isDiscoverable,
  );
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const canManage =
    organization.role === "owner" || organization.role === "admin";
  const acceptedConnections = useMemo(
    () => connections.filter((connection) => connection.status === "accepted"),
    [connections],
  );
  const incomingRequests = useMemo(
    () =>
      connections.filter(
        (connection) =>
          connection.status === "pending" &&
          connection.recipientOrganization.id === organization.id,
      ),
    [connections, organization.id],
  );
  const outgoingRequests = useMemo(
    () =>
      connections.filter(
        (connection) =>
          connection.status === "pending" &&
          connection.requesterOrganization.id === organization.id,
      ),
    [connections, organization.id],
  );

  const loadNetwork = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextConnections, nextActivity] = await Promise.all([
        listConnections(accessToken, organization.id),
        listNetworkActivity(accessToken, organization.id),
      ]);
      setConnections(nextConnections);
      setActivity(nextActivity);
      setSelectedConnectionId((current) =>
        current &&
        nextConnections.some(
          (connection) =>
            connection.id === current && connection.status === "accepted",
        )
          ? current
          : (nextConnections.find(
              (connection) => connection.status === "accepted",
            )?.id ?? null),
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not load the network.",
      );
    } finally {
      setLoading(false);
    }
  }, [accessToken, organization.id]);

  useEffect(() => {
    setConnections([]);
    setActivity([]);
    setResults([]);
    setIsDiscoverable(organization.isDiscoverable);
    void loadNetwork();
  }, [loadNetwork, organization.isDiscoverable]);

  const runAction = async (action: () => Promise<unknown>, message: string) => {
    setWorking(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      await loadNetwork();
      setNotice(message);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "The network action failed.",
      );
    } finally {
      setWorking(false);
    }
  };

  const searchBusinesses = async () => {
    setWorking(true);
    setError(null);
    setNotice(null);
    try {
      setResults(await discoverBusinesses(accessToken, search));
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not search businesses.",
      );
    } finally {
      setWorking(false);
    }
  };

  const toggleDiscoverability = async (enabled: boolean) => {
    setWorking(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateOrganization(accessToken, organization.id, {
        isDiscoverable: enabled,
      });
      setIsDiscoverable(updated.isDiscoverable);
      setNotice(
        enabled
          ? "Your business is now listed in discovery."
          : "Your business is no longer listed in discovery.",
      );
      if (!enabled) {
        setResults([]);
      }
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not update directory visibility.",
      );
    } finally {
      setWorking(false);
    }
  };

  const sendAnnouncement = async () => {
    if (!selectedConnectionId || !announcement.trim()) {
      return;
    }
    setWorking(true);
    setError(null);
    setNotice(null);
    try {
      await postAnnouncement(
        accessToken,
        selectedConnectionId,
        announcement.trim(),
      );
      setAnnouncement("");
      await loadNetwork();
      setNotice("Announcement shared with the selected connected business.");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not post announcement.",
      );
    } finally {
      setWorking(false);
    }
  };

  const otherOrganizationName = (connection: BusinessConnection) =>
    connection.requesterOrganization.id === organization.id
      ? connection.recipientOrganization.name
      : connection.requesterOrganization.name;

  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Business network</Text>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {notice ? (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>
          {notice}
        </Text>
      ) : null}

      <Text style={styles.sectionTitle}>Business discovery</Text>
      {organization.role === "owner" ? (
        <View style={styles.visibilityRow}>
          <View style={styles.flex}>
            <Text style={styles.cardTitle}>List this business</Text>
            <Text style={styles.muted}>
              Only your name, industry, and website appear in search.
            </Text>
          </View>
          <Switch
            accessibilityLabel="List this business in discovery"
            disabled={working}
            onValueChange={(enabled) => void toggleDiscoverability(enabled)}
            value={isDiscoverable}
          />
        </View>
      ) : (
        <Text style={styles.muted}>
          Only an owner can change whether this business appears in discovery.
        </Text>
      )}
      <TextInput
        accessibilityLabel="Search businesses"
        autoCapitalize="none"
        onChangeText={setSearch}
        onSubmitEditing={() => void searchBusinesses()}
        placeholder="Search by business name or industry"
        placeholderTextColor="#7b8795"
        returnKeyType="search"
        style={styles.input}
        value={search}
      />
      <Button
        disabled={working}
        label="Search businesses"
        onPress={() => void searchBusinesses()}
      />
      {results.map((business) => (
        <View key={business.id} style={styles.card}>
          <Text style={styles.cardTitle}>{business.name}</Text>
          {business.industry ? (
            <Text style={styles.muted}>{business.industry}</Text>
          ) : null}
          {business.website ? (
            <Text style={styles.muted}>{business.website}</Text>
          ) : null}
          {canManage ? (
            <>
              <Text style={styles.muted}>
                Shared relationship label selected by your business:
              </Text>
              <View style={styles.choiceRow}>
                {RELATIONSHIP_TYPES.map((type) => (
                  <Choice
                    active={relationshipType === type}
                    key={type}
                    label={type}
                    onPress={() => setRelationshipType(type)}
                  />
                ))}
              </View>
              <Button
                disabled={working}
                label="Request connection"
                onPress={() =>
                  void runAction(
                    () =>
                      requestConnection(
                        accessToken,
                        organization.id,
                        business.id,
                        relationshipType,
                      ),
                    `Connection request sent to ${business.name}.`,
                  )
                }
              />
            </>
          ) : null}
        </View>
      ))}

      <Text style={styles.sectionTitle}>Connection requests</Text>
      {loading ? <ActivityIndicator color="#176b58" /> : null}
      {incomingRequests.length === 0 && outgoingRequests.length === 0 ? (
        <Text style={styles.muted}>No pending connection requests.</Text>
      ) : null}
      {incomingRequests.map((connection) => (
        <View key={connection.id} style={styles.card}>
          <Text style={styles.cardTitle}>
            {connection.requesterOrganization.name} wants to connect
          </Text>
          <Text style={styles.muted}>
            Shared label: {connection.relationshipType}
          </Text>
          {canManage ? (
            <View style={styles.choiceRow}>
              <Button
                disabled={working}
                label="Accept"
                onPress={() =>
                  void runAction(
                    () =>
                      respondToConnection(accessToken, connection.id, "accept"),
                    "Connection accepted.",
                  )
                }
              />
              <Button
                disabled={working}
                label="Decline"
                onPress={() =>
                  void runAction(
                    () =>
                      respondToConnection(
                        accessToken,
                        connection.id,
                        "decline",
                      ),
                    "Connection request declined.",
                  )
                }
                secondary
              />
            </View>
          ) : (
            <Text style={styles.muted}>An owner or admin can respond.</Text>
          )}
        </View>
      ))}
      {outgoingRequests.map((connection) => (
        <View key={connection.id} style={styles.card}>
          <Text style={styles.cardTitle}>
            Waiting for {connection.recipientOrganization.name}
          </Text>
          <Text style={styles.muted}>
            Shared label: {connection.relationshipType}
          </Text>
          {canManage ? (
            <Button
              disabled={working}
              label="Cancel request"
              onPress={() =>
                void runAction(
                  () => cancelConnection(accessToken, connection.id),
                  "Connection request cancelled.",
                )
              }
              secondary
            />
          ) : null}
        </View>
      ))}

      <Text style={styles.sectionTitle}>Connected businesses</Text>
      {acceptedConnections.length === 0 ? (
        <Text style={styles.muted}>
          Accepted business connections and their announcements will appear
          here.
        </Text>
      ) : (
        acceptedConnections.map((connection) => (
          <View key={connection.id} style={styles.card}>
            <Text style={styles.cardTitle}>
              {otherOrganizationName(connection)}
            </Text>
            <Text style={styles.muted}>
              Shared label: {connection.relationshipType}
            </Text>
            {canManage ? (
              <Button
                disabled={working}
                label="Disconnect"
                onPress={() =>
                  void runAction(
                    () => disconnectBusiness(accessToken, connection.id),
                    "Business disconnected.",
                  )
                }
                secondary
              />
            ) : null}
          </View>
        ))
      )}

      <Text style={styles.sectionTitle}>Announcements</Text>
      {acceptedConnections.length > 0 && canManage ? (
        <>
          <Text style={styles.muted}>
            Announcements are shared only with the selected connected business.
          </Text>
          <View style={styles.choiceRow}>
            {acceptedConnections.map((connection) => (
              <Choice
                active={selectedConnectionId === connection.id}
                key={connection.id}
                label={otherOrganizationName(connection)}
                onPress={() => setSelectedConnectionId(connection.id)}
              />
            ))}
          </View>
          <TextInput
            accessibilityLabel="Announcement"
            maxLength={2000}
            multiline
            onChangeText={setAnnouncement}
            placeholder="Write an announcement for this business"
            placeholderTextColor="#7b8795"
            style={[styles.input, styles.announcementInput]}
            value={announcement}
          />
          <Button
            disabled={working || !selectedConnectionId || !announcement.trim()}
            label="Post announcement"
            onPress={() => void sendAnnouncement()}
          />
        </>
      ) : null}
      {activity.length === 0 ? (
        <Text style={styles.muted}>No network activity yet.</Text>
      ) : (
        activity.map((item) => (
          <View key={item.id} style={styles.activity}>
            <Text style={styles.cardTitle}>{item.actorOrganizationName}</Text>
            <Text style={styles.muted}>
              {item.type === "announcement"
                ? item.content
                : item.type === "profile_updated"
                  ? "Updated its public business profile."
                  : item.type === "connection_accepted"
                    ? "Connected with your business."
                    : "Disconnected from your business."}
            </Text>
            <Text style={styles.timestamp}>
              {new Date(item.createdAt).toLocaleString()}
            </Text>
          </View>
        ))
      )}
    </View>
  );
}

function Button({
  disabled,
  label,
  onPress,
  secondary = false,
}: {
  disabled: boolean;
  label: string;
  onPress: () => void;
  secondary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.button,
        secondary && styles.secondaryButton,
        disabled && styles.disabled,
      ]}
    >
      <Text
        style={[styles.buttonText, secondary && styles.secondaryButtonText]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function Choice({
  active,
  label,
  onPress,
}: {
  active: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.choice, active && styles.activeChoice]}
    >
      <Text style={[styles.choiceText, active && styles.activeChoiceText]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  panel: {
    borderColor: "#dce6e2",
    borderWidth: 1,
    borderRadius: 14,
    padding: 20,
    gap: 12,
    backgroundColor: "#ffffff",
  },
  title: {
    color: "#172b4d",
    fontSize: 22,
    fontWeight: "700",
  },
  sectionTitle: {
    color: "#172b4d",
    fontSize: 17,
    fontWeight: "700",
    marginTop: 14,
  },
  card: {
    borderColor: "#e5ebe8",
    borderWidth: 1,
    borderRadius: 10,
    padding: 14,
    gap: 9,
  },
  visibilityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  flex: {
    flex: 1,
  },
  cardTitle: {
    color: "#172b4d",
    fontSize: 15,
    fontWeight: "600",
  },
  muted: {
    color: "#5c6978",
    fontSize: 14,
    lineHeight: 20,
  },
  input: {
    width: "100%",
    minHeight: 46,
    borderColor: "#cbd6d1",
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 13,
    color: "#172b4d",
    backgroundColor: "#ffffff",
    fontSize: 14,
  },
  announcementInput: {
    minHeight: 90,
    paddingTop: 12,
    textAlignVertical: "top",
  },
  button: {
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#176b58",
    borderRadius: 8,
    paddingHorizontal: 14,
  },
  buttonText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "700",
  },
  secondaryButton: {
    backgroundColor: "#ffffff",
    borderColor: "#b9c9c2",
    borderWidth: 1,
  },
  secondaryButtonText: {
    color: "#176b58",
  },
  disabled: {
    opacity: 0.55,
  },
  choiceRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    alignItems: "center",
  },
  choice: {
    borderColor: "#cbd6d1",
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 7,
    paddingHorizontal: 12,
  },
  activeChoice: {
    borderColor: "#176b58",
    backgroundColor: "#176b58",
  },
  choiceText: {
    color: "#455468",
    fontSize: 13,
    fontWeight: "600",
  },
  activeChoiceText: {
    color: "#ffffff",
  },
  activity: {
    borderLeftColor: "#176b58",
    borderLeftWidth: 3,
    paddingLeft: 12,
    gap: 4,
  },
  timestamp: {
    color: "#7b8795",
    fontSize: 11,
  },
  error: {
    color: "#a12622",
    fontSize: 14,
    lineHeight: 20,
  },
  notice: {
    color: "#176b58",
    fontSize: 14,
    lineHeight: 20,
  },
});
