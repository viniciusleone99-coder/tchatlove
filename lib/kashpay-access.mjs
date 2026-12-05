import { createHmac, timingSafeEqual } from 'node:crypto';

const paidEvents = new Set(['order.paid', 'subscription.created', 'subscription.renewed']);

// Use the exact raw HTTP body. Never trust a browser redirect as proof of payment.
export function verifyKashPay(body, signature, secret) {
  if (!Buffer.isBuffer(body) || body.length > 256 * 1024 ||
      typeof secret !== 'string' || !secret ||
      typeof signature !== 'string' || !/^sha256=[0-9a-f]{64}$/i.test(signature)) {
    return false;
  }
  const expected = createHmac('sha256', secret).update(body).digest();
  return timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'));
}

// Classifier only. The receiver must store an idempotent entitlement, record lifecycle
// events, and authenticate the same buyer before serving any paid Club content.
export function classifyClubPayment(body, signature, secret, clubOffers) {
  if (!verifyKashPay(body, signature, secret)) return { kind: 'invalid_signature' };
  let item;
  try { item = JSON.parse(body.toString('utf8')); } catch { return { kind: 'invalid_payload' }; }
  const data = item?.data;
  if (!paidEvents.has(item?.event) || data?.status !== 'paid' || data?.currency !== 'EUR') {
    return { kind: 'ignored' };
  }
  if (!(clubOffers instanceof Map)) return { kind: 'not_configured' };
  if (!Array.isArray(data.offers) || !data.offers.some(o =>
      o?.type === 'main' && clubOffers.has(o.id) && clubOffers.get(o.id) === o.price)) {
    return { kind: 'ignored' };
  }
  const orderId = typeof data.id === 'string' ? data.id.trim() : '';
  const email = typeof data.customer?.email === 'string' ? data.customer.email.trim().toLowerCase() : '';
  if (!orderId || orderId.length > 160 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { kind: 'invalid_payload' };
  }
  return { kind: 'club_payment', orderId, email };
}
