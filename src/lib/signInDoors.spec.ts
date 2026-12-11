import { describe, expect, it } from 'vitest';
import { GAZER_DOOR, KEEPER_DOOR, signInDoorFor } from './signInDoors';

describe('signInDoorFor', () => {
	it('sends a gazer (the listener role) to Cloud Gazer', () => {
		expect(signInDoorFor('listener')).toEqual({ path: '/gazer', name: 'Cloud Gazer' });
		expect(signInDoorFor('listener')).toBe(GAZER_DOOR);
	});

	it('sends everyone else to Cloud Keeper, an unknown role included', () => {
		for (const role of ['admin', 'contributor', 'user', '', null, undefined]) {
			expect(signInDoorFor(role)).toBe(KEEPER_DOOR);
		}
		expect(KEEPER_DOOR).toEqual({ path: '/keeper', name: 'Cloud Keeper' });
	});
});
