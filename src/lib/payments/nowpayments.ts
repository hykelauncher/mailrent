import crypto from "node:crypto";

/**
 * ---------------------------------------------------------------------------
 * VERIFY BEFORE PRODUCTION
 * ---------------------------------------------------------------------------
 * This wraps NOWPayments' hosted-invoice flow from training knowledge, not a
 * freshly-fetched copy of their docs (their API reference is a dynamic page
 * that couldn't be scraped while building this). Before accepting real money:
 *
 *   1. Confirm POST /v1/invoice request/response shape against
 *      https://documenter.getpostman.com/view/7907941 (NOWPayments API docs).
 *   2. Confirm the IPN callback payload fields and the signature scheme
 *      (currently assumed: header `x-nowpayments-sig`, HMAC-SHA512 over the
 *      JSON body with keys sorted alphabetically at every level, using your
 *      IPN Secret Key from the NOWPayments dashboard).
 *   3. Test with a real sandbox/small payment before opening this up to
 *      customers.
 * ---------------------------------------------------------------------------
 */

const NOWPAYMENTS_API = "https://api.nowpayments.io/v1";

export async function createNowPaymentsInvoice(opts: {
  amountCents: number;
  currency: string;
  orderId: string;
  description: string;
  ipnUrl: string;
  successUrl: string;
  cancelUrl: string;
}): Promise<{ id: string; invoice_url: string }> {
  const apiKey = process.env.NOWPAYMENTS_API_KEY;
  if (!apiKey) throw new Error("NOWPAYMENTS_API_KEY env var is not set");

  const res = await fetch(`${NOWPAYMENTS_API}/invoice`, {
    method: "POST",
    headers: { "x-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      price_amount: opts.amountCents / 100,
      price_currency: opts.currency.toLowerCase(),
      order_id: opts.orderId,
      order_description: opts.description,
      ipn_callback_url: opts.ipnUrl,
      success_url: opts.successUrl,
      cancel_url: opts.cancelUrl,
    }),
  });

  if (!res.ok) {
    throw new Error(`NOWPayments invoice creation failed: ${res.status} ${await res.text()}`);
  }
  return res.json();
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value !== null && typeof value === "object") {
    return Object.keys(value as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((acc, key) => {
        acc[key] = sortKeysDeep((value as Record<string, unknown>)[key]);
        return acc;
      }, {});
  }
  return value;
}

export function verifyNowPaymentsSignature(rawBody: string, signatureHeader: string | null): boolean {
  const secret = process.env.NOWPAYMENTS_IPN_SECRET;
  if (!secret || !signatureHeader) return false;

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return false;
  }

  const canonical = JSON.stringify(sortKeysDeep(parsed));
  const expected = crypto.createHmac("sha512", secret).update(canonical).digest("hex");

  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(signatureHeader, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
