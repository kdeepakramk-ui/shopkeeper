import { z } from "zod";

export const apiErrorSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  requestId: z.string().optional(),
});

export type ApiErrorInput = z.infer<typeof apiErrorSchema>;

export const documentTypeSchema = z.enum([
  "invoice",
  "purchase_order",
  "quotation",
  "receipt",
  "credit_note",
]);

export const documentStatusSchema = z.enum([
  "draft",
  "sent",
  "delivered",
  "acknowledged",
  "rejected",
  "cancelled",
]);

export const decimalStringSchema = z
  .string()
  .trim()
  .regex(/^\d+(?:\.\d{1,4})?$/, "Must be a non-negative decimal (up to 4 decimals).");

export const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Must be an ISO date (YYYY-MM-DD).");

export const documentLineItemInputSchema = z.object({
  description: z.string().trim().min(1).max(300),
  sku: z.string().trim().max(80).optional(),
  quantity: decimalStringSchema,
  unitPrice: decimalStringSchema,
  taxAmount: decimalStringSchema.optional(),
  discountAmount: decimalStringSchema.optional(),
});

export const createDocumentInputSchema = z.object({
  documentType: documentTypeSchema,
  documentNumber: z.string().trim().min(1).max(80),
  recipientOrganizationId: z.string().uuid(),
  issueDate: isoDateSchema,
  dueDate: isoDateSchema.optional(),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter ISO 4217 code."),
  notes: z.string().trim().max(2000).optional(),
  items: z.array(documentLineItemInputSchema).min(1).max(200),
});

export type CreateDocumentInput = z.infer<typeof createDocumentInputSchema>;
