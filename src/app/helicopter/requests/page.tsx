'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import HelicopterForm from '@/components/HelicopterForm';
import { heliCall, heliDraftFrom, HELI_ICON, HELI_RENTALS, HELI_STATUS_STYLE, type HeliDraft, type HeliOptions, type HeliPassenger, type HeliRequest } from '@/lib/helicopter';
import PeopleFields, { peopleReady } from '@/components/PeopleFields';
import { rememberReturnTo } from '@/lib/returnTo';

const card = 'bg-white rounded-2xl shadow-sm ring-1 ring-gray-100 p-5 sm:p-6';
const primary = 'px-5 py-2.5 bg-btn text-white rounded-xl font-semibold hover:bg-btn-hover disabled:bg-gray-300 transition';
const small = 'px-3 py-1.5 bg-btn text-white rounded-lg text-xs font-semibold disabled:bg-gray-300';
const usd = (n: number) => `$${n.toFixed(2)}`;

// Air charters (helicopter, seaplane, air ambulance) and bike, e-bike and moped rentals requested through Lyrtrip: quotes to pay, details to fix, bookings confirmed
export default function HelicopterRequestsPage() {
  const { user, loading } = useAuth();
  const [rows, setRows] = useState<HeliRequest[] | null>(null);
  const [opts, setOpts] = useState<HeliOptions | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; draft: HeliDraft } | null>(null);
  const [paying, setPaying] = useState<{ id: string; people: HeliPassenger[] } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => heliCall<{ requests: HeliRequest[] } & HeliOptions>({ action: 'requests.mine' })
    .then(({ requests, ...o }) => { setRows(requests); setOpts(o); })
    .catch(err => { setRows([]); setError(err instanceof Error ? err.message : 'Could not load your charters.'); }), []);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const params = new URLSearchParams(window.location.search);
      const paySession = params.get('pay_session');
      if (params.get('checkout') === 'canceled') setNotice('Checkout was cancelled. You have not been charged.');
      if (paySession || params.get('checkout')) window.history.replaceState({}, '', '/helicopter/requests');
      if (paySession) {
        try {
          await heliCall({ action: 'pay.confirm', sessionId: paySession });
          setNotice('Paid. Lyrtrip is booking your flight now and will email you the confirmation.');
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Could not confirm the payment.');
        }
      }
      await load();
    })();
  }, [user, load]);

  const act = async (id: string, fn: () => Promise<void>) => {
    setBusy(id); setError(null);
    try { await fn(); } catch (err) { setError(err instanceof Error ? err.message : 'Something went wrong'); }
    setBusy(null);
    load();
  };
  const pay = (r: HeliRequest, people?: HeliPassenger[]) => act(r.id, async () => {
    const { url } = await heliCall<{ url: string }>({ action: 'pay', id: r.id, ...(people && { people }) });
    window.location.href = url;
  });
  // The price is accepted here, so this is where ID details are asked for, if they aren't saved already
  const startPay = (r: HeliRequest) => {
    const people = heliDraftFrom(r).passengers;
    if (peopleReady(people, !HELI_RENTALS.includes(r.service))) pay(r);
    else setPaying({ id: r.id, people });
  };
  const cancel = (r: HeliRequest) => act(r.id, async () => {
    if (!confirm(`Cancel your ${r.serviceLabel.toLowerCase()} request for ${r.date}?`)) return;
    await heliCall({ action: 'request.cancel', id: r.id });
  });
  const resend = () => editing && act(editing.id, async () => {
    await heliCall({ action: 'request.update', id: editing.id, ...editing.draft });
    setEditing(null);
    setNotice('Sent. Lyrtrip will check the details and email you the price.');
  });

  if (!loading && !user) {
    return (
      <div className="flex-1 bg-gray-50 py-16 px-4 text-center">
        <h1 className="text-2xl font-bold text-gray-900 mb-2">My charters & rentals</h1>
        <p className="text-gray-600 mb-6 max-w-lg mx-auto">Request a helicopter, seaplane, air ambulance, bike, e-bike or moped from the Transport tab. Lyrtrip finds an operator or rental shop, tells you the price and books it for you.</p>
        <Link href="/login" onClick={() => rememberReturnTo('/helicopter/requests')} className={primary}>Sign in</Link>
      </div>
    );
  }

  const pct = Math.round((opts?.serviceRate ?? 0.1) * 100);
  return (
    <div className="flex-1 bg-gray-50 py-8 px-4">
      <div className="max-w-3xl mx-auto space-y-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">My charters & rentals</h1>
          <p className="text-gray-600 text-sm">Lyrtrip finds the operator, quotes the price (charter plus a {pct}% service charge), and books it once you pay.</p>
        </div>
        {notice && <p role="status" className="rounded-xl bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 ring-1 ring-emerald-200">{notice}</p>}
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-2.5 text-sm text-red-700 ring-1 ring-red-200">{error}</p>}
        <div className={card}>
          {rows === null && <p className="text-sm text-gray-500">Loading…</p>}
          {rows?.length === 0 && <p className="text-sm text-gray-500">No charter requests yet. <Link href="/?tab=helicopter" className="text-brand-600 font-semibold">Charter a flight</Link></p>}
          <div className="divide-y divide-gray-100">
            {rows?.map(r => (
              <div key={r.id} className="py-4 first:pt-0 last:pb-0 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-gray-900">{HELI_ICON[r.service] ?? '🚁'} {r.serviceLabel}: {r.to ? `${r.from} → ${r.to}` : r.from}{r.roundTrip ? ' (return)' : ''}</p>
                    <p className="text-gray-600">
                      {r.charterLabel.replace(/ \(.*\)$/, '')} · {r.date}{r.time ? ` ${r.time}` : ''}{r.roundTrip ? `, back ${r.returnDate}${r.returnTime ? ` ${r.returnTime}` : ''}` : ''}{r.hours ? ` · ${r.hours} h` : ''}
                    </p>
                    <p className="text-xs text-gray-400">{r.passengers.length} {HELI_RENTALS.includes(r.service) ? 'rider(s)' : 'passenger(s)'} · {r.aircraft} · requested {new Date(r.createdAt).toLocaleDateString()}</p>
                    <p className="text-xs text-gray-500 mt-0.5">{r.passengers.map(p => p.fullName).filter(Boolean).join(', ')}</p>
                    {r.quote && (
                      <p className="mt-1 text-gray-700">
                        Charter {usd(r.quote.amount)} + Lyrtrip service {usd(r.quote.service)} = <span className="font-semibold">{usd(r.quote.total)}</span>
                        {r.quote.paidAt
                          ? <span className="text-emerald-700"> · paid {new Date(r.quote.paidAt).toLocaleDateString()}</span>
                          : r.status === 'quoted' && <span className="text-gray-500"> · pay by {new Date(r.quote.expiresAt).toLocaleString()}</span>}
                      </p>
                    )}
                    {r.quote?.details && <p className="text-gray-600">{r.quote.details}</p>}
                    {r.message && <p className="mt-1 text-gray-700 whitespace-pre-line bg-gray-50 rounded-lg p-2">{r.message}</p>}
                  </div>
                  <div className="text-right space-y-1">
                    <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${HELI_STATUS_STYLE[r.status] ?? ''}`}>{r.statusLabel}</span>
                    {r.status === 'quoted' && r.quote && paying?.id !== r.id && (
                      <button onClick={() => startPay(r)} disabled={busy === r.id} className={`block ml-auto mt-1 ${small}`}>{busy === r.id ? 'Opening…' : `Pay ${usd(r.quote.total)}`}</button>
                    )}
                    {r.status === 'info_needed' && editing?.id !== r.id && (
                      <button onClick={() => setEditing({ id: r.id, draft: heliDraftFrom(r) })} className={`block ml-auto mt-1 ${small}`}>Update details</button>
                    )}
                    {['submitted', 'info_needed', 'quoted'].includes(r.status) && (
                      <button onClick={() => cancel(r)} className="block ml-auto text-xs text-gray-500 underline">Cancel</button>
                    )}
                  </div>
                </div>
                {paying?.id === r.id && r.status === 'quoted' && r.quote && (
                  <div className="mt-4 space-y-3">
                    <PeopleFields people={paying.people} onChange={people => setPaying({ id: r.id, people })} idTypes={(opts?.idTypes ?? []).filter(id => r.service !== 'moped' || id === "Driver's licence")}
                      weight={!HELI_RENTALS.includes(r.service)} noun={HELI_RENTALS.includes(r.service) ? 'Rider' : 'Passenger'} first={r.medical ? 'Patient' : undefined} />
                    <div className="flex gap-2">
                      <button onClick={() => pay(r, paying.people)} disabled={busy === r.id} className={primary}>{busy === r.id ? 'Opening…' : `Pay ${usd(r.quote.total)}`}</button>
                      <button onClick={() => setPaying(null)} className="px-4 py-2.5 text-sm font-semibold text-gray-600">Close</button>
                    </div>
                  </div>
                )}
                {editing?.id === r.id && opts && (
                  <div className="mt-4 space-y-3">
                    <HelicopterForm draft={editing.draft} setDraft={d => setEditing({ id: r.id, draft: d })} opts={opts} />
                    <div className="flex gap-2">
                      <button onClick={resend} disabled={busy === r.id} className={primary}>{busy === r.id ? 'Sending…' : 'Send updated details'}</button>
                      <button onClick={() => setEditing(null)} className="px-4 py-2.5 text-sm font-semibold text-gray-600">Close</button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
