'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { ContactFields, fieldClass, fieldLabelClass, PlaceField, TypePills, useContact, useFromPlace } from '@/components/ServiceFields';
import { NO_PLACE, type Place } from '@/lib/place';
import { heliCall, HELI_ICON, HELI_MEDICAL, HELI_RENTALS, HELI_STATUS_STYLE, NEW_MEDICAL, NEW_PASSENGER, type HeliDraft, type HeliOptions, type HeliPassenger, type HeliRequest, type HeliService } from '@/lib/helicopter';
import { rememberReturnTo } from '@/lib/returnTo';

const primary = 'px-5 py-3 bg-btn text-white rounded-xl font-bold hover:bg-btn-hover disabled:bg-gray-300 transition';

// The home tab each service lives on (for coming back after signing in)
const TAB: Record<HeliService, string> = { helicopter: 'helicopter', seaplane: 'seaplane', ambulance: 'airambulance', roadambulance: 'ambulance', bike: 'bike', ebike: 'ebike', moped: 'scooter' };
const INTRO: Record<HeliService, [string, string]> = {
  helicopter: ['Helicopter charters through Lyrtrip', 'Transfers, airport hops, scenic tours, pilgrimages, weddings and filming.'],
  seaplane: ['Seaplane flights through Lyrtrip', 'Resort and island transfers, island hopping, scenic flights and remote lodges.'],
  ambulance: ['Air ambulance through Lyrtrip', 'Air ambulance jets and helicopters, airline stretcher escorts and medical repatriation, with doctors or nurses on board.'],
  roadambulance: ['Ambulance service through Lyrtrip', 'Booked ambulance transfers: hospital to hospital, discharge home, dialysis and scan trips, ICU ambulances, long-distance transfers and event standby.'],
  bike: ['Bike rental through Lyrtrip', 'City, hybrid, mountain, road and kids\' bikes by the hour, the day or the week, or a guided bike tour.'],
  ebike: ['E-bike rental through Lyrtrip', 'City e-bikes, e-mountain bikes, cargo and folding e-bikes by the hour, the day or the week, or a guided e-bike tour.'],
  moped: ['Moped & scooter rental through Lyrtrip', 'Scooters from 50cc to maxi-scooters and electric mopeds by the hour, the day or the week, or a guided scooter tour.'],
};

// Helicopter, Seaplane and Air ambulance tabs (and the Ambulance, Bike, E-bike and Moped ride options): charter or rent through Lyrtrip. Lyrtrip finds the operator,
// quotes one price (plus the service charge), and books it once the customer pays.
export default function HelicopterPanel({ service }: { service: HeliService }) {
  const { user, loading } = useAuth();
  const [opts, setOpts] = useState<HeliOptions | null>(null);
  const [draft, setDraft] = useState<HeliDraft | null>(null);
  const [from, setFrom] = useFromPlace();
  const [to, setTo] = useState<Place>(NO_PLACE);
  const contact = useContact(user);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<HeliRequest | null>(null);

  // Loads the form; once signed in, fills in the customer's name and email (kept if already typed)
  useEffect(() => {
    heliCall<HeliOptions>({ action: 'options' })
      .then(o => {
        setOpts(o);
        setDraft(prev => {
          const d: HeliDraft = prev ?? {
            service, medical: { ...NEW_MEDICAL }, charter: Object.keys(o.services[service].charters)[0], roundTrip: false, from: '', to: '', date: new Date().toISOString().slice(0, 10), time: '', returnDate: '', returnTime: '', flexibleDates: false,
            hours: '1', aircraft: o.services[service].aircraft[0], contact: { name: '', email: '', phone: '', country: '' },
            passengers: [{ ...NEW_PASSENGER }], luggageKg: '', budget: '', note: '',
          };
          if (!user || d.contact.email) return d;
          return {
            ...d, contact: { ...d.contact, name: d.contact.name || user.name || '', email: user.email ?? '' },
            passengers: d.passengers.map((p, i) => (i === 0 && !p.fullName ? { ...p, fullName: user.name ?? '' } : p)),
          };
        });
      })
      .catch(err => setError(err instanceof Error ? err.message : 'Could not load the form.'));
  }, [user, service]);

  const submit = async () => {
    if (!draft) return;
    setBusy(true); setError(null);
    try {
      const r = await heliCall<{ request: HeliRequest }>({ action: 'request', ...draft, from: from.label.slice(0, 160), to: to.label.slice(0, 160),
        contact: { ...contact.contact, country: from.parts?.countryName || draft.passengers[0].nationality }, acceptTerms: true });
      contact.save();
      setDone(r.request);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The request failed. Please try again.');
    }
    setBusy(false);
  };

  const pct = Math.round((opts?.serviceRate ?? 0.1) * 100);
  const rental = HELI_RENTALS.includes(service);
  const medical = HELI_MEDICAL.includes(service);
  const svc = opts?.services[service];
  const loop = !!draft && !!svc?.loop.includes(draft.charter);
  const today = new Date().toISOString().slice(0, 10);
  const set = (patch: Partial<HeliDraft>) => { setDraft(d => d && { ...d, ...patch }); setError(null); };
  const setPassenger = (i: number, patch: Partial<HeliPassenger>) => draft && set({ passengers: draft.passengers.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-gradient-to-r from-sky-50 to-indigo-50 ring-1 ring-sky-100 p-4">
        <p className="font-bold text-gray-900">{HELI_ICON[service]} {INTRO[service][0]}</p>
        <p className="text-sm text-gray-600">
          {INTRO[service][1]} {rental ? 'Tell us where, when and who is riding: we find a rental shop' : <>Tell us the route and {HELI_MEDICAL.includes(service) ? 'the patient' : 'passengers'}: we find a licensed operator</>},
          send you one all-in price (plus our {pct}% service charge), and book it once you pay. <Link href="/helicopter/requests" className="font-semibold text-brand-600">{rental ? 'My rentals →' : 'My charters →'}</Link>
        </p>
      </div>
      {HELI_MEDICAL.includes(service) && (
        <p role="note" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200">
          <b>Not for emergencies.</b> If someone&apos;s life is in danger, call your local emergency number now (112, 911, 999 or 108).{' '}
          {service === 'roadambulance'
            ? 'This books planned ambulance transfers; a crew is arranged with the hospital and the treating doctor.'
            : 'Air ambulance flights are arranged with the treating doctor and need the operator\'s medical team to confirm the patient is fit to fly.'}
        </p>
      )}

      {done ? (
        <div className="rounded-2xl ring-1 ring-gray-100 bg-white p-5 space-y-3">
          <p><span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${HELI_STATUS_STYLE[done.status] ?? ''}`}>{done.statusLabel}</span></p>
          <p className="text-sm text-gray-700">
            Lyrtrip is checking {rental ? `rental shops near ${done.from}` : `${done.serviceLabel.toLowerCase()} operators for ${done.to ? `${done.from} → ${done.to}` : done.from}`} on {done.date}. We will email you the price: the {rental ? 'rental' : 'charter'} plus
            our {pct}% service charge. Nothing is charged until you pay that quote.
          </p>
          <div className="flex gap-3">
            <Link href="/helicopter/requests" className="text-sm font-semibold text-brand-600">{rental ? 'See my rentals →' : 'See my charters →'}</Link>
            <button type="button" onClick={() => { setDone(null); }} className="text-sm font-semibold text-gray-600 underline">Request another</button>
          </div>
        </div>
      ) : !opts || !draft ? (
        error ? <p className="text-sm text-red-700">{error}</p> : <div className="py-8 flex justify-center"><div className="h-7 w-7 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" /></div>
      ) : (
        <>
          <TypePills types={svc!.charters} value={draft.charter} onChange={id => set({ charter: id, ...(rental && { roundTrip: id === 'multiday' }) })} label={rental ? 'Rental time' : 'Trip type'} />
          <div className="grid md:grid-cols-2 gap-3">
            <PlaceField label={medical ? 'Patient is at' : rental ? 'Pick up near' : 'From'} value={from} nearMe onChange={p => { setFrom(p); setError(null); }}
              placeholder={medical ? 'Hospital or address' : 'Any address, city or airport'} />
            {!rental && !loop && <PlaceField label="To" value={to} onChange={p => { setTo(p); setError(null); }} placeholder={medical ? 'Hospital or address' : 'Any address, city or airport'} />}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="block"><span className={fieldLabelClass}>When</span>
              <input className={fieldClass} type="date" min={today} value={draft.date} onChange={e => set({ date: e.target.value })} /></label>
            {draft.roundTrip && !loop && <label className="block"><span className={fieldLabelClass}>Back on</span>
              <input className={fieldClass} type="date" min={draft.date || today} value={draft.returnDate} onChange={e => set({ returnDate: e.target.value })} /></label>}
            {loop && <label className="block"><span className={fieldLabelClass}>Hours</span>
              <input className={fieldClass} type="number" min={0.5} max={12} step={0.5} value={draft.hours} onChange={e => set({ hours: e.target.value })} /></label>}
            <label className="block"><span className={fieldLabelClass}>People</span>
              <input className={fieldClass} type="number" min={1} max={opts.maxPassengers} value={draft.passengers.length} onChange={e => {
                const n = Math.max(1, Math.min(opts.maxPassengers, Math.trunc(Number(e.target.value)) || 1));
                set({ passengers: Array.from({ length: n }, (_, i) => draft.passengers[i] ?? { ...NEW_PASSENGER }) });
              }} /></label>
          </div>
          {!rental && !loop && !medical && (
            <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={draft.roundTrip} onChange={e => set({ roundTrip: e.target.checked })} /> Return trip</label>
          )}
          {medical && (
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block"><span className={fieldLabelClass}>What is wrong?</span>
                <input className={fieldClass} maxLength={1000} placeholder="e.g. Stable after hip surgery" value={draft.medical.condition} onChange={e => set({ medical: { ...draft.medical, condition: e.target.value } })} /></label>
              <label className="block"><span className={fieldLabelClass}>Patient travels</span>
                <select className={fieldClass} value={draft.medical.mobility} onChange={e => set({ medical: { ...draft.medical, mobility: e.target.value } })}>
                  <option value="">Choose…</option>{opts.mobility.map(m => <option key={m}>{m}</option>)}
                </select></label>
            </div>
          )}
          {draft.passengers.map((x, i) => (
            <div key={i} className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl ring-1 ring-gray-100 p-3">
              <p className="col-span-full text-xs text-gray-500"><b className="text-gray-900">{medical && i === 0 ? 'Patient' : `Person ${i + 1}`}</b>, as on their photo ID{rental ? '' : ' (the crew needs the weight for safe loading)'}</p>
              <input aria-label="Full name" className={`${fieldClass} col-span-2 sm:col-span-1 self-start`} placeholder="Full name" maxLength={80} value={x.fullName} onChange={e => setPassenger(i, { fullName: e.target.value })} />
              <label className="block"><input aria-label="Date of birth" title="Date of birth" className={fieldClass} type="date" max={today} value={x.dateOfBirth} onChange={e => setPassenger(i, { dateOfBirth: e.target.value })} /><span className="text-xs text-gray-500">Date of birth</span></label>
              <input aria-label="Nationality" className={`${fieldClass} self-start`} placeholder="Nationality" maxLength={60} value={x.nationality} onChange={e => setPassenger(i, { nationality: e.target.value })} />
              {!rental && <input aria-label="Weight in kg" className={fieldClass} type="number" min={3} max={250} placeholder="Weight (kg)" value={x.weightKg} onChange={e => setPassenger(i, { weightKg: e.target.value })} />}
              <select aria-label="Photo ID" className={fieldClass} value={x.idType} onChange={e => setPassenger(i, { idType: e.target.value })}>
                <option value="">Photo ID…</option>{opts.idTypes.filter(id => !svc!.licence || id === "Driver's licence").map(id => <option key={id}>{id}</option>)}
              </select>
              <input aria-label="ID number" className={fieldClass} placeholder="ID number" maxLength={30} value={x.idNumber} onChange={e => setPassenger(i, { idNumber: e.target.value })} />
            </div>
          ))}
          {user && <ContactFields state={contact} />}
          <p className="text-xs text-gray-500">
            Free to ask: you pay nothing until you accept our price (the {rental ? 'rental' : 'charter'} plus {pct}% service charge, valid {opts.quoteHours} hours).{' '}
            {rental
              ? <>Lyrtrip books it with a local rental shop. Riders show this ID when collecting{svc!.licence ? ', must hold a driving licence valid for mopeds and wear a helmet' : ''}; the shop may ask for a deposit, and its damage, late-return and cancellation rules apply once booked.</>
              : <>Lyrtrip books it with a licensed operator. Travel depends on weather and the operator&apos;s safety checks, and its cancellation rules apply once booked.</>}{' '}
            If Lyrtrip can&apos;t book it, you get a full refund. By asking for a price you accept these terms.
          </p>
          {error && <div role="alert" className="rounded-lg p-3 text-sm bg-red-50 border border-red-200 text-red-700">{error}</div>}
          {!loading && !user ? (
            <Link href="/login" onClick={() => rememberReturnTo(`/?tab=${TAB[service]}`)} className={`${primary} inline-block`}>Sign in to get a price</Link>
          ) : (
            <button type="button" onClick={submit} disabled={busy || loading} className={`${primary} w-full sm:w-auto`}>{busy ? 'Sending…' : 'Get my price'}</button>
          )}
        </>
      )}
    </div>
  );
}
