import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { classifyClubPayment, verifyKashPay } from '../lib/kashpay-access.mjs';

const secret = 'mock-only-no-production-key';
const principal = 'fixture-club-main';
const promotion = 'fixture-club-promotion';
const premium = 'fixture-premium';
function fixture(offer = principal, price = 6700, details = {}, event = 'order.paid') {
  return Buffer.from(JSON.stringify({ event, data: {
    id: 'fixture-1', customer: {email: ' Buyer@example.invalid '}, currency: 'EUR',
    status:'paid', offers:[{id:offer,type:'main',price}], ...details
  }}));
}
const sig = body => 'sha256='+createHmac('sha256',secret).update(body).digest('hex');
const offers = new Map([[principal,6700],[promotion,3500]]);
const run = body => classifyClubPayment(body,sig(body),secret,offers);

test('both approved Club offers identify the same entitlement', () => {
  const expected = {kind:'club_payment',orderId:'fixture-1',email:'buyer@example.invalid'};
  assert.deepEqual(run(fixture()),expected);
  assert.deepEqual(run(fixture(promotion,3500)),expected);
});
test('Premium, unsupported currency, wrong price and failed payment give no Club access', () => {
  for(const body of [fixture(premium,7500),fixture(principal,3500),fixture(principal,6700,{currency:'USD'}),fixture(principal,6700,{status:'failed'}),fixture(principal,6700,{},'order.failed')]) {
    assert.deepEqual(run(body),{kind:'ignored'});
  }
});
test('signature must validate over exact raw bytes', () => {
  const b = fixture(), a = Buffer.from(b.toString()+' ');
  assert.equal(verifyKashPay(a,sig(b),secret),false);
  assert.deepEqual(classifyClubPayment(b,null,secret),{kind:'invalid_signature'});
});
