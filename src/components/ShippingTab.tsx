'use client';

import { useState } from 'react';
import CheckoutExtras from '@/components/CheckoutExtras';
import { ContactFields, fieldClass as input, fieldLabelClass as label, PlaceField, useContact, useFromPlace } from '@/components/ServiceFields';
import type { AuthenticatedUser } from '@/lib/auth';
import { NO_PLACE, type Place } from '@/lib/place';
import { getReferral, idTokenOrNull, type CheckoutExtrasValue, type RewardsQuote } from '@/lib/rewards';
import { LYRPAY_ENABLED } from '@/lib/lyrpay';

interface Rate {
  id: string; courier: string; umbrella: string | null; logo: string | null;
  minDays: number | null; maxDays: number | null; price: number; currency: string; incoterms: string;
}

const CATEGORIES: [string, string][] = [
  ['fashion', 'Clothes & fashion'], ['shoes', 'Shoes'], ['documents', 'Documents'], ['books_collectibles', 'Books & collectibles'],
  ['health_beauty_non_liquid', 'Health & beauty (no liquids)'], ['health_beauty', 'Health & beauty'], ['jewelry', 'Jewelry'], ['watches', 'Watches'],
  ['bags_luggages', 'Bags & luggage'], ['toys', 'Toys'], ['board_games', 'Board games'], ['gaming', 'Gaming'], ['sport_leisure', 'Sport & leisure'],
  ['home_decor', 'Home decor'], ['home_appliances', 'Home appliances'], ['crafts', 'Crafts'], ['pet_accessory', 'Pet accessories'],
  ['dry_food_supplements', 'Dry food & supplements'], ['mobile_phones', 'Mobile phones'], ['tablets', 'Tablets'], ['computers_laptops', 'Computers & laptops'],
  ['cameras', 'Cameras'], ['audio_video', 'Audio & video'], ['accessory_no_battery', 'Accessory (no battery)'], ['accessory_with_battery', 'Accessory (with battery)'],
];

const BOXES: Record<string, { label: string; lengthCm: number; widthCm: number; heightCm: number }> = {
  small: { label: 'Small box · 30×20×10 cm', lengthCm: 30, widthCm: 20, heightCm: 10 },
  medium: { label: 'Medium · 40×30×20 cm', lengthCm: 40, widthCm: 30, heightCm: 20 },
  large: { label: 'Large · 60×40×40 cm', lengthCm: 60, widthCm: 40, heightCm: 40 },
};

// Rates need only the two places, the weight and the box; who and what are asked once a courier is chosen
export default function ShippingTab({ user }: { user: AuthenticatedUser | null }) {
  const [from, setFrom] = useFromPlace();
  const [to, setTo] = useState<Place>(NO_PLACE);
  const [weightKg, setWeightKg] = useState('1');
  const [box, setBox] = useState('small');
  const contact = useContact(user);
  const [them, setThem] = useState({ name: '', phone: '', email: '', unit: '' });
  const [item, setItem] = useState({ description: '', category: 'fashion', value: '' });
  const [rates, setRates] = useState<Rate[] | null>(null);
  const [international, setInternational] = useState(false);
  const [chosen, setChosen] = useState<Rate | null>(null);
  const [agree, setAgree] = useState(false);
  const [extras, setExtras] = useState<CheckoutExtrasValue>({ couponCode: '', giftCardCode: '', usePoints: false });
  const [quote, setQuote] = useState<RewardsQuote | null>(null);
  const [loading, setLoading] = useState<'rates' | 'pay' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const baseUrl = (process.env.NEXT_PUBLIC_SEARCH_LAMBDA_URL ?? '').replace(/\/$/, '');
  const address = (place: Place, who: { name: string; phone: string; email: string }, line2 = '') => ({
    name: who.name, phone: who.phone, email: who.email, company: '', line2,
    line1: place.parts?.line1 ?? '', city: place.parts?.city ?? '', state: place.parts?.state ?? '', postalCode: place.parts?.postalCode ?? '', country: place.parts?.country ?? '',
  });
  const payload = () => {
    const { lengthCm, widthCm, heightCm } = BOXES[box];
    return {
      from: address(from, contact.contact), to: address(to, them, them.unit),
      parcel: { weightKg, lengthCm, widthCm, heightCm, items: [{ description: item.description.trim() || 'Parcel', category: item.category, quantity: 1, value: Number(item.value) || 0 }] },
    };
  };
  // Any change to the shipment means the rates shown are stale
  const touch = () => { setRates(null); setChosen(null); setError(null); };

  const getRates = async () => {
    for (const [place, side] of [[from, 'sending'], [to, 'delivery']] as const) {
      if (!place.parts?.line1 || !place.parts.city) { setError(`Pick the ${side} address from the list, with its street and number`); return; }
    }
    setLoading('rates');
    setError(null);
    setChosen(null);
    try {
      const res = await fetch(`${baseUrl}/api/ship/rates`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload()) });
      const data = await res.json().catch(() => ({}));
      setRates(data.rates ?? []);
      setInternational(!!data.international);
      // The shipping partner's own account messages are not for customers
      if (data.error) setError(/subscription|billing/i.test(data.error) ? 'Parcel shipping is unavailable right now. Please try again later, or use Courier for a delivery across town.' : data.error);
    } catch {
      setError('Could not reach the shipping service. Please try again.');
    } finally {
      setLoading(null);
    }
  };

  const pay = async (payWith?: 'lyrpay') => {
    if (!chosen) return;
    if (item.description.trim().length < 2) { setError("Say what's inside"); return; }
    if (international && !(Number(item.value) > 0)) { setError('Enter what it is worth, for customs'); return; }
    if (!agree) { setError('Please confirm the parcel has no prohibited items.'); return; }
    setLoading('pay');
    setError(null);
    try {
      const res = await fetch(`${baseUrl}/api/ship/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload(), courierServiceId: chosen.id, quotedTotal: chosen.price, agreeProhibited: agree,
          ...extras, ref: getReferral(), idToken: await idTokenOrNull(), ...(payWith && { payWith }),
        }),
      });
      const data = await res.json().catch(() => ({}));
      contact.save();
      if (data.url) { window.location.href = data.url; return; }
      if (data.priceChanged) void getRates();
      setError(data.error ?? 'Could not start checkout. Please try again.');
    } catch {
      setError('Could not reach the shipping service. Please try again.');
    } finally {
      setLoading(null);
    }
  };

  const cheapest = rates?.length ? rates[0].id : null;
  const fastest = rates?.length ? [...rates].sort((a, b) => (a.maxDays ?? 99) - (b.maxDays ?? 99))[0].id : null;
  const amountDue = quote && chosen && quote.listedTotal === chosen.price ? quote.amountDue : chosen?.price;

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-lg font-bold text-gray-900">Send a parcel anywhere</h3>
        <p className="text-sm text-gray-600">Compare live rates from USPS, FedEx, UPS, DHL and more, pay once, and print your label.</p>
      </div>

      <div className="grid md:grid-cols-2 gap-3">
        <PlaceField label="From" value={from} nearMe placeholder="Sender's address" onChange={p => { setFrom(p); touch(); }} />
        <PlaceField label="To" value={to} placeholder="Any address in the world" onChange={p => { setTo(p); touch(); }} />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block w-32"><span className={label}>Weight (kg)</span>
          <input className={input} type="number" min={0.1} max={70} step="0.1" value={weightKg} onChange={e => { setWeightKg(e.target.value); touch(); }} /></label>
        <div className="flex flex-wrap gap-2 pb-1.5" role="radiogroup" aria-label="Box size">
          {Object.entries(BOXES).map(([id, b]) => (
            <button key={id} type="button" role="radio" aria-checked={box === id} onClick={() => { setBox(id); touch(); }}
              className={`rounded-full px-3.5 py-2 text-sm font-semibold ${box === id ? 'bg-btn text-white' : 'bg-white text-gray-700 ring-1 ring-gray-200'}`}>{b.label}</button>
          ))}
        </div>
      </div>

      <button onClick={getRates} disabled={loading !== null}
        className="w-full sm:w-auto px-6 py-3 rounded-xl bg-btn text-white font-semibold hover:bg-btn-hover disabled:opacity-60">
        {loading === 'rates' ? 'Finding couriers…' : 'Compare courier rates →'}
      </button>

      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700">{error}</div>}

      {rates && rates.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm text-gray-600">{rates.length} courier option{rates.length !== 1 ? 's' : ''} · prices include taxes, fuel surcharges and the Lyrtrip service fee</p>
          {rates.map(r => (
            <button key={r.id} type="button" onClick={() => { setChosen(r); setError(null); }}
              className={`w-full flex items-center gap-4 rounded-2xl border p-4 text-left transition ${chosen?.id === r.id ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-100' : 'border-gray-200 bg-white hover:border-gray-300'}`}>
              {r.logo
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={r.logo} alt="" className="w-12 h-12 object-contain rounded-lg bg-white" />
                : <span className="w-12 h-12 rounded-lg bg-gray-100 flex items-center justify-center text-xl">📦</span>}
              <span className="flex-1 min-w-0">
                <span className="block font-semibold text-gray-900 truncate">{r.courier}</span>
                <span className="block text-sm text-gray-500">
                  {r.minDays != null ? `${r.minDays === r.maxDays ? r.minDays : `${r.minDays}–${r.maxDays}`} business days` : 'Delivery time varies'}
                </span>
                <span className="flex gap-1 mt-1">
                  {r.id === cheapest && <span className="text-xs rounded-full bg-emerald-50 text-emerald-700 px-2 py-0.5">Cheapest</span>}
                  {r.id === fastest && <span className="text-xs rounded-full bg-sky-50 text-sky-700 px-2 py-0.5">Fastest</span>}
                </span>
              </span>
              <span className="text-lg font-bold text-gray-900">${r.price.toFixed(2)}</span>
            </button>
          ))}
        </div>
      )}

      {chosen && (
        <div className="rounded-2xl border border-gray-200 p-4 space-y-3">
          <p className="font-semibold text-gray-900">Pay for your {chosen.courier} label</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block"><span className={label}>What&apos;s inside?</span>
              <input className={input} maxLength={100} placeholder="e.g. Cotton T-shirts" value={item.description} onChange={e => setItem({ ...item, description: e.target.value })} /></label>
            <label className="block"><span className={label}>Worth (USD){international ? '' : ', optional'}</span>
              <input className={input} type="number" min={0} max={10000} value={item.value} onChange={e => setItem({ ...item, value: e.target.value })} /></label>
            {international && <label className="block sm:col-span-2"><span className={label}>Type of goods, for customs</span>
              <select className={input} value={item.category} onChange={e => setItem({ ...item, category: e.target.value })}>
                {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select></label>}
            {([['name', 'Who gets it?', 'text', 50], ['phone', 'Their phone', 'tel', 30], ['email', 'Their email', 'email', 120], ['unit', 'Their apartment (optional)', 'text', 35]] as const).map(([k, l, type, max]) => (
              <label key={k} className="block"><span className={label}>{l}</span>
                <input className={input} type={type} maxLength={max} value={them[k]} onChange={e => setThem({ ...them, [k]: e.target.value })} /></label>
            ))}
          </div>
          <ContactFields state={contact} />
          <CheckoutExtras kind="shipping" listedTotal={chosen.price} currency="USD" signedIn={!!user}
            value={extras} onChange={v => { setExtras(v); setError(null); }} onQuote={setQuote} />
          {international && (
            <p className="text-xs text-gray-600 bg-amber-50 border border-amber-100 rounded-lg p-3">
              International: the recipient may have to pay import duties and taxes on delivery (DDU). Declare the true contents and value for customs.
            </p>
          )}
          <label className="flex items-start gap-2 text-sm text-gray-700">
            <input type="checkbox" className="mt-1" checked={agree} onChange={e => setAgree(e.target.checked)} />
            <span>The parcel has no prohibited or dangerous items (e.g. lithium batteries shipped loose, flammable liquids, weapons, cash, illegal goods), and the details above are true.</span>
          </label>
          <p className="text-xs text-gray-500">After payment you get the label to print and a tracking link by email. Hand the parcel to the courier or book a pickup.</p>
          {/* Lyrpay is the Lyr apps' default way to pay; a card is the alternative */}
          {LYRPAY_ENABLED && (
            <>
              <button onClick={() => pay('lyrpay')} disabled={loading !== null}
                className="w-full py-3 rounded-xl text-white font-semibold shadow-lg disabled:opacity-60 bg-gradient-to-r from-violet-500 via-indigo-500 to-cyan-500 hover:brightness-110 transition">
                Pay ${(amountDue ?? chosen.price).toFixed(2)} with Lyrpay →
              </button>
              <p className="text-xs text-gray-500 text-center -mt-1">Your Lyr account works on Lyrpay: no new sign-up. Top up by card there if your balance is short.</p>
            </>
          )}
          <button onClick={() => pay()} disabled={loading !== null}
            className={LYRPAY_ENABLED
              ? 'w-full py-3 rounded-xl border border-gray-300 text-gray-800 font-semibold hover:bg-gray-50 disabled:opacity-60'
              : 'w-full py-3 rounded-xl bg-btn text-white font-semibold hover:bg-btn-hover disabled:opacity-60'}>
            {loading === 'pay' ? 'Opening checkout…' : LYRPAY_ENABLED ? 'Or pay by card' : `Pay $${(amountDue ?? chosen.price).toFixed(2)} →`}
          </button>
        </div>
      )}
    </div>
  );
}
