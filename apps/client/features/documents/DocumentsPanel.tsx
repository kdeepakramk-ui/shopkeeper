import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  acknowledgeDocument,
  cancelDocument,
  createDocumentDraft,
  getDocumentDetail,
  listDocuments,
  rejectDocument,
  sendDocument,
  type BusinessDocument,
  type DocumentDetail,
  type DocumentType,
} from "../../services/documents";
import {
  listConnections,
  type BusinessConnection,
} from "../../services/network";
import type { OrganizationProfile } from "../../services/organizations";

const DOCUMENT_TYPES: Array<{ value: DocumentType; label: string }> = [
  { value: "invoice", label: "Invoice" },
  { value: "purchase_order", label: "Purchase order" },
  { value: "quotation", label: "Quotation" },
  { value: "receipt", label: "Receipt" },
  { value: "credit_note", label: "Credit note" },
];

const DIRECTIONS: Array<{ value: "all" | "sent" | "received"; label: string }> =
  [
    { value: "all", label: "All" },
    { value: "sent", label: "Sent" },
    { value: "received", label: "Received" },
  ];

interface DraftLineState {
  description: string;
  sku: string;
  quantity: string;
  unitPrice: string;
  taxAmount: string;
  discountAmount: string;
}

function emptyLine(): DraftLineState {
  return {
    description: "",
    sku: "",
    quantity: "1",
    unitPrice: "0.00",
    taxAmount: "0.00",
    discountAmount: "0.00",
  };
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function makeIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `doc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

interface DocumentsPanelProps {
  accessToken: string;
  organization: OrganizationProfile;
}

export function DocumentsPanel({
  accessToken,
  organization,
}: DocumentsPanelProps) {
  const [documents, setDocuments] = useState<BusinessDocument[]>([]);
  const [acceptedConnections, setAcceptedConnections] = useState<
    BusinessConnection[]
  >([]);
  const [direction, setDirection] = useState<"all" | "sent" | "received">(
    "all",
  );
  const [selectedDocument, setSelectedDocument] =
    useState<DocumentDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [documentType, setDocumentType] = useState<DocumentType>("invoice");
  const [recipientId, setRecipientId] = useState<string>("");
  const [documentNumber, setDocumentNumber] = useState("");
  const [issueDate, setIssueDate] = useState(todayIsoDate);
  const [dueDate, setDueDate] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<DraftLineState[]>([emptyLine()]);
  const [rejectionReason, setRejectionReason] = useState("");

  const canAuthor = organization.role !== "viewer";
  const canManage =
    organization.role === "owner" || organization.role === "admin";

  const connectedPartners = useMemo(
    () =>
      acceptedConnections.map((connection) =>
        connection.requesterOrganization.id === organization.id
          ? connection.recipientOrganization
          : connection.requesterOrganization,
      ),
    [acceptedConnections, organization.id],
  );

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [docs, connections] = await Promise.all([
        listDocuments(accessToken, organization.id, { direction }),
        listConnections(accessToken, organization.id),
      ]);
      setDocuments(docs);
      const active = connections.filter((item) => item.status === "accepted");
      setAcceptedConnections(active);
      setRecipientId((current) => {
        if (
          current &&
          active.some(
            (conn) =>
              conn.requesterOrganization.id === current ||
              conn.recipientOrganization.id === current,
          )
        ) {
          return current;
        }
        const first = active[0];
        if (!first) {
          return "";
        }
        return first.requesterOrganization.id === organization.id
          ? first.recipientOrganization.id
          : first.requesterOrganization.id;
      });
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not load documents.",
      );
    } finally {
      setLoading(false);
    }
  }, [accessToken, direction, organization.id]);

  useEffect(() => {
    setSelectedDocument(null);
    void loadDocuments();
  }, [loadDocuments]);

  const openDocument = async (documentId: string) => {
    setWorking(true);
    setError(null);
    try {
      const detail = await getDocumentDetail(
        accessToken,
        organization.id,
        documentId,
      );
      setSelectedDocument(detail);
      setRejectionReason("");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not open document.",
      );
    } finally {
      setWorking(false);
    }
  };

  const updateLine = (
    index: number,
    field: keyof DraftLineState,
    value: string,
  ) => {
    setLines((current) =>
      current.map((line, i) =>
        i === index ? { ...line, [field]: value } : line,
      ),
    );
  };

  const handleCreateDraft = async () => {
    if (!recipientId || !documentNumber.trim()) {
      return;
    }
    setWorking(true);
    setError(null);
    setNotice(null);
    try {
      const created = await createDocumentDraft(
        accessToken,
        organization.id,
        {
          documentType,
          documentNumber: documentNumber.trim(),
          recipientOrganizationId: recipientId,
          issueDate: issueDate.trim(),
          ...(dueDate.trim() ? { dueDate: dueDate.trim() } : {}),
          currency: currency.trim().toUpperCase(),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
          items: lines.map((line) => ({
            description: line.description.trim(),
            ...(line.sku.trim() ? { sku: line.sku.trim() } : {}),
            quantity: line.quantity.trim(),
            unitPrice: line.unitPrice.trim(),
            ...(line.taxAmount.trim()
              ? { taxAmount: line.taxAmount.trim() }
              : {}),
            ...(line.discountAmount.trim()
              ? { discountAmount: line.discountAmount.trim() }
              : {}),
          })),
        },
        makeIdempotencyKey(),
      );
      setSelectedDocument(created);
      setDocumentNumber("");
      setDueDate("");
      setNotes("");
      setLines([emptyLine()]);
      await loadDocuments();
      setNotice("Draft document created.");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not create document.",
      );
    } finally {
      setWorking(false);
    }
  };

  const runLifecycleAction = async (
    action: () => Promise<DocumentDetail>,
    successMessage: string,
  ) => {
    setWorking(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await action();
      setSelectedDocument(updated);
      await loadDocuments();
      setNotice(successMessage);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Document action failed.",
      );
    } finally {
      setWorking(false);
    }
  };

  const canCreate =
    canAuthor &&
    Boolean(recipientId) &&
    documentNumber.trim().length > 0 &&
    currency.trim().length === 3 &&
    lines.every(
      (line) =>
        line.description.trim().length > 0 &&
        line.quantity.trim().length > 0 &&
        line.unitPrice.trim().length > 0,
    );

  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Document exchange</Text>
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

      <View style={styles.pillRow}>
        {DIRECTIONS.map((option) => (
          <Pressable
            accessibilityRole="button"
            key={option.value}
            onPress={() => setDirection(option.value)}
            style={[
              styles.pill,
              direction === option.value && styles.selectedPill,
            ]}
          >
            <Text
              style={[
                styles.pillText,
                direction === option.value && styles.selectedPillText,
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {loading ? (
        <ActivityIndicator color="#176b58" />
      ) : documents.length === 0 ? (
        <Text style={styles.muted}>
          No documents yet. Connect with a business first, then create a draft
          to send.
        </Text>
      ) : (
        documents.map((doc) => {
          const isIssuer = doc.issuerOrganization.id === organization.id;
          return (
            <Pressable
              accessibilityRole="button"
              key={doc.id}
              onPress={() => void openDocument(doc.id)}
              style={[
                styles.itemCard,
                selectedDocument?.id === doc.id && styles.selectedCard,
              ]}
            >
              <View style={styles.rowBetween}>
                <Text style={styles.cardTitle}>
                  {doc.documentType.replace("_", " ")} #{doc.documentNumber}
                </Text>
                <Text style={styles.statusBadge}>{doc.status}</Text>
              </View>
              <Text style={styles.muted}>
                {isIssuer
                  ? `To: ${doc.recipientOrganization.name}`
                  : `From: ${doc.issuerOrganization.name}`}
              </Text>
              <Text style={styles.muted}>
                Total: {doc.currency} {doc.totalAmount} · {doc.items.length}{" "}
                item(s)
              </Text>
            </Pressable>
          );
        })
      )}

      {selectedDocument ? (
        <View style={styles.detailBox}>
          <Text style={styles.sectionTitle}>
            {selectedDocument.documentType.replace("_", " ")} #
            {selectedDocument.documentNumber}
          </Text>
          <Text style={styles.muted}>
            Status: {selectedDocument.status} · Schema v
            {selectedDocument.schemaVersion}
          </Text>
          <Text style={styles.muted}>
            Issuer: {selectedDocument.issuerOrganization.name} → Recipient:{" "}
            {selectedDocument.recipientOrganization.name}
          </Text>
          <Text style={styles.muted}>
            Issue date: {selectedDocument.issueDate}
            {selectedDocument.dueDate
              ? ` · Due: ${selectedDocument.dueDate}`
              : ""}
          </Text>
          <Text style={styles.muted}>
            Subtotal: {selectedDocument.currency}{" "}
            {selectedDocument.subtotalAmount} · Tax:{" "}
            {selectedDocument.taxTotalAmount} · Discount:{" "}
            {selectedDocument.discountTotalAmount} · Total:{" "}
            {selectedDocument.totalAmount}
          </Text>
          {selectedDocument.rejectionReason ? (
            <Text style={styles.error}>
              Rejection reason: {selectedDocument.rejectionReason}
            </Text>
          ) : null}

          <Text style={styles.subHeading}>Line items</Text>
          {selectedDocument.items.map((item) => (
            <View key={item.id} style={styles.lineSummary}>
              <Text style={styles.cardTitle}>
                {item.lineNumber}. {item.description}
                {item.sku ? ` (${item.sku})` : ""}
              </Text>
              <Text style={styles.muted}>
                Qty {item.quantity} × {item.unitPrice} + Tax {item.taxAmount} -
                Discount {item.discountAmount} = {item.lineTotal}
              </Text>
            </View>
          ))}

          {canManage &&
          selectedDocument.issuerOrganization.id === organization.id &&
          selectedDocument.status === "draft" ? (
            <View style={styles.actionRow}>
              <Pressable
                accessibilityRole="button"
                disabled={working}
                onPress={() =>
                  void runLifecycleAction(
                    () =>
                      sendDocument(
                        accessToken,
                        organization.id,
                        selectedDocument.id,
                        undefined,
                        makeIdempotencyKey(),
                      ),
                    "Document sent and delivered to recipient.",
                  )
                }
                style={[styles.primaryButton, working && styles.disabled]}
              >
                <Text style={styles.primaryButtonText}>Send & deliver</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={working}
                onPress={() =>
                  void runLifecycleAction(
                    () =>
                      cancelDocument(
                        accessToken,
                        organization.id,
                        selectedDocument.id,
                        undefined,
                        makeIdempotencyKey(),
                      ),
                    "Draft document cancelled.",
                  )
                }
                style={[styles.secondaryButton, working && styles.disabled]}
              >
                <Text style={styles.secondaryButtonText}>Cancel draft</Text>
              </Pressable>
            </View>
          ) : null}

          {canManage &&
          selectedDocument.issuerOrganization.id === organization.id &&
          selectedDocument.status === "delivered" ? (
            <Pressable
              accessibilityRole="button"
              disabled={working}
              onPress={() =>
                void runLifecycleAction(
                  () =>
                    cancelDocument(
                      accessToken,
                      organization.id,
                      selectedDocument.id,
                      undefined,
                      makeIdempotencyKey(),
                    ),
                  "Document cancelled.",
                )
              }
              style={[styles.secondaryButton, working && styles.disabled]}
            >
              <Text style={styles.secondaryButtonText}>Cancel document</Text>
            </Pressable>
          ) : null}

          {canManage &&
          selectedDocument.recipientOrganization.id === organization.id &&
          selectedDocument.status === "delivered" ? (
            <View style={styles.actionStack}>
              <Pressable
                accessibilityRole="button"
                disabled={working}
                onPress={() =>
                  void runLifecycleAction(
                    () =>
                      acknowledgeDocument(
                        accessToken,
                        organization.id,
                        selectedDocument.id,
                        undefined,
                        makeIdempotencyKey(),
                      ),
                    "Document acknowledged.",
                  )
                }
                style={[styles.primaryButton, working && styles.disabled]}
              >
                <Text style={styles.primaryButtonText}>Acknowledge</Text>
              </Pressable>
              <TextInput
                accessibilityLabel="Rejection reason"
                onChangeText={setRejectionReason}
                placeholder="Reason if rejecting (min 2 chars)"
                placeholderTextColor="#7b8795"
                style={styles.input}
                value={rejectionReason}
              />
              <Pressable
                accessibilityRole="button"
                disabled={working || rejectionReason.trim().length < 2}
                onPress={() =>
                  void runLifecycleAction(
                    () =>
                      rejectDocument(
                        accessToken,
                        organization.id,
                        selectedDocument.id,
                        rejectionReason.trim(),
                        makeIdempotencyKey(),
                      ),
                    "Document rejected.",
                  )
                }
                style={[
                  styles.dangerButton,
                  (working || rejectionReason.trim().length < 2) &&
                    styles.disabled,
                ]}
              >
                <Text style={styles.primaryButtonText}>Reject document</Text>
              </Pressable>
            </View>
          ) : null}

          <Text style={styles.subHeading}>Audit history</Text>
          {selectedDocument.events.map((event) => (
            <Text key={event.id} style={styles.muted}>
              • {event.eventType} by {event.actorDisplayName} (
              {event.actorOrganizationName})
              {event.note ? `: ${event.note}` : ""}
            </Text>
          ))}
        </View>
      ) : null}

      {canAuthor ? (
        <View style={styles.createSection}>
          <Text style={styles.sectionTitle}>Create draft document</Text>
          {connectedPartners.length === 0 ? (
            <Text style={styles.muted}>
              Accept a business connection above before exchanging documents.
            </Text>
          ) : (
            <>
              <Text style={styles.subHeading}>Document type</Text>
              <View style={styles.pillRow}>
                {DOCUMENT_TYPES.map((typeOption) => (
                  <Pressable
                    accessibilityRole="button"
                    key={typeOption.value}
                    onPress={() => setDocumentType(typeOption.value)}
                    style={[
                      styles.pill,
                      documentType === typeOption.value && styles.selectedPill,
                    ]}
                  >
                    <Text
                      style={[
                        styles.pillText,
                        documentType === typeOption.value &&
                          styles.selectedPillText,
                      ]}
                    >
                      {typeOption.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.subHeading}>Recipient connection</Text>
              <View style={styles.pillRow}>
                {connectedPartners.map((partner) => (
                  <Pressable
                    accessibilityRole="button"
                    key={partner.id}
                    onPress={() => setRecipientId(partner.id)}
                    style={[
                      styles.pill,
                      recipientId === partner.id && styles.selectedPill,
                    ]}
                  >
                    <Text
                      style={[
                        styles.pillText,
                        recipientId === partner.id && styles.selectedPillText,
                      ]}
                    >
                      {partner.name}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <TextInput
                accessibilityLabel="Document number"
                onChangeText={setDocumentNumber}
                placeholder="Document number (e.g. INV-1001)"
                placeholderTextColor="#7b8795"
                style={styles.input}
                value={documentNumber}
              />
              <TextInput
                accessibilityLabel="Issue date"
                onChangeText={setIssueDate}
                placeholder="Issue date (YYYY-MM-DD)"
                placeholderTextColor="#7b8795"
                style={styles.input}
                value={issueDate}
              />
              <TextInput
                accessibilityLabel="Due date"
                onChangeText={setDueDate}
                placeholder="Due date (YYYY-MM-DD, optional)"
                placeholderTextColor="#7b8795"
                style={styles.input}
                value={dueDate}
              />
              <TextInput
                accessibilityLabel="Currency"
                autoCapitalize="characters"
                maxLength={3}
                onChangeText={setCurrency}
                placeholder="Currency (e.g. USD, INR)"
                placeholderTextColor="#7b8795"
                style={styles.input}
                value={currency}
              />
              <TextInput
                accessibilityLabel="Notes"
                onChangeText={setNotes}
                placeholder="Notes (optional)"
                placeholderTextColor="#7b8795"
                style={styles.input}
                value={notes}
              />

              <Text style={styles.subHeading}>Line items</Text>
              {lines.map((line, index) => (
                <View key={index} style={styles.lineEditor}>
                  <TextInput
                    accessibilityLabel={`Line ${index + 1} description`}
                    onChangeText={(value) =>
                      updateLine(index, "description", value)
                    }
                    placeholder="Item description"
                    placeholderTextColor="#7b8795"
                    style={styles.input}
                    value={line.description}
                  />
                  <TextInput
                    accessibilityLabel={`Line ${index + 1} SKU`}
                    onChangeText={(value) => updateLine(index, "sku", value)}
                    placeholder="SKU (optional)"
                    placeholderTextColor="#7b8795"
                    style={styles.input}
                    value={line.sku}
                  />
                  <View style={styles.inlineInputs}>
                    <TextInput
                      accessibilityLabel={`Line ${index + 1} quantity`}
                      keyboardType="decimal-pad"
                      onChangeText={(value) =>
                        updateLine(index, "quantity", value)
                      }
                      placeholder="Qty"
                      placeholderTextColor="#7b8795"
                      style={[styles.input, styles.flex]}
                      value={line.quantity}
                    />
                    <TextInput
                      accessibilityLabel={`Line ${index + 1} unit price`}
                      keyboardType="decimal-pad"
                      onChangeText={(value) =>
                        updateLine(index, "unitPrice", value)
                      }
                      placeholder="Unit price"
                      placeholderTextColor="#7b8795"
                      style={[styles.input, styles.flex]}
                      value={line.unitPrice}
                    />
                  </View>
                  <View style={styles.inlineInputs}>
                    <TextInput
                      accessibilityLabel={`Line ${index + 1} tax`}
                      keyboardType="decimal-pad"
                      onChangeText={(value) =>
                        updateLine(index, "taxAmount", value)
                      }
                      placeholder="Tax"
                      placeholderTextColor="#7b8795"
                      style={[styles.input, styles.flex]}
                      value={line.taxAmount}
                    />
                    <TextInput
                      accessibilityLabel={`Line ${index + 1} discount`}
                      keyboardType="decimal-pad"
                      onChangeText={(value) =>
                        updateLine(index, "discountAmount", value)
                      }
                      placeholder="Discount"
                      placeholderTextColor="#7b8795"
                      style={[styles.input, styles.flex]}
                      value={line.discountAmount}
                    />
                  </View>
                  {lines.length > 1 ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        setLines((current) =>
                          current.filter((_, i) => i !== index),
                        )
                      }
                      style={styles.removeLine}
                    >
                      <Text style={styles.error}>Remove line</Text>
                    </Pressable>
                  ) : null}
                </View>
              ))}

              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  setLines((current) => [...current, emptyLine()])
                }
                style={styles.secondaryButton}
              >
                <Text style={styles.secondaryButtonText}>+ Add line item</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                disabled={working || !canCreate}
                onPress={() => void handleCreateDraft()}
                style={[
                  styles.primaryButton,
                  (working || !canCreate) && styles.disabled,
                ]}
              >
                {working ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text style={styles.primaryButtonText}>Create draft</Text>
                )}
              </Pressable>
            </>
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    borderTopColor: "#dce6e2",
    borderTopWidth: 1,
    paddingTop: 18,
    marginTop: 8,
    gap: 12,
  },
  title: {
    color: "#172b4d",
    fontSize: 20,
    fontWeight: "700",
  },
  sectionTitle: {
    color: "#172b4d",
    fontSize: 16,
    fontWeight: "700",
    marginTop: 6,
  },
  subHeading: {
    color: "#455468",
    fontSize: 13,
    fontWeight: "700",
    marginTop: 4,
  },
  cardTitle: {
    color: "#172b4d",
    fontSize: 15,
    fontWeight: "600",
  },
  muted: {
    color: "#5c6978",
    fontSize: 13,
    lineHeight: 19,
  },
  error: {
    color: "#a12622",
    fontSize: 13,
    lineHeight: 19,
  },
  notice: {
    color: "#176b58",
    fontSize: 13,
    lineHeight: 19,
  },
  pillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  pill: {
    borderColor: "#cbd6d1",
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  selectedPill: {
    borderColor: "#176b58",
    backgroundColor: "#176b58",
  },
  pillText: {
    color: "#455468",
    fontSize: 13,
    fontWeight: "600",
  },
  selectedPillText: {
    color: "#ffffff",
  },
  itemCard: {
    borderColor: "#e5ebe8",
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 4,
  },
  selectedCard: {
    borderColor: "#176b58",
    backgroundColor: "#f0f7f4",
  },
  rowBetween: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  statusBadge: {
    color: "#176b58",
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  detailBox: {
    borderColor: "#dce6e2",
    borderWidth: 1,
    borderRadius: 10,
    padding: 14,
    gap: 8,
    backgroundColor: "#f9fbfa",
  },
  lineSummary: {
    borderTopColor: "#e5ebe8",
    borderTopWidth: 1,
    paddingTop: 6,
    gap: 2,
  },
  createSection: {
    gap: 10,
    marginTop: 6,
  },
  lineEditor: {
    borderColor: "#e5ebe8",
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 8,
  },
  inlineInputs: {
    flexDirection: "row",
    gap: 8,
  },
  flex: {
    flex: 1,
  },
  input: {
    minHeight: 44,
    borderColor: "#cbd6d1",
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    color: "#172b4d",
    backgroundColor: "#ffffff",
    fontSize: 14,
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 4,
  },
  actionStack: {
    gap: 8,
    marginTop: 4,
  },
  primaryButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#176b58",
    borderRadius: 8,
    paddingHorizontal: 14,
  },
  dangerButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#a12622",
    borderRadius: 8,
    paddingHorizontal: 14,
  },
  secondaryButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderColor: "#b9c9c2",
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 14,
  },
  primaryButtonText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "700",
  },
  secondaryButtonText: {
    color: "#176b58",
    fontSize: 14,
    fontWeight: "600",
  },
  removeLine: {
    alignSelf: "flex-start",
    paddingVertical: 2,
  },
  disabled: {
    opacity: 0.55,
  },
});
