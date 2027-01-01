// The people on a booking (charter passengers, bike riders, ticket holders). A price needs only how many
// there are; their ID details are required when the customer accepts the price and pays.

const text = (v, max) => String(v ?? '').trim().slice(0, max);
const birthDay = v => (/^(19|20)\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(text(v, 10)) ? text(v, 10) : '');

/**
 * Cleans the list. With `full`, every ID detail must be there and valid; `fail(message)` must throw.
 * rule: { idTypes, noun: 'Passenger', weight, licence, minAge, on } (`on` = the booking's day, for the age check)
 */
export function cleanPeople(list, rule, { full, fail }) {
  return list.map((p, i) => {
    const kg = Math.round(Number(p?.weightKg));
    const row = {
      fullName: text(p?.fullName, 80), dateOfBirth: birthDay(p?.dateOfBirth), nationality: text(p?.nationality, 60),
      ...(rule.weight != null && { weightKg: rule.weight && kg >= 3 && kg <= 250 ? kg : 0 }),
      idType: rule.idTypes.includes(p?.idType) ? p.idType : '', idNumber: text(p?.idNumber, 30).toUpperCase(),
    };
    if (!full) return row;
    const stop = m => fail(list.length > 1 ? `${rule.noun} ${i + 1}: ${m}` : m[0].toUpperCase() + m.slice(1));
    if (row.fullName.length < 2) stop('enter the full name as on their ID');
    if (!row.dateOfBirth || Date.parse(row.dateOfBirth) > Date.now()) stop('enter a valid date of birth');
    if (!row.nationality) stop('enter the nationality');
    if (rule.weight && !row.weightKg) stop('enter the body weight in kg (operators need it for safe loading)');
    if (!row.idType || row.idNumber.length < 3) stop('choose the photo ID they will bring and enter its number');
    if (rule.licence && row.idType !== "Driver's licence") stop("mopeds and scooters need a driving licence: choose Driver's licence and enter its number");
    if (rule.minAge && Date.parse(row.dateOfBirth) > Date.parse(rule.on) - rule.minAge * 365.25 * 86400 * 1000) stop(`riders must be at least ${rule.minAge}`);
    return row;
  });
}

/** At payment: the details just given (for the same number of people as was priced) or those already saved, all complete */
export function peopleForPayment(given, saved, rule, fail) {
  if (Array.isArray(given) && given.length !== saved.length) fail(`The price is for ${saved.length} ${saved.length === 1 ? 'person' : 'people'}. Ask for a new price to change that.`);
  return cleanPeople(Array.isArray(given) ? given : saved, rule, { full: true, fail });
}
