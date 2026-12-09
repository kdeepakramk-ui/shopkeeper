import type {
  BusinessDocument,
  DocumentDetail,
  DocumentStatus,
  DocumentType,
} from "@shop-keeper/shared-types";
import { authenticatedFetch } from "./auth";

export type {
  BusinessDocument,
  DocumentDetail,
  DocumentEvent,
  DocumentLineItem,
  DocumentStatus,
  DocumentType,
} from "@shop-keeper/shared-types";

export interface DocumentLineItemPayload {
  description: string;
  sku?: string;
  quantity: string;
  unitPrice: string;
  taxAmount?: string;
  discountAmount?: string;
}

export interface CreateDocumentPayload {
  documentType: DocumentType;
  documentNumber: string;
  recipientOrganizationId: string;
  issueDate: string;
  dueDate?: string;
  currency: string;
  notes?: string;
  items: DocumentLineItemPayload[];
}

export async function listDocuments(
  accessToken: string,
  organizationId: string,
  filters: {
    direction?: "all" | "sent" | "received";
    status?: DocumentStatus;
    documentType?: DocumentType;
  } = {},
): Promise<BusinessDocument[]> {
  const params = new URLSearchParams();
  if (filters.direction) {
    params.set("direction", filters.direction);
  }
  if (filters.status) {
    params.set("status", filters.status);
  }
  if (filters.documentType) {
    params.set("documentType", filters.documentType);
  }
  const query = params.toString();
  const response = await authenticatedFetch(
    `/api/documents/organizations/${organizationId}${query ? `?${query}` : ""}`,
    accessToken,
  );
  return (await response.json()) as BusinessDocument[];
}

export async function getDocumentDetail(
  accessToken: string,
  organizationId: string,
  documentId: string,
): Promise<DocumentDetail> {
  const response = await authenticatedFetch(
    `/api/documents/organizations/${organizationId}/${documentId}`,
    accessToken,
  );
  return (await response.json()) as DocumentDetail;
}

export async function createDocumentDraft(
  accessToken: string,
  organizationId: string,
  payload: CreateDocumentPayload,
  idempotencyKey?: string,
): Promise<DocumentDetail> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (idempotencyKey) {
    headers["Idempotency-Key"] = idempotencyKey;
  }
  const response = await authenticatedFetch(
    `/api/documents/organizations/${organizationId}`,
    accessToken,
    {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    },
  );
  return (await response.json()) as DocumentDetail;
}

export async function sendDocument(
  accessToken: string,
  organizationId: string,
  documentId: string,
  note?: string,
  idempotencyKey?: string,
): Promise<DocumentDetail> {
  return postDocumentAction(
    accessToken,
    `/api/documents/organizations/${organizationId}/${documentId}/send`,
    note ? { note } : {},
    idempotencyKey,
  );
}

export async function acknowledgeDocument(
  accessToken: string,
  organizationId: string,
  documentId: string,
  note?: string,
  idempotencyKey?: string,
): Promise<DocumentDetail> {
  return postDocumentAction(
    accessToken,
    `/api/documents/organizations/${organizationId}/${documentId}/acknowledge`,
    note ? { note } : {},
    idempotencyKey,
  );
}

export async function rejectDocument(
  accessToken: string,
  organizationId: string,
  documentId: string,
  reason: string,
  idempotencyKey?: string,
): Promise<DocumentDetail> {
  return postDocumentAction(
    accessToken,
    `/api/documents/organizations/${organizationId}/${documentId}/reject`,
    { reason },
    idempotencyKey,
  );
}

export async function cancelDocument(
  accessToken: string,
  organizationId: string,
  documentId: string,
  note?: string,
  idempotencyKey?: string,
): Promise<DocumentDetail> {
  return postDocumentAction(
    accessToken,
    `/api/documents/organizations/${organizationId}/${documentId}/cancel`,
    note ? { note } : {},
    idempotencyKey,
  );
}

async function postDocumentAction(
  accessToken: string,
  path: string,
  body: object,
  idempotencyKey?: string,
): Promise<DocumentDetail> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (idempotencyKey) {
    headers["Idempotency-Key"] = idempotencyKey;
  }
  const response = await authenticatedFetch(path, accessToken, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  return (await response.json()) as DocumentDetail;
}
