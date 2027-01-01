'use client';

import { fieldClass } from '@/components/ServiceFields';

export interface Person { fullName: string; dateOfBirth: string; nationality: string; idType: string; idNumber: string; weightKg?: string }

/** True when everyone's ID details are filled in, so the customer can go straight to payment */
export const peopleReady = (people: (Omit<Person, 'weightKg'> & { weightKg?: string | number })[], weight: boolean) =>
  people.every(p => p.fullName && p.dateOfBirth && p.nationality && p.idType && p.idNumber && (!weight || Number(p.weightKg) > 0));

// Asked once the customer accepts a price: who is coming, as on their photo ID
export default function PeopleFields<T extends Person>({ people, onChange, idTypes, weight = false, noun = 'Person', first }: {
  people: T[]; onChange: (people: T[]) => void; idTypes: string[]; weight?: boolean; noun?: string; first?: string;
}) {
  const set = (i: number, patch: Partial<Person>) => onChange(people.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      {people.map((p, i) => (
        <div key={i} className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl ring-1 ring-gray-100 p-3">
          <p className="col-span-full text-xs text-gray-500"><b className="text-gray-900">{i === 0 && first ? first : `${noun} ${i + 1}`}</b>, as on their photo ID{weight ? ' (the crew needs the weight for safe loading)' : ''}</p>
          <input aria-label="Full name" className={`${fieldClass} col-span-2 sm:col-span-1 self-start`} placeholder="Full name" maxLength={80} value={p.fullName} onChange={e => set(i, { fullName: e.target.value })} />
          <label className="block"><input aria-label="Date of birth" className={fieldClass} type="date" max={today} value={p.dateOfBirth} onChange={e => set(i, { dateOfBirth: e.target.value })} /><span className="text-xs text-gray-500">Date of birth</span></label>
          <input aria-label="Nationality" className={`${fieldClass} self-start`} placeholder="Nationality" maxLength={60} value={p.nationality} onChange={e => set(i, { nationality: e.target.value })} />
          {weight && <input aria-label="Weight in kg" className={fieldClass} type="number" min={3} max={250} placeholder="Weight (kg)" value={p.weightKg ?? ''} onChange={e => set(i, { weightKg: e.target.value })} />}
          <select aria-label="Photo ID" className={fieldClass} value={p.idType} onChange={e => set(i, { idType: e.target.value })}>
            <option value="">Photo ID…</option>{idTypes.map(id => <option key={id}>{id}</option>)}
          </select>
          <input aria-label="ID number" className={fieldClass} placeholder="ID number" maxLength={30} value={p.idNumber} onChange={e => set(i, { idNumber: e.target.value })} />
        </div>
      ))}
    </>
  );
}
