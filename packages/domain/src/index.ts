export type EntityId = string & { readonly __entityId: unique symbol };

const DECIMAL_SCALE = 4;
const SCALE_FACTOR = 10_000n;
const DECIMAL_PATTERN = /^\d+(?:\.\d{1,4})?$/;

/**
 * Parses a non-negative decimal string with up to 4 decimal places into scaled
 * BigInt units (10^-4). Rejects malformed, negative, or overly precise input.
 */
export function parseDecimalAmount(value: string, fieldName = "amount"): bigint {
  const trimmed = value.trim();
  if (!DECIMAL_PATTERN.test(trimmed)) {
    throw new Error(
      `${fieldName} must be a non-negative decimal with at most ${DECIMAL_SCALE} decimal places.`,
    );
  }
  const [wholePart = "0", fracPart = ""] = trimmed.split(".");
  const paddedFrac = fracPart.padEnd(DECIMAL_SCALE, "0");
  return BigInt(wholePart) * SCALE_FACTOR + BigInt(paddedFrac);
}

/**
 * Formats a scaled BigInt amount back to a normalized decimal string with 4
 * fractional digits (matching PostgreSQL NUMERIC(19, 4)).
 */
export function formatDecimalAmount(scaled: bigint): string {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const whole = abs / SCALE_FACTOR;
  const frac = (abs % SCALE_FACTOR).toString().padStart(DECIMAL_SCALE, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${frac}`;
}

export interface LineAmountInput {
  quantity: string;
  unitPrice: string;
  taxAmount?: string;
  discountAmount?: string;
}

export interface ComputedLineAmounts {
  quantity: string;
  unitPrice: string;
  taxAmount: string;
  discountAmount: string;
  lineSubtotal: string;
  lineTotal: string;
}

/**
 * Computes exact line-item subtotal and total using 4-decimal fixed-point math.
 * Quantity * unitPrice is rounded half-up to 4 decimal places before applying
 * tax and discount.
 */
export function computeLineAmounts(input: LineAmountInput): ComputedLineAmounts {
  const qty = parseDecimalAmount(input.quantity, "quantity");
  if (qty <= 0n) {
    throw new Error("quantity must be greater than zero.");
  }
  const unitPrice = parseDecimalAmount(input.unitPrice, "unitPrice");
  const tax = parseDecimalAmount(input.taxAmount ?? "0", "taxAmount");
  const discount = parseDecimalAmount(
    input.discountAmount ?? "0",
    "discountAmount",
  );

  const product = qty * unitPrice;
  const lineSubtotal = (product + SCALE_FACTOR / 2n) / SCALE_FACTOR;
  if (discount > lineSubtotal + tax) {
    throw new Error("discountAmount cannot exceed line subtotal plus tax.");
  }
  const lineTotal = lineSubtotal + tax - discount;

  return {
    quantity: formatDecimalAmount(qty),
    unitPrice: formatDecimalAmount(unitPrice),
    taxAmount: formatDecimalAmount(tax),
    discountAmount: formatDecimalAmount(discount),
    lineSubtotal: formatDecimalAmount(lineSubtotal),
    lineTotal: formatDecimalAmount(lineTotal),
  };
}

export interface ComputedDocumentTotals {
  subtotalAmount: string;
  taxTotalAmount: string;
  discountTotalAmount: string;
  totalAmount: string;
  lines: ComputedLineAmounts[];
}

export function computeDocumentTotals(
  items: LineAmountInput[],
): ComputedDocumentTotals {
  if (items.length === 0) {
    throw new Error("A document must include at least one line item.");
  }

  let subtotal = 0n;
  let taxTotal = 0n;
  let discountTotal = 0n;
  let grandTotal = 0n;

  const lines = items.map((item) => {
    const computed = computeLineAmounts(item);
    subtotal += parseDecimalAmount(computed.lineSubtotal);
    taxTotal += parseDecimalAmount(computed.taxAmount);
    discountTotal += parseDecimalAmount(computed.discountAmount);
    grandTotal += parseDecimalAmount(computed.lineTotal);
    return computed;
  });

  return {
    subtotalAmount: formatDecimalAmount(subtotal),
    taxTotalAmount: formatDecimalAmount(taxTotal),
    discountTotalAmount: formatDecimalAmount(discountTotal),
    totalAmount: formatDecimalAmount(grandTotal),
    lines,
  };
}
