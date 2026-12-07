import { beforeAll, describe, expect, it, vi } from 'vitest';

await vi.hoisted(async () => {
	const { useTestDatabaseUrl } = await import('#lib/server/db/testing.ts');
	useTestDatabaseUrl();
	process.env.BETTER_AUTH_SECRET = 'listening-secret';
});
vi.mock('$app/env/private', async () => (await import('#lib/testing/env.ts')).privateEnv());
vi.mock('$app/env', () => ({ dev: false, building: false }));

const { migrateTestDatabase } = await import('#lib/server/db/testing.ts');
const { db } = await import('#lib/server/db/index.ts');
const { user } = await import('#lib/server/db/schema.ts');
const { verifyFileGrant } = await import('#lib/access/fileGrant.ts');
const { tracks } = await import('#lib/meditationWalk.ts');
const { setListenerAccess } = await import('#lib/server/listeners.ts');
const { load } = await import('./+page.server');

beforeAll(async () => {
	await migrateTestDatabase();
	await db.insert(user).values([
		{ id: 'admin', name: 'Ada', email: 'a@test', role: 'admin' },
		{ id: 'wren', name: 'Wren', email: 'w@test', role: 'listener' },
		{ id: 'nia', name: 'Nia', email: 'n@test', role: 'listener' }
	]);
	await setListenerAccess('admin', 'wren', { walk: true });
});

async function run(locals: object) {
	const headers: Record<string, string> = {};
	try {
		const data = (await load({
			locals,
			setHeaders: (h: object) => Object.assign(headers, h)
		} as never)) as { tracks: { url: string; title: string }[]; access: object };
		return { data, headers };
	} catch (thrown) {
		return { thrown: thrown as { status: number; location: string }, headers };
	}
}

const as = (id: string) => ({ listener: { id, email: `${id}@test`, role: 'listener' } });

describe('/listening/meditation-walk', () => {
	it('gives a listener every chapter, each signed for them alone to fetch', async () => {
		const { data, headers } = await run(as('wren'));
		expect(headers['cache-control']).toBe('private, no-store');
		expect(data?.tracks.map((t) => t.title)).toEqual(tracks.map((t) => t.title));
		for (const t of data!.tracks) {
			const url = new URL(t.url, 'https://archive.test');
			expect(url.pathname.startsWith('/audio/meditation-walk/')).toBe(true);
			const request = { pathname: url.pathname, search: url.search, method: 'GET' };
			expect(await verifyFileGrant('listening-secret', request), t.title).toBe(true);
		}
		expect(data?.access).toEqual({ artefacts: 0, albums: 0, walk: true });
	});

	it('sends a listener without the walk back to their own page', async () => {
		expect((await run(as('nia'))).thrown).toMatchObject({ status: 303, location: '/listening' });
	});

	it('sends a keeper or a garden visitor to the public walk, anyone else to the locked page', async () => {
		const keeper = { user: { id: 'admin', email: 'a@test', role: 'admin' } };
		const tapped = { pass: { kind: 't', issuedAt: 0, expiresAt: Infinity } };
		for (const locals of [keeper, tapped]) {
			expect((await run(locals)).thrown).toMatchObject({ location: '/meditation-walk' });
		}
		expect((await run({})).thrown).toMatchObject({ location: '/locked' });
	});
});
