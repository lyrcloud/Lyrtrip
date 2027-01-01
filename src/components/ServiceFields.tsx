'use client';

import { useEffect, useState } from 'react';
import LocationPicker from '@/components/LocationPicker';
import type { AuthenticatedUser } from '@/lib/auth';
import { getSharedFrom, setSharedFrom, type Place } from '@/lib/place';

// The few fields every service shares: where from, where to, and how to reach the customer.

export const fieldClass = 'w-full px-4 py-3 text-base text-gray-900 bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:bg-white focus:border-brand-500 focus:ring-4 focus:ring-brand-100';
export const fieldLabelClass = 'block text-sm font-semibold text-gray-700 mb-1';

export function PlaceField({ label, value, onChange, placeholder, nearMe = false }: {
  label: string; value: Place; onChange: (p: Place) => void; placeholder: string; nearMe?: boolean;
}) {
  return (
    <div>
      <span className={fieldLabelClass}>{label}</span>
      <LocationPicker ariaLabel={label} initialValue={value.label} autoNearMe={nearMe && !value.label} placeholder={placeholder}
        onText={text => onChange({ label: text })}
        onLocationSelect={l => onChange({ label: l.address, lat: l.lat, lng: l.lng, name: l.name, parts: l.parts })} />
    </div>
  );
}

/** The "from" place, kept as the visitor moves between services */
export function useFromPlace(): [Place, (p: Place) => void] {
  const [from, setFrom] = useState<Place>(getSharedFrom);
  return [from, p => { setFrom(p); setSharedFrom(p); }];
}

export function TypePills({ types, value, onChange, label }: { types: Record<string, string>; value: string; onChange: (id: string) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
      {Object.entries(types).map(([id, name]) => (
        <button key={id} type="button" role="radio" aria-checked={value === id} onClick={() => onChange(id)}
          className={`rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${value === id ? 'bg-btn text-white shadow-sm' : 'bg-white text-gray-700 ring-1 ring-gray-200 hover:ring-brand-300'}`}>
          {name.replace(/ \(.*\)$/, '')}
        </button>
      ))}
    </div>
  );
}

export interface Contact { name: string; email: string; phone: string }
const CONTACT_KEY = 'lyrtrip_contact';

/** Name, email and phone from the account, or as last typed on this device by the same person */
export function useContact(user: AuthenticatedUser | null) {
  const [contact, setContact] = useState<Contact>({ name: '', email: '', phone: '' });
  const [asked, setAsked] = useState<(keyof Contact)[]>(['name', 'email', 'phone']);
  const id = user?.id ?? '';
  useEffect(() => {
    let saved: Partial<Contact> = {};
    try {
      const v = JSON.parse(localStorage.getItem(CONTACT_KEY) ?? 'null');
      if (v && v.id === id) saved = v;
    } catch { /* storage blocked */ }
    const known = { name: user?.name || saved.name || '', email: user?.email || saved.email || '', phone: user?.phone || saved.phone || '' };
    // Storage and the account are only readable after mount
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setContact(known);
    setAsked((['name', 'email', 'phone'] as const).filter(k => !known[k]));
  }, [id, user?.name, user?.email, user?.phone]);
  const save = () => { try { localStorage.setItem(CONTACT_KEY, JSON.stringify({ id, ...contact })); } catch { /* storage blocked */ } };
  return { contact, setContact, asked, askAll: () => setAsked(['name', 'email', 'phone']), save };
}

const CONTACT_FIELDS = {
  name: { label: 'Your name', type: 'text', placeholder: '', autoComplete: 'name' },
  email: { label: 'Your email', type: 'email', placeholder: '', autoComplete: 'email' },
  phone: { label: 'Your phone', type: 'tel', placeholder: '+1 718 555 0100', autoComplete: 'tel' },
} as const;

/** Asks only for what the account doesn't already say */
export function ContactFields({ state }: { state: ReturnType<typeof useContact> }) {
  const { contact, setContact, asked, askAll } = state;
  const known = (['name', 'email', 'phone'] as const).filter(k => !asked.includes(k));
  return (
    <div className="space-y-2">
      {asked.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {asked.map(k => {
            const f = CONTACT_FIELDS[k];
            return (
              <label key={k} className="block"><span className={fieldLabelClass}>{f.label}</span>
                <input className={fieldClass} type={f.type} placeholder={f.placeholder} autoComplete={f.autoComplete} maxLength={120}
                  value={contact[k]} onChange={e => setContact({ ...contact, [k]: e.target.value })} /></label>
            );
          })}
        </div>
      )}
      {known.length > 0 && (
        <p className="text-xs text-gray-500">
          We&apos;ll use {known.map(k => contact[k]).join(' · ')}. <button type="button" onClick={askAll} className="font-semibold text-brand-700 underline">Change</button>
        </p>
      )}
    </div>
  );
}
