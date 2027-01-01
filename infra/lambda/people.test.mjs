import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanPeople, peopleForPayment } from './people.mjs';

const fail = m => { throw new Error(m); };
const ids = ['Passport', "Driver's licence"];
const charter = { idTypes: ids, noun: 'Passenger', weight: true };
const moped = { idTypes: ids, noun: 'Rider', weight: false, licence: true, minAge: 16, on: '2027-06-01' };
const ann = { fullName: 'Ann Lee', dateOfBirth: '1990-02-03', nationality: 'Indian', weightKg: '61', idType: 'Passport', idNumber: 'x123' };

test('a price needs only the number of people', () => {
  const rows = cleanPeople([{}, {}], charter, { full: false, fail });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { fullName: '', dateOfBirth: '', nationality: '', weightKg: 0, idType: '', idNumber: '' });
});

test('payment is refused until every detail is there', () => {
  const blank = cleanPeople([{}, {}], charter, { full: false, fail });
  assert.throws(() => peopleForPayment(undefined, blank, charter, fail), /Passenger 1: enter the full name/);
  assert.throws(() => peopleForPayment([ann, { ...ann, weightKg: '' }], blank, charter, fail), /Passenger 2: enter the body weight/);
  assert.throws(() => peopleForPayment([ann, { ...ann, idNumber: '' }], blank, charter, fail), /Passenger 2: choose the photo ID/);
  const ok = peopleForPayment([ann, ann], blank, charter, fail);
  assert.equal(ok[0].weightKg, 61);
  assert.equal(ok[0].idNumber, 'X123');
  assert.deepEqual(peopleForPayment(undefined, ok, charter, fail), ok);  // saved details are enough
});

test('the number of people priced cannot change at payment', () => {
  assert.throws(() => peopleForPayment([ann, ann], [ann], charter, fail), /for 1 person/);
});

test('mopeds need a licence and the minimum age', () => {
  assert.throws(() => peopleForPayment([ann], [{}], moped, fail), /driving licence/);
  const rider = { ...ann, idType: "Driver's licence" };
  assert.throws(() => peopleForPayment([{ ...rider, dateOfBirth: '2012-01-01' }], [{}], moped, fail), /at least 16/);
  assert.equal(peopleForPayment([rider], [{}], moped, fail)[0].weightKg, 0);
});

test('ticket holders have no weight', () => {
  assert.ok(!('weightKg' in cleanPeople([ann], { idTypes: ids, noun: 'Attendee' }, { full: true, fail })[0]));
});
