import { describe, expect, it } from 'vitest';
import { addressParts } from '@/lib/place';

const c = (long: string, type: string, short = long) => ({ long, short, types: [type] });

describe('addressParts', () => {
  it('splits a US address, number first', () => {
    expect(addressParts([c('160-01', 'street_number'), c('Jamaica Avenue', 'route'), c('Queens', 'sublocality_level_1'), c('New York', 'administrative_area_level_1', 'NY'), c('United States', 'country', 'US'), c('11432', 'postal_code')]))
      .toEqual({ line1: '160-01 Jamaica Avenue', city: 'Queens', state: 'NY', postalCode: '11432', country: 'US', countryName: 'United States' });
  });
  it('puts the number after the street where that is the custom', () => {
    expect(addressParts([c('5', 'street_number'), c('Hauptstraße', 'route'), c('Berlin', 'locality'), c('Germany', 'country', 'DE')]).line1).toBe('Hauptstraße 5');
  });
  it('leaves the street empty for a whole city', () => {
    expect(addressParts([c('Dubai', 'locality'), c('United Arab Emirates', 'country', 'AE')])).toMatchObject({ line1: '', city: 'Dubai', country: 'AE' });
  });
});
