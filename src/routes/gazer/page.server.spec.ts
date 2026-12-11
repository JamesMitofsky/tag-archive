import { beforeAll, describe, expect, it, vi } from 'vitest';

await vi.hoisted(async () => {
	const { useTestDatabaseUrl } = await import('#lib/server/db/testing.ts');
	useTestDatabaseUrl();
	process.env.ORIGIN = 'http://localhost:5173';
	process.env.BETTER_AUTH_SECRET = 'gazer-door-secret-that-is-long-enough-0123456789';
});
vi.mock('$app/env/private', async () => (await import('#lib/testing/env.ts')).privateEnv());
vi.mock('$app/env', () => ({ dev: false, building: false }));

const { migrateTestDatabase } = await import('#lib/server/db/testing.ts');
const { db } = await import('#lib/server/db/index.ts');
const { artefact, user } = await import('#lib/server/db/schema.ts');
const { setListenerAccess } = await import('#lib/server/listeners.ts');
const { load: gazerLoad } = await import('./+page.server');
const { load: keeperLoad } = await import('../keeper/+page.server');

beforeAll(async () => {
	await migrateTestDatabase();
	await db.insert(user).values([
		{ id: 'admin', name: 'Ada', email: 'a@test', role: 'admin' },
		{ id: 'lena', name: 'Lena', email: 'l@test', role: 'listener' }
	]);
	await db.insert(artefact).values({ id: 1, artefact: 'Program', date: '2023-07' });
	await setListenerAccess('admin', 'lena', { artefactIds: [1], walk: true });
});

const admin = { user: { id: 'admin', email: 'a@test', role: 'admin' } };
const lena = { listener: { id: 'lena', email: 'l@test', role: 'listener' } };

async function run(load: typeof gazerLoad | typeof keeperLoad, locals: object) {
	const headers: Record<string, string> = {};
	try {
		const data = await load({
			locals,
			setHeaders: (h: object) => Object.assign(headers, h)
		} as never);
		return { data: data as Record<string, unknown>, headers };
	} catch (thrown) {
		return { thrown, headers };
	}
}

describe('the two sign-in doors', () => {
	it('keeps both out of search engines', async () => {
		expect((await run(gazerLoad, {})).headers['x-robots-tag']).toBe('noindex');
		expect((await run(keeperLoad, {})).headers['x-robots-tag']).toBe('noindex');
	});

	it('greets a signed-out visitor at either door', async () => {
		expect((await run(gazerLoad, {})).data).toEqual({ listener: null });
		expect((await run(keeperLoad, {})).data).toEqual({ user: null });
	});

	it('sends a keeper from the gazer door to their own', async () => {
		expect((await run(gazerLoad, admin)).thrown).toMatchObject({
			status: 303,
			location: '/keeper'
		});
	});

	it('sends a gazer from the keeper door to their own', async () => {
		expect((await run(keeperLoad, lena)).thrown).toMatchObject({ status: 303, location: '/gazer' });
	});

	it('lists what a gazer was given, and lets no cache keep it', async () => {
		const { data, headers } = await run(gazerLoad, lena);
		expect(data).toEqual({
			listener: {
				email: 'l@test',
				given: {
					artefacts: [{ id: 1, title: 'Program', date: '2023-07' }],
					albums: [],
					walk: true
				}
			}
		});
		expect(headers['cache-control']).toBe('private, no-store');
	});
});
