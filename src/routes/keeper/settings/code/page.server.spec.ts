import { describe, expect, it } from 'vitest';
import { KEEPER_CODE } from '#lib/server/keeperCode.ts';
import component from './+page.svelte?raw';
import { load } from './+page.server';

const admin = { user: { id: 'a', email: 'a@test', role: 'admin' } };
const contributor = { user: { id: 'c', email: 'c@test', role: 'contributor' } };
// hooks.server.ts never puts a listener on `locals.user` (see #lib/roles).
const listener = { listener: { id: 'l', email: 'l@test', role: 'listener' } };

function run(locals: object) {
	try {
		return { data: load({ locals } as never) };
	} catch (thrown) {
		return { thrown };
	}
}

describe('/keeper/settings/code', () => {
	it('sends everyone but an admin back to the hub, without the code', () => {
		for (const locals of [contributor, listener, {}]) {
			expect(run(locals)).toEqual({
				thrown: expect.objectContaining({ status: 303, location: '/keeper' })
			});
		}
	});

	it('hands an admin the code', () => {
		expect(run(admin)).toEqual({ data: { code: KEEPER_CODE } });
		expect(KEEPER_CODE.articles.length).toBeGreaterThan(0);
	});

	it('keeps the text out of the page component, which ships to every keeper', () => {
		// Written into the component, the text would sit in a client chunk any
		// keeper could fetch, whatever the load decides (see #lib/server/keeperCode).
		expect(component).toContain('data.code.articles');
		for (const text of [
			KEEPER_CODE.preamble,
			...KEEPER_CODE.articles.flatMap((a) => [a.title, a.body])
		]) {
			expect(component).not.toContain(text);
		}
	});
});
