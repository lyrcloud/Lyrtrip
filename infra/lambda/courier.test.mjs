// node --test infra/lambda/courier.test.mjs — banned items, and cancelling a courier with fake DoorDash, Stripe and MongoDB
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canCancel, cancelDelivery, prohibitedItem } from './courier.mjs';
import { reverseRewards } from './rewards.mjs';

test('banned items are caught, everyday ones are not', () => {
  for (const d of ['2 bottles of wine', 'Food order: burger and a beer', 'vape', 'my prescription', 'cash', 'handgun', 'fireworks']) assert.ok(prohibitedItem(d), d);
  for (const d of ['House keys', 'Food order: Order #482, hot food', 'root beer', 'beer-battered fish', 'wine glasses', 'glue gun', 'bath bombs', 'cashmere sweater', 'gum', 'seaweed salad', 'ginger beer']) assert.equal(prohibitedItem(d), null, d);
});

const booking = extra => ({ _id: 'abcdef1234567890', stripeSessionId: 's1', status: 'active', courierProvider: 'doordash', providerStatus: 'created', courierDeliveryId: 'd1', paymentIntent: 'pi_1', ...extra });

function setup(row, { live = 'created', cancelError, refundError } = {}) {
  const log = [];
  const coll = {
    async findOne() { return row && structuredClone(row); },
    async updateOne(filter, u) {
      if (filter.status?.$ne === row.status) return { modifiedCount: 0 };
      Object.assign(row, u.$set, u.$addToSet && { emailed: u.$addToSet.trackingEmailed });
      return { modifiedCount: 1 };
    },
  };
  const deps = {
    json: (statusCode, body) => ({ statusCode, body }), db: { collection: () => coll }, sessionId: 's1',
    stripe: { refunds: { create: async (p, o) => { if (refundError) throw refundError; log.push(['refund', p.payment_intent, o.idempotencyKey]); } } },
    fetchDelivery: async () => ({ s: live }),
    cancelWithCourier: async id => { if (cancelError) throw cancelError; log.push(['cancel', id]); },
    deliveryResult: (_, d) => ({ providerStatus: d.s, status: d.s === 'cancelled' ? 'canceled' : 'active' }),
    receipt: b => ({ success: true, status: b.status }),
    rewards: { reverseRewards: async () => { log.push(['rewards']); } }, notify: async () => { log.push(['email']); },
  };
  return { log, deps };
}

test('cancels, refunds once, reverses rewards and emails', async () => {
  const row = booking();
  const { log, deps } = setup(row);
  assert.deepEqual(await cancelDelivery(deps), { statusCode: 200, body: { success: true, status: 'refunded' } });
  assert.deepEqual(log, [['cancel', 'd1'], ['refund', 'pi_1', 'delivery-cancel-abcdef1234567890'], ['rewards'], ['email']]);
  assert.equal(row.emailed, 'canceled');
  await cancelDelivery(deps);
  assert.equal(log.length, 4);
});

test('never refunds when the courier did not cancel', async () => {
  const err = (status, message) => Object.assign(new Error(message), { status });
  for (const [row, opts, code] of [
    [booking(), { live: 'confirmed' }, 409],
    [booking(), { cancelError: err(409, 'Delivery is still being processed, try again in 1 minute') }, 409],
    [booking(), { cancelError: err(409, 'Cancel is not allowed') }, 409],
    [booking(), { cancelError: err(500, 'down') }, 502],
    [booking({ courierProvider: 'uber', providerStatus: 'pending' }), {}, 409],
    [booking({ status: 'delivered', providerStatus: 'delivered' }), {}, 409],
    [booking({ status: 'canceled', providerStatus: 'cancelled' }), { live: 'cancelled' }, 409],
    [null, {}, 404],
  ]) {
    const { log, deps } = setup(row, opts);
    assert.equal((await cancelDelivery(deps)).statusCode, code);
    assert.ok(!log.some(([k]) => k === 'refund'));
  }
});

test('a failed refund can be retried after the courier has cancelled', async () => {
  const row = booking();
  assert.equal((await cancelDelivery(setup(row, { refundError: new Error('stripe down') }).deps)).statusCode, 502);
  assert.equal(row.status, 'active');
  row.status = 'canceled'; row.providerStatus = 'cancelled';  // what a page refresh would record
  const second = setup(row, { live: 'cancelled' });
  assert.equal((await cancelDelivery(second.deps)).statusCode, 200);
  assert.deepEqual(second.log.map(l => l[0]), ['refund', 'rewards', 'email']);
});

test('canCancel stops once a courier is assigned', () => {
  assert.equal(canCancel(booking()), true);
  assert.equal(canCancel(booking({ providerStatus: 'confirmed' })), false);
});

test('reversing rewards takes back earned points and returns spent ones, once', async () => {
  const b = { _id: 1, credits: { reserved: true, earned: true, sub: 'u', total: 20, couponCents: 0, points: 300, awarded: [{ sub: 'u', points: 17 }, { sub: 'aff', points: 100 }] } };
  const coll = { async findOneAndUpdate(f, u) {
    if (b.credits.released || ('credits.reserved' in f && b.credits.earned)) return null;
    b.credits.released = u.$set['credits.released'];
    return b;
  } };
  const calls = [];
  const db = { collection: () => ({ async updateOne(f, u) { calls.push([f._id, u.$inc]); return { matchedCount: 1 }; } }) };
  assert.equal(await reverseRewards(db, coll, 1, 'x'), true);
  assert.deepEqual(calls, [
    ['u', { points_balance: -17, bookings_paid: -1, spent_cents: -1700, points_lifetime: -17 }],
    ['aff', { points_balance: -100, referral_orders: -1, referral_points: -100, points_lifetime: -100 }],
    ['u', { points_balance: 300 }],
  ]);
  assert.equal(await reverseRewards(db, coll, 1, 'x'), false);
});
