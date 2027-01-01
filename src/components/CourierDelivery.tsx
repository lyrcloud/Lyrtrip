'use client';

import { useState } from 'react';
import CheckoutExtras from '@/components/CheckoutExtras';
import { ContactFields, fieldClass as input, fieldLabelClass as label, PlaceField, useContact, useFromPlace } from '@/components/ServiceFields';
import type { AuthenticatedUser } from '@/lib/auth';
import { NO_PLACE, type Place } from '@/lib/place';
import { getReferral, idTokenOrNull, type CheckoutExtrasValue, type RewardsQuote } from '@/lib/rewards';

interface Quote { price: number; currency: string; pickupMinutes: number | null; totalMinutes: number | null }

const SIZES: [string, string][] = [['small', 'Small (fits in a bag)'], ['medium', 'Medium (a box)'], ['large', 'Large (needs a car)'], ['xlarge', 'Extra large']];

// Same-day courier delivery, booked and paid on Lyrtrip (the courier partner's fee + 10%). With `food`, the courier
// collects a meal the customer has already ordered and paid for at a restaurant, and brings it to them.
// Only two places, what it is and who is at the other end: the address parts come from the places.
export default function CourierDelivery({ user, food = false }: { user: AuthenticatedUser | null; food?: boolean }) {
  // Sending starts from where the customer is; food comes to where they are
  const [shared, setShared] = useFromPlace();
  const [other, setOther] = useState<Place>(NO_PLACE);
  const [from, to] = food ? [other, shared] : [shared, other];
  const contact = useContact(user);
  const [them, setThem] = useState({ name: '', phone: '' });
  const [note, setNote] = useState('');
  const [item, setItem] = useState({ description: '', size: 'small' });
  const [leaveAtDoor, setLeaveAtDoor] = useState(false);
  const [agree, setAgree] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [extras, setExtras] = useState<CheckoutExtrasValue>({ couponCode: '', giftCardCode: '', usePoints: false });
  const [extrasQuote, setExtrasQuote] = useState<RewardsQuote | null>(null);
  const [loading, setLoading] = useState<'quote' | 'pay' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const baseUrl = (process.env.NEXT_PUBLIC_SEARCH_LAMBDA_URL ?? '').replace(/\/$/, '');
  const stale = () => { setQuote(null); setError(null); };
  const me = contact.contact;
  const stop = (place: Place, who: { name: string; phone: string }, notes: string) => ({
    name: who.name.trim(), phone: who.phone, notes, line2: '',
    line1: place.parts?.line1 ?? '', city: place.parts?.city ?? '', state: place.parts?.state ?? '', postalCode: place.parts?.postalCode ?? '', country: place.parts?.country ?? '',
  });
  const payload = () => {
    const description = item.description.trim();
    const theirs = { name: food ? from.name ?? 'Restaurant' : them.name, phone: them.phone };
    return {
      pickup: food ? stop(from, theirs, description) : stop(from, me, ''),
      dropoff: food ? stop(to, me, note) : stop(to, theirs, note),
      item: { size: item.size, value: 0, description: food ? `Food order: ${description}` : description },
    };
  };
  const problem = () => {
    for (const [place, side] of [[from, food ? 'restaurant' : 'pickup'], [to, 'delivery']] as const) {
      if (!place.label.trim()) return `Choose the ${side} location`;
      if (!place.parts?.line1 || !place.parts.city) return `Pick the ${side} address from the list, with its street and number, so the courier can find it`;
    }
    if (!item.description.trim()) return food ? 'Enter your order number or name' : 'Say what the courier is carrying';
    return null;
  };

  const getQuote = async () => {
    const missing = problem();
    if (missing) { setError(missing); return; }
    setLoading('quote');
    setError(null);
    try {
      const res = await fetch(`${baseUrl}/api/delivery/quote`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload()) });
      const data = await res.json().catch(() => ({}));
      if (data.price) { setQuote(data); contact.save(); }
      else setError(data.error ?? 'No courier is available for this delivery right now.');
    } catch {
      setError('Could not get a price right now. Please try again.');
    } finally {
      setLoading(null);
    }
  };

  const pay = async () => {
    if (!quote) return;
    if (!agree) { setError('Please confirm the item is allowed.'); return; }
    setLoading('pay');
    setError(null);
    try {
      const res = await fetch(`${baseUrl}/api/delivery/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload(), email: me.email, leaveAtDoor, agreeProhibited: agree, quotedTotal: quote.price,
          ...extras, ref: getReferral(), idToken: await idTokenOrNull(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.url) { window.location.href = data.url; return; }
      if (data.priceChanged && data.totalPrice) setQuote(q => q && { ...q, price: data.totalPrice });
      setError(data.error ?? 'Could not start checkout. Please try again.');
    } catch {
      setError('Could not reach the booking service. Please try again.');
    } finally {
      setLoading(null);
    }
  };

  const due = extrasQuote && quote && extrasQuote.listedTotal === quote.price ? extrasQuote.amountDue : quote?.price;
  const fmt = (n: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency: quote?.currency ?? 'USD' }).format(n);

  return (
    <div className="rounded-2xl border-2 border-emerald-100 bg-emerald-50/30 p-4 sm:p-5 mb-8 space-y-4">
      <div className="flex items-center gap-3">
        <span className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center text-xl">{food ? '🍱' : '🛵'}</span>
        <div>
          <h3 className="text-lg font-bold text-gray-900">{food ? 'Food delivery from any restaurant' : 'Send anything across town'}</h3>
          <p className="text-sm text-gray-600">{food
            ? 'Order and pay at the restaurant for pickup, then a Lyrtrip courier collects it and brings it to you, usually within the hour.'
            : 'A courier picks it up and delivers it today, usually within the hour. Book, pay and track it all here.'}</p>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-3">
        <PlaceField label={food ? 'Restaurant' : 'From'} value={from} nearMe={!food} placeholder={food ? 'Restaurant name or address' : 'Pickup address'}
          onChange={p => { (food ? setOther : setShared)(p); stale(); }} />
        <PlaceField label={food ? 'Bring it to' : 'To'} value={to} nearMe={food} placeholder="Delivery address"
          onChange={p => { (food ? setShared : setOther)(p); stale(); }} />
      </div>
      <div className={`grid gap-3 ${food ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
        <label className="block"><span className={label}>{food ? 'Order number or name' : 'What is it?'}</span>
          <input className={input} maxLength={80} placeholder={food ? 'e.g. #482 under Priya' : 'e.g. House keys'} value={item.description} onChange={e => { setItem({ ...item, description: e.target.value }); stale(); }} /></label>
        {!food && <label className="block"><span className={label}>Who gets it?</span>
          <input className={input} maxLength={60} placeholder="Their name" value={them.name} onChange={e => { setThem({ ...them, name: e.target.value }); stale(); }} /></label>}
        <label className="block"><span className={label}>{food ? 'Restaurant phone' : 'Their phone'}</span>
          <input className={input} type="tel" placeholder="+1 718 555 0100" value={them.phone} onChange={e => { setThem({ ...them, phone: e.target.value }); stale(); }} /></label>
      </div>
      <ContactFields state={contact} />
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Size">
        {SIZES.map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={item.size === v} onClick={() => { setItem({ ...item, size: v }); stale(); }}
            className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${item.size === v ? 'bg-emerald-600 text-white' : 'bg-white text-gray-700 ring-1 ring-gray-200'}`}>{l}</button>
        ))}
      </div>

      <button onClick={getQuote} disabled={loading !== null}
        className="w-full sm:w-auto px-6 py-3 rounded-xl bg-emerald-600 text-white font-semibold hover:bg-emerald-700 disabled:opacity-60">
        {loading === 'quote' ? 'Finding a courier…' : 'Get a price →'}
      </button>

      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700">{error}</div>}

      {quote && (
        <div className="rounded-2xl border border-gray-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-sm text-gray-500">Lyrtrip courier, all fees included</p>
              <p className="text-3xl font-bold text-gray-900">{fmt(quote.price)}</p>
            </div>
            <p className="text-sm text-gray-600">
              {quote.pickupMinutes != null && <>Pickup in ~{quote.pickupMinutes} min</>}
              {quote.totalMinutes != null && <> · delivered in ~{quote.totalMinutes} min</>}
            </p>
          </div>
          <CheckoutExtras kind="delivery" listedTotal={quote.price} currency={quote.currency} signedIn={!!user}
            value={extras} onChange={v => { setExtras(v); setError(null); }} onQuote={setExtrasQuote} />
          <label className="block"><span className={label}>Apartment or note for the courier (optional)</span>
            <input className={input} maxLength={280} placeholder="e.g. Apt 4B, buzz twice" value={note} onChange={e => setNote(e.target.value)} /></label>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={leaveAtDoor} onChange={e => setLeaveAtDoor(e.target.checked)} />
            Leave at the door if nobody answers (otherwise the courier brings it back)
          </label>
          <label className="flex items-start gap-2 text-sm text-gray-700">
            <input type="checkbox" className="mt-1" checked={agree} onChange={e => setAgree(e.target.checked)} />
            <span>The item is legal and allowed (no alcohol, tobacco, weapons, cash, medicines or hazardous goods), and is ready for pickup now.</span>
          </label>
          <button onClick={pay} disabled={loading !== null}
            className="w-full py-3 rounded-xl bg-black text-white font-semibold hover:bg-gray-800 disabled:opacity-60">
            {loading === 'pay' ? 'Opening checkout…' : `Pay ${fmt(due ?? quote.price)} and book courier →`}
          </button>
        </div>
      )}
    </div>
  );
}
