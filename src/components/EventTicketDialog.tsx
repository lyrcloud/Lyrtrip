'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import type { EventTicketDraft } from '@/components/EventTicketForm';
import { ContactFields, fieldClass, fieldLabelClass, useContact } from '@/components/ServiceFields';
import { eventsCall, EVENT_STATUS_STYLE, NEW_ATTENDEE, type EventAttendee, type EventTicketOptions, type EventTicketRequest } from '@/lib/events';
import { rememberReturnTo } from '@/lib/returnTo';

export interface TicketEvent { name: string; when?: string | null; venue?: string | null; address?: string | null; applyToken: string }

const primary = 'px-5 py-2.5 bg-btn text-white rounded-xl font-semibold hover:bg-btn-hover disabled:bg-gray-300 transition';

// Buying tickets through Lyrtrip: the customer sends a request, Lyrtrip quotes the price and buys the tickets
export default function EventTicketDialog({ item, onClose }: { item: TicketEvent; onClose: () => void }) {
  const { user, loading } = useAuth();
  const [opts, setOpts] = useState<EventTicketOptions | null>(null);
  const [draft, setDraft] = useState<EventTicketDraft | null>(null);
  const contact = useContact(user);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<EventTicketRequest | null>(null);

  useEffect(() => {
    if (!user) return;
    eventsCall<EventTicketOptions>({ action: 'options' })
      .then(o => {
        setOpts(o);
        setDraft({
          contact: { name: user.name ?? '', email: user.email ?? '', phone: '', country: '' },
          attendees: [{ ...NEW_ATTENDEE, fullName: user.name ?? '' }], ticketType: o.ticketTypes[0], seatTogether: true,
          maxPerTicket: '', eventDate: '', accessibility: '', note: '',
        });
      })
      .catch(err => setError(err instanceof Error ? err.message : 'Could not load the ticket form.'));
  }, [user]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async () => {
    if (!draft) return;
    setBusy(true); setError(null);
    try {
      const r = await eventsCall<{ request: EventTicketRequest }>({ action: 'request', token: item.applyToken, ...draft, contact: { ...contact.contact, country: draft.attendees[0].nationality }, acceptTerms: true });
      contact.save();
      setDone(r.request);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The request failed. Please try again.');
    }
    setBusy(false);
  };

  const setAttendee = (i: number, patch: Partial<EventAttendee>) =>
    setDraft(d => d && { ...d, attendees: d.attendees.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  const pct = Math.round((opts?.serviceRate ?? 0.05) * 100);
  let body: React.ReactNode;
  if (!loading && !user) {
    body = (
      <div className="space-y-4">
        <p className="text-sm text-gray-600">Sign in to get tickets. Lyrtrip finds them, tells you the price, and books them for you.</p>
        <Link href="/login" onClick={() => rememberReturnTo('/')} className={`${primary} inline-block`}>Sign in to get tickets</Link>
      </div>
    );
  } else if (done) {
    body = (
      <div className="space-y-3">
        <p><span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${EVENT_STATUS_STYLE[done.status] ?? ''}`}>{done.statusLabel}</span></p>
        <p className="text-sm text-gray-700">
          Lyrtrip checks availability and emails you the price: the tickets plus our {pct}% service charge. Nothing is charged until you pay that quote.
        </p>
        <Link href="/events/tickets" className="text-sm font-semibold text-brand-600">See my tickets →</Link>
      </div>
    );
  } else if (!opts || !draft) {
    body = error ? null : <div className="py-8 flex justify-center"><div className="h-7 w-7 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" /></div>;
  } else {
    body = (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className={fieldLabelClass}>Tickets</span>
            <input className={fieldClass} type="number" min={1} max={opts.maxTickets} value={draft.attendees.length} onChange={e => {
              const n = Math.max(1, Math.min(opts.maxTickets, Math.trunc(Number(e.target.value)) || 1));
              setDraft({ ...draft, attendees: Array.from({ length: n }, (_, i) => draft.attendees[i] ?? { ...NEW_ATTENDEE }) });
            }} /></label>
          <label className="block"><span className={fieldLabelClass}>Type</span>
            <select className={fieldClass} value={draft.ticketType} onChange={e => setDraft({ ...draft, ticketType: e.target.value })}>{opts.ticketTypes.map(x => <option key={x}>{x}</option>)}</select></label>
        </div>
        {draft.attendees.map((a, i) => (
          <div key={i} className="grid grid-cols-2 gap-3 rounded-xl ring-1 ring-gray-100 p-3">
            <p className="col-span-2 text-xs text-gray-500"><b className="text-gray-900">Ticket {i + 1}</b>, as on their photo ID: many venues check it</p>
            <input aria-label="Full name" className={`${fieldClass} col-span-2`} placeholder="Full name" maxLength={80} value={a.fullName} onChange={e => setAttendee(i, { fullName: e.target.value })} />
            <label className="block"><input aria-label="Date of birth" className={fieldClass} type="date" max={new Date().toISOString().slice(0, 10)} value={a.dateOfBirth} onChange={e => setAttendee(i, { dateOfBirth: e.target.value })} /><span className="text-xs text-gray-500">Date of birth</span></label>
            <input aria-label="Nationality" className={`${fieldClass} self-start`} placeholder="Nationality" maxLength={60} value={a.nationality} onChange={e => setAttendee(i, { nationality: e.target.value })} />
            <select aria-label="Photo ID" className={fieldClass} value={a.idType} onChange={e => setAttendee(i, { idType: e.target.value })}>
              <option value="">Photo ID…</option>{opts.idTypes.map(x => <option key={x}>{x}</option>)}
            </select>
            <input aria-label="ID number" className={fieldClass} placeholder="ID number" maxLength={30} value={a.idNumber} onChange={e => setAttendee(i, { idNumber: e.target.value })} />
          </div>
        ))}
        <ContactFields state={contact} />
        <p className="text-xs text-gray-500">
          Free to ask: you pay nothing until you accept our price (the tickets plus {pct}% service charge, valid {opts.quoteHours} hours). Once bought, tickets follow
          the event&apos;s own refund rules; if Lyrtrip can&apos;t get them, you get a full refund. By asking you accept these terms.
        </p>
        <button onClick={submit} disabled={busy} className={`${primary} w-full`}>{busy ? 'Sending…' : 'Get my price'}</button>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Tickets for ${item.name}`}
        className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl shadow-xl p-5 sm:p-6 max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-widest text-brand-600">Tickets via Lyrtrip</p>
            <h2 className="text-lg font-bold text-gray-900">{item.name}</h2>
            <p className="text-sm text-gray-600">{[item.when, item.venue || item.address].filter(Boolean).join(' · ')}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-700 text-xl leading-none">×</button>
        </div>
        {error && <div className="mb-3 rounded-lg p-3 text-sm bg-red-50 border border-red-200 text-red-700">{error}</div>}
        {body}
      </div>
    </div>
  );
}
