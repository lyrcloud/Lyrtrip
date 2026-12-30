// Courier rules shared by the Dash tab and the partner API: what couriers may not carry, and
// cancelling a delivery before a courier is assigned (DoorDash requires both for production access).

// Everyday things whose names contain a banned word
const HARMLESS = /\b(?:root|ginger|butter)[ -]?beers?\b|\bbeer[ -]batter(?:ed)?\b|\b(?:non[ -]?alcoholic|alcohol[ -]free)(?: (?:beers?|wines?|drinks?|cocktails?))?\b|\b(?:beer|wine|whiske?y|champagne|cocktail) (?:glass(?:es)?|mugs?|rack|opener|vinegar|sauce)\b|\b(?:glue|heat|nail|staple|massage|water|nerf|toy) guns?\b|\bbath bombs?\b/gi;
const BANNED = [
  ['alcohol', /\b(?:alcohol|liquors?|beers?|wines?|vodka|whiske?ys?|tequila|champagne|prosecco)\b/i],
  ['tobacco or vapes', /\b(?:tobacco|cigarettes?|cigars?|vapes?|e-?cig(?:arette)?s?|nicotine|hookah)\b/i],
  ['drugs', /\b(?:cannabis|marijuana|weed|thc|cocaine|heroin|meth|mdma|ecstasy|fentanyl|illegal drugs?)\b/i],
  ['medicines', /\b(?:prescriptions?|medicines?|medications?|opioids?|oxycodone|xanax|adderall)\b/i],
  ['weapons', /\b(?:weapons?|guns?|firearms?|pistols?|rifles?|shotguns?|handguns?|ammo|ammunition|bullets|tasers?)\b/i],
  ['explosives or hazardous goods', /\b(?:explosives?|fireworks?|firecrackers?|grenades?|bombs?|dynamite|gasoline|petrol|propane|hazmat|hazardous)\b/i],
  ['cash', /\b(?:cash|banknotes?)\b/i],
];

// The kind of banned goods a description names, or null. The customer's own confirmation still applies:
// a description can't show everything.
export function prohibitedItem(description) {
  const text = String(description ?? '').replace(HARMLESS, ' ');
  return BANNED.find(([, re]) => re.test(text))?.[0] ?? null;
}

// Only DoorDash deliveries can be cancelled here, and only until a Dasher is assigned
export const canCancel = b => b.status === 'active' && b.courierProvider === 'doordash' && b.providerStatus === 'created';

const refundedMessage = id => `Your delivery was cancelled and your payment has been refunded in full. Refunds usually take 5 to 10 days to appear. Order ID: ${id}`;

// Cancels with the courier first, then refunds. Every step can be repeated, so a retry after a failure
// finishes the job: the courier reports it as already cancelled, and Stripe dedupes on the key.
export async function cancelDelivery({ json, db, stripe, sessionId, fetchDelivery, cancelWithCourier, deliveryResult, receipt, rewards, notify }) {
  const coll = db.collection('deliveries');
  const b = await coll.findOne({ stripeSessionId: String(sessionId || 'none') });
  if (!b) return json(404, { error: 'Delivery not found' });
  if (b.status === 'refunded') return json(200, receipt(b));
  const id = String(b._id);
  const tooLate = `A courier is already on this delivery, so it can't be cancelled here. Contact support@lyrtrip.com with order ID ${id}.`;
  const retry = b.cancelRequestedAt && ['active', 'canceled'].includes(b.status);
  if (!retry && !canCancel(b)) return json(409, { error: tooLate });

  try {
    // What the courier says now, not what the last refresh saw
    const live = deliveryResult('doordash', await fetchDelivery(b.courierDeliveryId));
    if (live.status !== 'canceled') {
      if (live.providerStatus !== 'created') return json(409, { error: tooLate });
      await coll.updateOne({ _id: b._id }, { $set: { cancelRequestedAt: new Date().toISOString() } });
      await cancelWithCourier(b.courierDeliveryId);
    }
  } catch (err) {
    // DoorDash refuses for about the first minute, while it is still processing the delivery
    if (err.status === 409 && /try again/i.test(err.message)) return json(409, { retry: true, error: 'Your courier is still being arranged. Please try cancelling again in a minute.' });
    if (err.status === 409) return json(409, { error: tooLate });
    return json(502, { error: 'Could not cancel the delivery. Please try again.' });
  }

  try {
    await stripe.refunds.create({ payment_intent: b.paymentIntent }, { idempotencyKey: `delivery-cancel-${id}` });
  } catch (err) {
    if (err.code !== 'charge_already_refunded') {
      console.error('Refund of a cancelled delivery failed:', err.message);
      return json(502, { error: `Your delivery is cancelled, but the refund didn't go through. Please try again, or contact support@lyrtrip.com with order ID ${id}.` });
    }
  }
  const now = new Date().toISOString();
  const set = { status: 'refunded', uberStatus: 'canceled', providerStatus: 'cancelled', customerMessage: refundedMessage(id), canceledBy: 'customer', refundedAt: now, updatedAt: now };
  // Marking the "canceled" step as sent stops the tracking sweep telling the customer to ask for a refund
  const done = await coll.updateOne({ _id: b._id, status: { $ne: 'refunded' } }, { $set: set, $addToSet: { trackingEmailed: 'canceled', trackingNotified: 'canceled' } });
  if (done.modifiedCount) {
    await rewards.reverseRewards(db, coll, b._id, `delivery ${id.slice(-8)} was cancelled`).catch(err => console.error('Reversing rewards failed:', err.message));
    await notify({ ...b, ...set });
  }
  return json(200, receipt({ ...b, ...set }));
}
