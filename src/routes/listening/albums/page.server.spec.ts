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
const { album, track, user } = await import('#lib/server/db/schema.ts');
const { setListenerAccess } = await import('#lib/server/listeners.ts');
const { load: loadAlbums } = await import('./+page.server');
const { load: loadAlbum } = await import('./[id]/+page.server');

beforeAll(async () => {
	await migrateTestDatabase();
	await db.insert(user).values([
		{ id: 'admin', name: 'Ada', email: 'a@test', role: 'admin' },
		{ id: 'lena', name: 'Lena', email: 'l@test', role: 'listener' },
		{ id: 'nia', name: 'Nia', email: 'n@test', role: 'listener' }
	]);
	await db.insert(album).values([
		{ id: 1, title: 'Live set', date: '2024' },
		{ id: 2, title: 'Not for Lena', date: '2023' }
	]);
	await db.insert(track).values(
		[1, 2].map((albumId) => ({
			albumId,
			title: `Track ${albumId}`,
			url: `https://pub.r2.test/tracks/${albumId}.mp3`,
			type: 'audio/mpeg' as const,
			bytes: 1000
		}))
	);
	await setListenerAccess('admin', 'lena', { albumIds: [1] });
});

type Outcome = {
	data?: Record<string, unknown>;
	thrown?: { status: number; location: string };
	headers: Record<string, string>;
};

async function run(load: (event: never) => unknown, locals: object, params = {}): Promise<Outcome> {
	const headers: Record<string, string> = {};
	try {
		const data = await load({
			locals,
			params,
			setHeaders: (h: object) => Object.assign(headers, h)
		} as never);
		return { data: data as Record<string, unknown>, headers };
	} catch (thrown) {
		return { thrown: thrown as Outcome['thrown'], headers };
	}
}

const as = (id: string) => ({ listener: { id, email: `${id}@test`, role: 'listener' } });
const keeper = { user: { id: 'admin', email: 'a@test', role: 'admin' } };
const tapped = { pass: { kind: 't', issuedAt: 0, expiresAt: Infinity } };

describe('/listening/albums', () => {
	it('shows a listener their albums alone, uncached, with the nav’s counts', async () => {
		const { data, headers } = await run(loadAlbums, as('lena'));
		expect(headers['cache-control']).toBe('private, no-store');
		expect((data?.albums as { id: number }[]).map((a) => a.id)).toEqual([1]);
		expect(data?.access).toEqual({ artefacts: 0, albums: 1, walk: false });
	});

	it('sends a listener without albums back to their own page', async () => {
		expect((await run(loadAlbums, as('nia'))).thrown).toMatchObject({
			status: 303,
			location: '/listening'
		});
	});

	it('sends a keeper or a garden visitor to /albums, anyone else to the locked page', async () => {
		for (const locals of [keeper, tapped]) {
			expect((await run(loadAlbums, locals)).thrown).toMatchObject({ location: '/albums' });
		}
		expect((await run(loadAlbums, {})).thrown).toMatchObject({ location: '/locked' });
	});
});

describe('/listening/albums/[id]', () => {
	it('plays an album the listener was given', async () => {
		const { data, headers } = await run(loadAlbum, as('lena'), { id: '1' });
		expect(headers['cache-control']).toBe('private, no-store');
		expect(data?.album).toMatchObject({ id: 1, title: 'Live set' });
	});

	it('sends a listener back to their albums from one they weren’t given, or no album', async () => {
		for (const id of ['2', '999', 'x', '0', '1.5']) {
			expect((await run(loadAlbum, as('lena'), { id })).thrown, id).toMatchObject({
				status: 303,
				location: '/listening/albums'
			});
		}
	});

	it('sends a keeper to the same album on /albums', async () => {
		expect((await run(loadAlbum, keeper, { id: '2' })).thrown).toMatchObject({
			location: '/albums/2'
		});
		expect((await run(loadAlbum, keeper, { id: 'x' })).thrown).toMatchObject({
			location: '/albums'
		});
	});
});
