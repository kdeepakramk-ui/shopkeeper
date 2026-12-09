export interface ApiError {
  code: string;
  message: string;
  requestId?: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  nextCursor: string | null;
}

export interface HealthStatus {
  status: "ok";
  database?: "ok";
}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
}

export interface AuthMessage {
  message: string;
}

export interface AuthSession {
  accessToken: string;
  user: AuthUser;
  refreshToken?: string;
}

export type OrganizationRole = "owner" | "admin" | "member" | "viewer";

export interface OrganizationProfile {
  id: string;
  name: string;
  legalName: string | null;
  registrationNumber: string | null;
  industry: string | null;
  website: string | null;
  isDiscoverable: boolean;
  createdAt: string;
  updatedAt: string;
  role: OrganizationRole;
}

export interface OrganizationMember {
  userId: string;
  email: string;
  displayName: string;
  role: OrganizationRole;
  joinedAt: string;
}

export interface BusinessDirectoryEntry {
  id: string;
  name: string;
  industry: string | null;
  website: string | null;
}

export type RelationshipType = "supplier" | "customer" | "partner" | "other";

export type ConnectionStatus =
  | "pending"
  | "accepted"
  | "declined"
  | "cancelled"
  | "disconnected";

export interface BusinessConnection {
  id: string;
  requesterOrganization: { id: string; name: string };
  recipientOrganization: { id: string; name: string };
  requestedByUserId: string;
  respondedByUserId: string | null;
  relationshipType: RelationshipType;
  status: ConnectionStatus;
  createdAt: string;
  updatedAt: string;
  respondedAt: string | null;
}

export interface NetworkActivity {
  id: string;
  connectionId: string;
  actorOrganizationId: string;
  actorOrganizationName: string;
  actorDisplayName: string;
  type:
    | "connection_accepted"
    | "connection_disconnected"
    | "profile_updated"
    | "announcement";
  content: string | null;
  createdAt: string;
}

export type DocumentType =
  | "invoice"
  | "purchase_order"
  | "quotation"
  | "receipt"
  | "credit_note";

export type DocumentStatus =
  | "draft"
  | "sent"
  | "delivered"
  | "acknowledged"
  | "rejected"
  | "cancelled";

export type DocumentEventType =
  | "created"
  | "updated"
  | "sent"
  | "delivered"
  | "acknowledged"
  | "rejected"
  | "cancelled";

export interface DocumentLineItem {
  id: string;
  lineNumber: number;
  description: string;
  sku: string | null;
  quantity: string;
  unitPrice: string;
  taxAmount: string;
  discountAmount: string;
  lineTotal: string;
}

export interface DocumentAttachmentSummary {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  checksumSha256: string;
  createdAt: string;
}

export interface DocumentEvent {
  id: string;
  documentId: string;
  actorOrganizationId: string;
  actorOrganizationName: string;
  actorUserId: string;
  actorDisplayName: string;
  eventType: DocumentEventType;
  note: string | null;
  createdAt: string;
}

export interface BusinessDocument {
  id: string;
  schemaVersion: number;
  documentType: DocumentType;
  documentNumber: string;
  connectionId: string | null;
  issuerOrganization: { id: string; name: string };
  recipientOrganization: { id: string; name: string };
  issueDate: string;
  dueDate: string | null;
  currency: string;
  subtotalAmount: string;
  taxTotalAmount: string;
  discountTotalAmount: string;
  totalAmount: string;
  notes: string | null;
  status: DocumentStatus;
  sourceSystem: string | null;
  externalReferenceId: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  acknowledgedAt: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  cancelledAt: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
  items: DocumentLineItem[];
  attachments: DocumentAttachmentSummary[];
}

export interface DocumentDetail extends BusinessDocument {
  events: DocumentEvent[];
}
