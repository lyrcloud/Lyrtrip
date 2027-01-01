'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { ContactFields, fieldClass, fieldLabelClass, PlaceField, TypePills, useContact, useFromPlace } from '@/components/ServiceFields';
import { NO_PLACE, type Place } from '@/lib/place';
import { freightCall, FREIGHT_ICON, FREIGHT_STATUS_STYLE, type FreightDraft, type FreightMode, type FreightOptions, type FreightRequest } from '@/lib/freight';
import { rememberReturnTo } from '@/lib/returnTo';

const primary = 'px-5 py-3 bg-btn text-white rounded-xl font-bold hover:bg-btn-hover disabled:bg-gray-300 transition';

const INTRO: Record<FreightMode, [string, string]> = {
  truck: ['Truck booking through Lyrtrip', 'Mini trucks, part and full loads, refrigerated, flatbed and tanker trucks, house moving and car carriers.'],
  freight: ['Cargo & containers through Lyrtrip', 'Sea freight (FCL and LCL), air cargo and express, rail, cross-border road, heavy project cargo and vehicle shipping, with customs clearance.'],
};

// Truck booking and Cargo & containers options: Lyrtrip finds the carrier, quotes one price (plus the
// service charge), books it once the customer pays, and posts tracking updates.
export default function FreightPanel({ mode }: { mode: FreightMode }) {
  const { user, loading } = useAuth();
  const [opts, setOpts] = useState<FreightOptions | null>(null);
  const [draft, setDraft] = useState<FreightDraft | null>(null);
  const [from, setFrom] = useFromPlace();
  const [to, setTo] = useState<Place>(NO_PLACE);
  const contact = useContact(user);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<FreightRequest | null>(null);

  // Loads the form; once signed in, fills in the customer's name and email (kept if already typed)
  useEffect(() => {
    freightCall<FreightOptions>({ action: 'options' })
      .then(o => {
        setOpts(o);
        setDraft(prev => {
          const d: FreightDraft = prev ?? {
            mode, category: Object.keys(o.modes[mode].categories)[0], from: '', to: '', readyDate: new Date().toISOString().slice(0, 10), flexibleDates: false,
            cargo: { description: '', type: o.cargoTypes[0], weightKg: '', volumeCbm: '', pieces: '', packaging: o.packaging[0], dimensions: '', value: '', unNumber: '' },
            containers: { type: o.containers[0], count: '1' }, incoterm: '', customs: false, insurance: false, loadingHelp: false,
            contact: { name: '', email: '', phone: '', country: '', company: '' }, budget: '', note: '',
          };
          if (!user || d.contact.email) return d;
          return { ...d, contact: { ...d.contact, name: d.contact.name || user.name || '', email: user.email ?? '' } };
        });
      })
      .catch(err => setError(err instanceof Error ? err.message : 'Could not load the shipping form.'));
  }, [user, mode]);

  const submit = async () => {
    if (!draft) return;
    setBusy(true); setError(null);
    try {
      const r = await freightCall<{ request: FreightRequest }>({ action: 'request', ...draft, from: from.label.slice(0, 200), to: to.label.slice(0, 200),
        contact: { ...contact.contact, company: '', country: from.parts?.countryName || to.parts?.countryName || 'Not given' }, acceptTerms: true });
      contact.save();
      setDone(r.request);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The request failed. Please try again.');
    }
    setBusy(false);
  };

  const pct = Math.round((opts?.serviceRate ?? 0.1) * 100);
  const set = (patch: Partial<FreightDraft>) => { setDraft(d => d && { ...d, ...patch }); setError(null); };
  const weightOptional = !!draft && ['moving', 'carrier', 'vehicle', 'fcl'].includes(draft.category);
  const hazardous = draft?.cargo.type === 'Hazardous (dangerous goods)';
  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-gradient-to-r from-amber-50 to-sky-50 ring-1 ring-amber-100 p-4">
        <p className="font-bold text-gray-900">{FREIGHT_ICON[mode]} {INTRO[mode][0]}</p>
        <p className="text-sm text-gray-600">
          {INTRO[mode][1]} Tell us the route and cargo: we find a licensed carrier, send you one all-in price (plus our {pct}% service charge),
          book it once you pay and keep you updated until delivery. <Link href="/freight/requests" className="font-semibold text-brand-600">My shipments →</Link>
        </p>
      </div>

      {done ? (
        <div className="rounded-2xl ring-1 ring-gray-100 bg-white p-5 space-y-3">
          <p><span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${FREIGHT_STATUS_STYLE[done.status] ?? ''}`}>{done.statusLabel}</span></p>
          <p className="text-sm text-gray-700">
            Lyrtrip is checking carriers for {done.from} → {done.to}. We will email you the price: the freight plus our {pct}% service charge.
            Nothing is charged until you pay that quote.
          </p>
          <div className="flex gap-3">
            <Link href="/freight/requests" className="text-sm font-semibold text-brand-600">See my shipments →</Link>
            <button type="button" onClick={() => { setDone(null); }} className="text-sm font-semibold text-gray-600 underline">Request another</button>
          </div>
        </div>
      ) : !opts || !draft ? (
        error ? <p className="text-sm text-red-700">{error}</p> : <div className="py-8 flex justify-center"><div className="h-7 w-7 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" /></div>
      ) : (
        <>
          <TypePills types={opts.modes[mode].categories} value={draft.category} onChange={category => set({ category })} label="Shipment type" />
          <div className="grid md:grid-cols-2 gap-3">
            <PlaceField label="From" value={from} nearMe onChange={p => { setFrom(p); setError(null); }} placeholder={mode === 'truck' ? 'Pickup address or city' : 'Address, city or port'} />
            <PlaceField label="To" value={to} onChange={p => { setTo(p); setError(null); }} placeholder={mode === 'truck' ? 'Delivery address or city' : 'Address, city or port'} />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="block col-span-2"><span className={fieldLabelClass}>What is it?</span>
              <input className={fieldClass} maxLength={500} placeholder={draft.category === 'moving' ? 'e.g. 2-bedroom flat, 3rd floor' : 'e.g. 12 pallets of tiles'} value={draft.cargo.description} onChange={e => set({ cargo: { ...draft.cargo, description: e.target.value } })} /></label>
            <label className="block"><span className={fieldLabelClass}>Weight (kg){weightOptional ? ', optional' : ''}</span>
              <input className={fieldClass} type="number" min={0} placeholder="A guess is fine" value={draft.cargo.weightKg} onChange={e => set({ cargo: { ...draft.cargo, weightKg: e.target.value } })} /></label>
            <label className="block"><span className={fieldLabelClass}>Ready on</span>
              <input className={fieldClass} type="date" min={new Date().toISOString().slice(0, 10)} value={draft.readyDate} onChange={e => set({ readyDate: e.target.value })} /></label>
            {draft.category === 'fcl' && (<>
              <label className="block"><span className={fieldLabelClass}>Container</span>
                <select className={fieldClass} value={draft.containers.type} onChange={e => set({ containers: { ...draft.containers, type: e.target.value } })}>{opts.containers.map(c => <option key={c}>{c}</option>)}</select></label>
              <label className="block"><span className={fieldLabelClass}>How many</span>
                <input className={fieldClass} type="number" min={1} max={500} value={draft.containers.count} onChange={e => set({ containers: { ...draft.containers, count: e.target.value } })} /></label>
            </>)}
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={hazardous} onChange={e => set({ cargo: { ...draft.cargo, type: e.target.checked ? 'Hazardous (dangerous goods)' : opts.cargoTypes[0] } })} /> It has dangerous goods (chemicals, batteries, gas, fuel)
          </label>
          {hazardous && <label className="block sm:w-1/2"><span className={fieldLabelClass}>UN number and class</span>
            <input className={fieldClass} maxLength={40} placeholder="e.g. UN1263, class 3" value={draft.cargo.unNumber} onChange={e => set({ cargo: { ...draft.cargo, unNumber: e.target.value } })} /></label>}
          {user && <ContactFields state={contact} />}
          <p className="text-xs text-gray-500">
            Free to ask: you pay nothing until you accept our price (the carrier&apos;s price plus {pct}% service charge, valid {opts.quoteHours} hours). Duties, taxes
            and port or storage charges not in the price are yours to pay. If Lyrtrip can&apos;t book it, you get a full refund.
            By asking for a price you accept these terms and confirm the cargo is described truthfully and legal to ship.
          </p>
          {error && <div role="alert" className="rounded-lg p-3 text-sm bg-red-50 border border-red-200 text-red-700">{error}</div>}
          {!loading && !user ? (
            <Link href="/login" onClick={() => rememberReturnTo(`/?tab=${mode}`)} className={`${primary} inline-block`}>Sign in to get a price</Link>
          ) : (
            <button type="button" onClick={submit} disabled={busy || loading} className={`${primary} w-full sm:w-auto`}>{busy ? 'Sending…' : 'Get my price'}</button>
          )}
        </>
      )}
    </div>
  );
}
