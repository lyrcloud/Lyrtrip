// A place picked on the map, by "my location" or typed, split into the parts couriers and labels need

export interface AddressParts { line1: string; city: string; state: string; postalCode: string; country: string; countryName: string }

/** What a location field holds: always the text shown; the rest only when a real place was picked */
export interface Place { label: string; lat?: number; lng?: number; name?: string; parts?: AddressParts }

export const NO_PLACE: Place = { label: '' };

interface Component { long: string; short: string; types: string[] }

// Countries that write the house number before the street
const NUMBER_FIRST = new Set(['US', 'CA', 'GB', 'IE', 'AU', 'NZ', 'FR', 'IN', 'ZA', 'SG', 'PH', 'MY', 'LK', 'PK', 'BD']);

export function addressParts(components: Component[]): AddressParts {
  const find = (...types: string[]) => {
    for (const type of types) {
      const hit = components.find(c => c.types.includes(type));
      if (hit) return hit;
    }
    return undefined;
  };
  const country = find('country')?.short ?? '';
  const number = find('street_number')?.long ?? '', route = find('route')?.long ?? '';
  const street = route && (NUMBER_FIRST.has(country) ? [number, route] : [route, number]).filter(Boolean).join(' ');
  return {
    line1: street || (find('premise', 'establishment', 'point_of_interest')?.long ?? ''),
    city: find('locality', 'postal_town', 'sublocality_level_1', 'sublocality', 'administrative_area_level_3', 'administrative_area_level_2')?.long ?? '',
    state: find('administrative_area_level_1')?.short ?? '',
    postalCode: find('postal_code')?.long ?? '',
    country,
    countryName: find('country')?.long ?? '',
  };
}

// The "from" place follows the visitor from one service to the next, for this visit
let sharedFrom: Place = NO_PLACE;
export const getSharedFrom = () => sharedFrom;
export const setSharedFrom = (place: Place) => { sharedFrom = place; };
