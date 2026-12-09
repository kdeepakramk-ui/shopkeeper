import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useAuth } from "../hooks/use-auth";
import { DocumentsPanel } from "../features/documents/DocumentsPanel";
import { NetworkPanel } from "../features/network/NetworkPanel";
import {
  addOrganizationMember,
  createOrganization,
  listOrganizations,
  listOrganizationMembers,
  OrganizationMember,
  OrganizationProfile,
  OrganizationRole,
  removeOrganizationMember,
  updateOrganization,
  updateOrganizationMemberRole,
} from "../services/organizations";
import { requestPasswordReset } from "../services/auth";

const MEMBER_ROLES: Exclude<OrganizationRole, "owner">[] = [
  "admin",
  "member",
  "viewer",
];

export default function HomeScreen() {
  const {
    user,
    accessToken,
    initialized,
    loading,
    error,
    notice,
    initialize,
    login,
    register,
    resendVerification,
    logout,
  } = useAuth();
  const [isRegistering, setIsRegistering] = useState(false);
  const [isRequestingReset, setIsRequestingReset] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [organizations, setOrganizations] = useState<OrganizationProfile[]>([]);
  const [selectedOrganizationId, setSelectedOrganizationId] = useState<
    string | null
  >(null);
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [organizationName, setOrganizationName] = useState("");
  const [profileName, setProfileName] = useState("");
  const [legalName, setLegalName] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [industry, setIndustry] = useState("");
  const [website, setWebsite] = useState("");
  const [memberEmail, setMemberEmail] = useState("");
  const [memberRole, setMemberRole] =
    useState<Exclude<OrganizationRole, "owner">>("member");
  const [organizationError, setOrganizationError] = useState<string | null>(
    null,
  );
  const [organizationLoading, setOrganizationLoading] = useState(false);
  const [memberLoading, setMemberLoading] = useState(false);
  const selectedOrganization = organizations.find(
    (organization) => organization.id === selectedOrganizationId,
  );

  useEffect(() => {
    void initialize();
  }, [initialize]);

  useEffect(() => {
    if (!accessToken) {
      setOrganizations([]);
      return;
    }

    let active = true;
    void listOrganizations(accessToken)
      .then((items) => {
        if (active) {
          setOrganizations(items);
          setSelectedOrganizationId((current) =>
            current && items.some((item) => item.id === current)
              ? current
              : (items[0]?.id ?? null),
          );
          setOrganizationError(null);
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setOrganizationError(
            reason instanceof Error
              ? reason.message
              : "Could not load organizations.",
          );
        }
      });

    return () => {
      active = false;
    };
  }, [accessToken]);

  useEffect(() => {
    if (!selectedOrganization) {
      setMembers([]);
      setProfileName("");
      setLegalName("");
      setRegistrationNumber("");
      setIndustry("");
      setWebsite("");
      return;
    }

    setProfileName(selectedOrganization.name);
    setLegalName(selectedOrganization.legalName ?? "");
    setRegistrationNumber(selectedOrganization.registrationNumber ?? "");
    setIndustry(selectedOrganization.industry ?? "");
    setWebsite(selectedOrganization.website ?? "");
  }, [selectedOrganization]);

  useEffect(() => {
    if (!accessToken || !selectedOrganizationId) {
      setMembers([]);
      return;
    }

    let active = true;
    void listOrganizationMembers(accessToken, selectedOrganizationId)
      .then((items) => {
        if (active) {
          setMembers(items);
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setOrganizationError(
            reason instanceof Error
              ? reason.message
              : "Could not load members.",
          );
        }
      });

    return () => {
      active = false;
    };
  }, [accessToken, selectedOrganizationId]);

  const submitAccount = async () => {
    setFormError(null);
    try {
      if (isRequestingReset) {
        setResetMessage(await requestPasswordReset(email));
        return;
      }
      if (isRegistering) {
        await register(email, password, displayName);
      } else {
        await login(email, password);
      }
      setPassword("");
    } catch (reason) {
      setFormError(
        reason instanceof Error
          ? reason.message
          : "Could not complete request.",
      );
    }
  };

  const resendVerificationEmail = async () => {
    setFormError(null);
    try {
      await resendVerification(email);
    } catch (reason) {
      setFormError(
        reason instanceof Error ? reason.message : "Could not send the email.",
      );
    }
  };

  const submitOrganization = async () => {
    if (!accessToken || !organizationName.trim()) {
      return;
    }
    setOrganizationLoading(true);
    setOrganizationError(null);
    try {
      const organization = await createOrganization(accessToken, {
        name: organizationName.trim(),
      });
      setOrganizations((current) => [...current, organization]);
      setSelectedOrganizationId(organization.id);
      setOrganizationName("");
    } catch (reason) {
      setOrganizationError(
        reason instanceof Error ? reason.message : "Could not create business.",
      );
    } finally {
      setOrganizationLoading(false);
    }
  };

  const saveOrganizationProfile = async () => {
    if (!accessToken || !selectedOrganization) {
      return;
    }
    setOrganizationLoading(true);
    setOrganizationError(null);
    try {
      const updated = await updateOrganization(
        accessToken,
        selectedOrganization.id,
        {
          name: profileName.trim(),
          legalName: legalName.trim() || null,
          registrationNumber: registrationNumber.trim() || null,
          industry: industry.trim() || null,
          website: website.trim() || null,
        },
      );
      setOrganizations((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
    } catch (reason) {
      setOrganizationError(
        reason instanceof Error ? reason.message : "Could not save profile.",
      );
    } finally {
      setOrganizationLoading(false);
    }
  };

  const addMember = async () => {
    if (!accessToken || !selectedOrganization || !memberEmail.trim()) {
      return;
    }
    setMemberLoading(true);
    setOrganizationError(null);
    try {
      const member = await addOrganizationMember(
        accessToken,
        selectedOrganization.id,
        { email: memberEmail.trim(), role: memberRole },
      );
      setMembers((current) => [...current, member]);
      setMemberEmail("");
    } catch (reason) {
      setOrganizationError(
        reason instanceof Error ? reason.message : "Could not add member.",
      );
    } finally {
      setMemberLoading(false);
    }
  };

  const changeMemberRole = async (
    member: OrganizationMember,
    role: Exclude<OrganizationRole, "owner">,
  ) => {
    if (!accessToken || !selectedOrganization) {
      return;
    }
    setMemberLoading(true);
    setOrganizationError(null);
    try {
      const updated = await updateOrganizationMemberRole(
        accessToken,
        selectedOrganization.id,
        member.userId,
        role,
      );
      setMembers((current) =>
        current.map((item) =>
          item.userId === updated.userId ? updated : item,
        ),
      );
    } catch (reason) {
      setOrganizationError(
        reason instanceof Error ? reason.message : "Could not change role.",
      );
    } finally {
      setMemberLoading(false);
    }
  };

  const removeMember = async (member: OrganizationMember) => {
    if (!accessToken || !selectedOrganization) {
      return;
    }
    setMemberLoading(true);
    setOrganizationError(null);
    try {
      await removeOrganizationMember(
        accessToken,
        selectedOrganization.id,
        member.userId,
      );
      setMembers((current) =>
        current.filter((item) => item.userId !== member.userId),
      );
    } catch (reason) {
      setOrganizationError(
        reason instanceof Error ? reason.message : "Could not remove member.",
      );
    } finally {
      setMemberLoading(false);
    }
  };
  if (!initialized) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color="#176b58" />
        <Text style={styles.muted}>Loading your secure session…</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.page}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.eyebrow}>BUSINESS NETWORK</Text>
        <Text accessibilityRole="header" style={styles.title}>
          Shop Keeper
        </Text>

        {user ? (
          <View style={styles.card}>
            <View style={styles.accountRow}>
              <View style={styles.accountCopy}>
                <Text style={styles.cardTitle}>
                  Welcome, {user.displayName}
                </Text>
                <Text style={styles.muted}>{user.email}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => void logout()}
                style={styles.secondaryButton}
              >
                <Text style={styles.secondaryButtonText}>Sign out</Text>
              </Pressable>
            </View>

            <Text style={styles.sectionTitle}>Your businesses</Text>
            {organizationError ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {organizationError}
              </Text>
            ) : null}
            {organizations.length === 0 ? (
              <Text style={styles.muted}>
                You haven’t joined a business yet. Create one to set up your
                organization profile.
              </Text>
            ) : (
              organizations.map((organization) => (
                <Pressable
                  accessibilityRole="button"
                  key={organization.id}
                  onPress={() => setSelectedOrganizationId(organization.id)}
                  style={[
                    styles.organization,
                    selectedOrganizationId === organization.id &&
                      styles.selectedOrganization,
                  ]}
                >
                  <Text style={styles.organizationName}>
                    {organization.name}
                  </Text>
                  <Text style={styles.muted}>Role: {organization.role}</Text>
                </Pressable>
              ))
            )}

            {selectedOrganization ? (
              <>
                <Text style={styles.sectionTitle}>Business profile</Text>
                <Text style={styles.muted}>
                  {selectedOrganization.role === "owner" ||
                  selectedOrganization.role === "admin"
                    ? "Update the organization information visible to your team."
                    : "Only organization owners and admins can edit this profile."}
                </Text>
                <TextInput
                  accessibilityLabel="Business name"
                  autoCapitalize="words"
                  editable={
                    selectedOrganization.role === "owner" ||
                    selectedOrganization.role === "admin"
                  }
                  onChangeText={setProfileName}
                  placeholder="Business name"
                  placeholderTextColor="#7b8795"
                  style={styles.input}
                  value={profileName}
                />
                <TextInput
                  accessibilityLabel="Legal business name"
                  editable={
                    selectedOrganization.role === "owner" ||
                    selectedOrganization.role === "admin"
                  }
                  onChangeText={setLegalName}
                  placeholder="Legal business name"
                  placeholderTextColor="#7b8795"
                  style={styles.input}
                  value={legalName}
                />
                <TextInput
                  accessibilityLabel="Registration number"
                  editable={
                    selectedOrganization.role === "owner" ||
                    selectedOrganization.role === "admin"
                  }
                  onChangeText={setRegistrationNumber}
                  placeholder="Registration number"
                  placeholderTextColor="#7b8795"
                  style={styles.input}
                  value={registrationNumber}
                />
                <TextInput
                  accessibilityLabel="Industry"
                  editable={
                    selectedOrganization.role === "owner" ||
                    selectedOrganization.role === "admin"
                  }
                  onChangeText={setIndustry}
                  placeholder="Industry"
                  placeholderTextColor="#7b8795"
                  style={styles.input}
                  value={industry}
                />
                <TextInput
                  accessibilityLabel="Website"
                  autoCapitalize="none"
                  autoComplete="url"
                  editable={
                    selectedOrganization.role === "owner" ||
                    selectedOrganization.role === "admin"
                  }
                  keyboardType="url"
                  onChangeText={setWebsite}
                  placeholder="https://example.com"
                  placeholderTextColor="#7b8795"
                  style={styles.input}
                  value={website}
                />
                {selectedOrganization.role === "owner" ||
                selectedOrganization.role === "admin" ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={
                      organizationLoading || profileName.trim().length < 2
                    }
                    onPress={() => void saveOrganizationProfile()}
                    style={[
                      styles.primaryButton,
                      (organizationLoading || profileName.trim().length < 2) &&
                        styles.disabledButton,
                    ]}
                  >
                    {organizationLoading ? (
                      <ActivityIndicator color="#ffffff" />
                    ) : (
                      <Text style={styles.primaryButtonText}>
                        Save business profile
                      </Text>
                    )}
                  </Pressable>
                ) : null}

                <Text style={styles.sectionTitle}>Team members</Text>
                {members.map((member) => (
                  <View key={member.userId} style={styles.member}>
                    <View style={styles.memberDetails}>
                      <Text style={styles.organizationName}>
                        {member.displayName}
                      </Text>
                      <Text style={styles.muted}>{member.email}</Text>
                      <Text style={styles.muted}>Role: {member.role}</Text>
                    </View>
                    {selectedOrganization.role === "owner" &&
                    member.role !== "owner" ? (
                      <View style={styles.memberActions}>
                        <View style={styles.roleOptions}>
                          {MEMBER_ROLES.map((role) => (
                            <Pressable
                              accessibilityRole="button"
                              disabled={memberLoading || member.role === role}
                              key={role}
                              onPress={() =>
                                void changeMemberRole(member, role)
                              }
                              style={[
                                styles.roleButton,
                                member.role === role && styles.selectedRole,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.roleButtonText,
                                  member.role === role &&
                                    styles.selectedRoleText,
                                ]}
                              >
                                {role}
                              </Text>
                            </Pressable>
                          ))}
                        </View>
                        <Pressable
                          accessibilityRole="button"
                          disabled={memberLoading}
                          onPress={() => void removeMember(member)}
                          style={styles.removeButton}
                        >
                          <Text style={styles.removeButtonText}>Remove</Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                ))}
                {selectedOrganization.role === "owner" ? (
                  <>
                    <Text style={styles.muted}>
                      Add an existing verified Shop Keeper account.
                    </Text>
                    <TextInput
                      accessibilityLabel="Member email"
                      autoCapitalize="none"
                      autoComplete="email"
                      keyboardType="email-address"
                      onChangeText={setMemberEmail}
                      placeholder="Member email address"
                      placeholderTextColor="#7b8795"
                      style={styles.input}
                      value={memberEmail}
                    />
                    <View style={styles.roleOptions}>
                      {MEMBER_ROLES.map((role) => (
                        <Pressable
                          accessibilityRole="button"
                          key={role}
                          onPress={() => setMemberRole(role)}
                          style={[
                            styles.roleButton,
                            memberRole === role && styles.selectedRole,
                          ]}
                        >
                          <Text
                            style={[
                              styles.roleButtonText,
                              memberRole === role && styles.selectedRoleText,
                            ]}
                          >
                            {role}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      disabled={memberLoading || !memberEmail.trim()}
                      onPress={() => void addMember()}
                      style={[
                        styles.primaryButton,
                        (memberLoading || !memberEmail.trim()) &&
                          styles.disabledButton,
                      ]}
                    >
                      {memberLoading ? (
                        <ActivityIndicator color="#ffffff" />
                      ) : (
                        <Text style={styles.primaryButtonText}>Add member</Text>
                      )}
                    </Pressable>
                  </>
                ) : null}
              </>
            ) : null}

            {selectedOrganization && accessToken ? (
              <>
                <NetworkPanel
                  accessToken={accessToken}
                  key={`network-${selectedOrganization.id}`}
                  organization={selectedOrganization}
                />
                <DocumentsPanel
                  accessToken={accessToken}
                  key={`documents-${selectedOrganization.id}`}
                  organization={selectedOrganization}
                />
              </>
            ) : null}

            <Text style={styles.sectionTitle}>Create another business</Text>
            <TextInput
              accessibilityLabel="New business name"
              autoCapitalize="words"
              onChangeText={setOrganizationName}
              placeholder="Business name"
              placeholderTextColor="#7b8795"
              style={styles.input}
              value={organizationName}
            />
            <Pressable
              accessibilityRole="button"
              disabled={organizationLoading || !organizationName.trim()}
              onPress={() => void submitOrganization()}
              style={[
                styles.primaryButton,
                (organizationLoading || !organizationName.trim()) &&
                  styles.disabledButton,
              ]}
            >
              {organizationLoading ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text style={styles.primaryButtonText}>
                  Create business profile
                </Text>
              )}
            </Pressable>
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              {isRequestingReset
                ? "Reset your password"
                : isRegistering
                  ? "Create your account"
                  : "Welcome back"}
            </Text>
            <Text style={styles.muted}>
              {isRequestingReset
                ? "Enter your email and we’ll send a reset link if the account exists."
                : isRegistering
                  ? "Set up an account to create your business profile."
                  : "Sign in to manage your business profile."}
            </Text>

            {(formError ?? error) ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {formError ?? error}
              </Text>
            ) : null}
            {resetMessage ? (
              <Text accessibilityLiveRegion="polite" style={styles.success}>
                {resetMessage}
              </Text>
            ) : null}
            {notice ? (
              <Text accessibilityLiveRegion="polite" style={styles.success}>
                {notice}
              </Text>
            ) : null}
            {isRegistering && !isRequestingReset ? (
              <TextInput
                accessibilityLabel="Your name"
                autoCapitalize="words"
                onChangeText={setDisplayName}
                placeholder="Your name"
                placeholderTextColor="#7b8795"
                style={styles.input}
                value={displayName}
              />
            ) : null}
            <TextInput
              accessibilityLabel="Email"
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              onChangeText={setEmail}
              placeholder="Email address"
              placeholderTextColor="#7b8795"
              style={styles.input}
              textContentType="emailAddress"
              value={email}
            />
            {!isRequestingReset ? (
              <Pressable
                accessibilityRole="button"
                disabled={loading || !email.trim()}
                onPress={() => void resendVerificationEmail()}
                style={styles.toggleButton}
              >
                <Text style={styles.toggleText}>
                  {isRegistering
                    ? "Send verification email"
                    : "Resend verification email"}
                </Text>
              </Pressable>
            ) : null}
            {!isRequestingReset ? (
              <TextInput
                accessibilityLabel="Password"
                autoCapitalize="none"
                autoComplete={
                  isRegistering ? "new-password" : "current-password"
                }
                onChangeText={setPassword}
                placeholder={
                  isRegistering
                    ? "Password (at least 12 characters)"
                    : "Password"
                }
                placeholderTextColor="#7b8795"
                secureTextEntry
                style={styles.input}
                textContentType={isRegistering ? "newPassword" : "password"}
                value={password}
              />
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={
                loading ||
                !email.trim() ||
                (!isRequestingReset &&
                  password.length < (isRegistering ? 12 : 1)) ||
                (isRegistering && displayName.trim().length < 2)
              }
              onPress={() => void submitAccount()}
              style={[styles.primaryButton, loading && styles.disabledButton]}
            >
              {loading ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text style={styles.primaryButtonText}>
                  {isRequestingReset
                    ? "Send reset link"
                    : isRegistering
                      ? "Create account"
                      : "Sign in"}
                </Text>
              )}
            </Pressable>
            {!isRegistering ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setIsRequestingReset((current) => !current);
                  setResetMessage(null);
                }}
                style={styles.toggleButton}
              >
                <Text style={styles.toggleText}>
                  {isRequestingReset ? "Back to sign in" : "Forgot password?"}
                </Text>
              </Pressable>
            ) : null}
            {!isRequestingReset ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setIsRegistering((current) => !current);
                  setResetMessage(null);
                }}
                style={styles.toggleButton}
              >
                <Text style={styles.toggleText}>
                  {isRegistering
                    ? "Already have an account? Sign in"
                    : "New to Shop Keeper? Create an account"}
                </Text>
              </Pressable>
            ) : null}
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: "#f4f7f6",
  },
  content: {
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    padding: 28,
    paddingTop: 56,
  },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    backgroundColor: "#f4f7f6",
  },
  eyebrow: {
    color: "#176b58",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.4,
  },
  title: {
    color: "#172b4d",
    fontSize: 34,
    fontWeight: "700",
    marginTop: 8,
    marginBottom: 24,
  },
  card: {
    backgroundColor: "#ffffff",
    borderColor: "#dce6e2",
    borderWidth: 1,
    borderRadius: 14,
    padding: 22,
    gap: 14,
  },
  accountRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  accountCopy: {
    flex: 1,
    gap: 4,
  },
  cardTitle: {
    color: "#172b4d",
    fontSize: 20,
    fontWeight: "700",
  },
  sectionTitle: {
    color: "#172b4d",
    fontSize: 17,
    fontWeight: "700",
    marginTop: 12,
  },
  muted: {
    color: "#5c6978",
    fontSize: 14,
    lineHeight: 21,
  },
  organization: {
    borderColor: "#e5ebe8",
    borderWidth: 1,
    borderRadius: 10,
    padding: 14,
    gap: 4,
  },
  selectedOrganization: {
    borderColor: "#176b58",
    backgroundColor: "#f0f7f4",
  },
  organizationName: {
    color: "#172b4d",
    fontSize: 16,
    fontWeight: "600",
  },
  member: {
    borderColor: "#e5ebe8",
    borderWidth: 1,
    borderRadius: 10,
    padding: 14,
    gap: 12,
  },
  memberDetails: {
    gap: 4,
  },
  memberActions: {
    gap: 10,
  },
  roleOptions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  roleButton: {
    borderColor: "#cbd6d1",
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  selectedRole: {
    borderColor: "#176b58",
    backgroundColor: "#176b58",
  },
  roleButtonText: {
    color: "#455468",
    fontSize: 13,
    fontWeight: "600",
  },
  selectedRoleText: {
    color: "#ffffff",
  },
  removeButton: {
    alignSelf: "flex-start",
    paddingVertical: 5,
    paddingHorizontal: 2,
  },
  removeButtonText: {
    color: "#a12622",
    fontSize: 13,
    fontWeight: "600",
  },
  input: {
    width: "100%",
    minHeight: 48,
    borderColor: "#cbd6d1",
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 14,
    color: "#172b4d",
    backgroundColor: "#ffffff",
    fontSize: 15,
    marginTop: 4,
  },
  primaryButton: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#176b58",
    borderRadius: 9,
    paddingHorizontal: 18,
    marginTop: 4,
  },
  disabledButton: {
    opacity: 0.55,
  },
  primaryButtonText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "700",
  },
  secondaryButton: {
    borderColor: "#b9c9c2",
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  secondaryButtonText: {
    color: "#176b58",
    fontWeight: "600",
  },
  toggleButton: {
    alignItems: "center",
    paddingVertical: 8,
  },
  toggleText: {
    color: "#176b58",
    fontSize: 14,
    fontWeight: "600",
  },
  error: {
    color: "#a12622",
    fontSize: 14,
    lineHeight: 20,
  },
  success: {
    color: "#176b58",
    fontSize: 14,
    lineHeight: 20,
  },
});
