import { BadRequestException } from "@nestjs/common";

const DECIMAL_SCALE = 4;
const SCALE_FACTOR = 10_000n;
const DECIMAL_PATTERN = /^\d+(?:\.\d{1,4})?$/;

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

export interface ComputedDocumentTotals {
  subtotalAmount: string;
  taxTotalAmount: string;
  discountTotalAmount: string;
  totalAmount: string;
  lines: ComputedLineAmounts[];
}

export function parseDecimalAmount(value: string, fieldName: string): bigint {
  const trimmed = value.trim();
  if (!DECIMAL_PATTERN.test(trimmed)) {
    throw new BadRequestException(
      `${fieldName} must be a non-negative decimal with at most ${DECIMAL_SCALE} decimal places.`,
    );
  }
  const [wholePart = "0", fracPart = ""] = trimmed.split(".");
  return (
    BigInt(wholePart) * SCALE_FACTOR +
    BigInt(fracPart.padEnd(DECIMAL_SCALE, "0"))
  );
}

export function formatDecimalAmount(scaled: bigint): string {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const whole = abs / SCALE_FACTOR;
  const frac = (abs % SCALE_FACTOR).toString().padStart(DECIMAL_SCALE, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${frac}`;
}

/**
 * Computes line-item and document totals in 4-decimal fixed-point arithmetic.
 */
export function computeDocumentTotals(
  items: LineAmountInput[],
): ComputedDocumentTotals {
  if (items.length === 0) {
    throw new BadRequestException(
      "A document must include at least one line item.",
    );
  }

  let subtotal = 0n;
  let taxTotal = 0n;
  let discountTotal = 0n;
  let total = 0n;

  const lines = items.map((item, index) => {
    const lineLabel = `items[${index}]`;
    const qty = parseDecimalAmount(item.quantity, `${lineLabel}.quantity`);
    if (qty <= 0n) {
      throw new BadRequestException(
        `${lineLabel}.quantity must be greater than zero.`,
      );
    }
    const unitPrice = parseDecimalAmount(
      item.unitPrice,
      `${lineLabel}.unitPrice`,
    );
    const tax = parseDecimalAmount(
      item.taxAmount ?? "0",
      `${lineLabel}.taxAmount`,
    );
    const discount = parseDecimalAmount(
      item.discountAmount ?? "0",
      `${lineLabel}.discountAmount`,
    );

    const lineSubtotal = (qty * unitPrice + SCALE_FACTOR / 2n) / SCALE_FACTOR;
    if (discount > lineSubtotal + tax) {
      throw new BadRequestException(
        `${lineLabel}.discountAmount cannot exceed line subtotal plus tax.`,
      );
    }
    const lineTotal = lineSubtotal + tax - discount;

    subtotal += lineSubtotal;
    taxTotal += tax;
    discountTotal += discount;
    total += lineTotal;

    return {
      quantity: formatDecimalAmount(qty),
      unitPrice: formatDecimalAmount(unitPrice),
      taxAmount: formatDecimalAmount(tax),
      discountAmount: formatDecimalAmount(discount),
      lineSubtotal: formatDecimalAmount(lineSubtotal),
      lineTotal: formatDecimalAmount(lineTotal),
    };
  });

  return {
    subtotalAmount: formatDecimalAmount(subtotal),
    taxTotalAmount: formatDecimalAmount(taxTotal),
    discountTotalAmount: formatDecimalAmount(discountTotal),
    totalAmount: formatDecimalAmount(total),
    lines,
  };
}
