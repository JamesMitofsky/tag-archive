import { beforeAll, describe, expect, it, vi } from 'vitest';

await vi.hoisted(async () => {
	const { useTestDatabaseUrl } = await import('#lib/server/db/testing.ts');
	useTestDatabaseUrl();
});
vi.mock('$app/env/private', async () => (await import('#lib/testing/env.ts')).privateEnv());

const { migrateTestDatabase } = await import('#lib/server/db/testing.ts');
const { db } = await import('#lib/server/db/index.ts');
const { album, artefact, track, user } = await import('#lib/server/db/schema.ts');
const { listenerAccess, loadListenerAlbums, loadListenerArtefacts } =
	await import('#lib/server/listeners.ts');
const { actions, load } = await import('./+page.server');

beforeAll(async () => {
	await migrateTestDatabase();
	await db.insert(user).values([
		{ id: 'a', name: 'Ada Admin', email: 'a@test', role: 'admin' },
		{ id: 'c', name: 'Cal', email: 'c@test', role: 'contributor' },
		{ id: 'l', name: 'Lena', email: 'l@test', role: 'listener' }
	]);
	await db.insert(artefact).values([
		{ id: 1, artefact: 'Program' },
		{ id: 2, artefact: 'Zine' }
	]);
	await db.insert(album).values([
		{ id: 1, title: 'Live set', date: '2024' },
		{ id: 2, title: 'Older tape', date: '2023' }
	]);
	await db.insert(track).values(
		[1, 2].map((id) => ({
			albumId: id,
			title: `Track ${id}`,
			url: `https://bucket.test/tracks/${id}.mp3`,
			type: 'audio/mpeg' as const,
			bytes: 1000
		}))
	);
});

const admin = { user: { id: 'a', email: 'a@test', role: 'admin' } };
const contributor = { user: { id: 'c', email: 'c@test', role: 'contributor' } };
const listener = { listener: { id: 'l', email: 'l@test', role: 'listener' } };

type Extra = { albums?: string[]; walk?: boolean };

function post(ids: string[], extra: Extra) {
	const body = new FormData();
	for (const id of ids) body.append('artefact', id);
	for (const id of extra.albums ?? []) body.append('album', id);
	// An unticked checkbox sends nothing, as a browser's form does.
	if (extra.walk) body.append('walk', 'on');
	return new Request('https://archive.test/keeper/settings/accounts/l', { method: 'POST', body });
}

async function save(id: string, ids: string[], locals: object = admin, extra: Extra = {}) {
	try {
		return await actions.save({ request: post(ids, extra), locals, params: { id } } as never);
	} catch (thrown) {
		return { thrown: thrown as { status: number } };
	}
}

const givenTo = async (id: string) => (await loadListenerArtefacts(id)).map((a) => a.id).sort();

describe('/keeper/settings/accounts/[id]', () => {
	it('is for admins only, on the load and on the action', async () => {
		for (const locals of [contributor, listener, {}]) {
			await expect(load({ locals, params: { id: 'l' } } as never)).rejects.toMatchObject({
				status: 303
			});
			expect(await save('l', ['1'], locals)).toMatchObject({ thrown: { status: 303 } });
		}
		expect(await givenTo('l')).toEqual([]);
	});

	it('saves what was ticked, and loads it back ticked', async () => {
		expect(await save('l', ['2', '1', 'nope', '-3'])).toEqual({ saved: true });
		expect(await givenTo('l')).toEqual([1, 2]);
		expect(await save('l', ['2'])).toEqual({ saved: true });
		const data = (await load({ locals: admin, params: { id: 'l' } } as never)) as {
			isListener: boolean;
			choices: { id: number; chosen: boolean }[];
		};
		expect(data.isListener).toBe(true);
		expect(data.choices.map((c) => [c.id, c.chosen])).toEqual([
			[1, false],
			[2, true]
		]);
	});

	it('saves albums and the walk with the artefacts, and loads them back ticked', async () => {
		expect(await save('l', ['1'], admin, { albums: ['2', 'x'], walk: true })).toEqual({
			saved: true
		});
		expect(await listenerAccess('l')).toEqual({ artefacts: 1, albums: 1, walk: true });
		expect((await loadListenerAlbums('l')).map((a) => a.id)).toEqual([2]);
		const data = (await load({ locals: admin, params: { id: 'l' } } as never)) as {
			albums: { id: number; chosen: boolean }[];
			walk: boolean;
		};
		expect(data.walk).toBe(true);
		expect(data.albums.map((a) => [a.id, a.chosen])).toEqual([
			[1, false],
			[2, true]
		]);
	});

	it('takes away what is left unticked, the walk included', async () => {
		await save('l', ['1'], admin, { albums: ['1'], walk: true });
		expect(await save('l', [])).toEqual({ saved: true });
		expect(await listenerAccess('l')).toEqual({ artefacts: 0, albums: 0, walk: false });
	});

	it('chooses nothing for an account that is not a listener', async () => {
		const data = (await load({ locals: admin, params: { id: 'c' } } as never)) as {
			isListener: boolean;
			choices: unknown[];
		};
		expect(data).toMatchObject({ isListener: false, choices: [], albums: [], walk: false });
		expect(await save('c', ['1'], admin, { walk: true })).toMatchObject({ status: 400 });
	});

	it('answers 404 for an account that does not exist', async () => {
		await expect(load({ locals: admin, params: { id: 'x' } } as never)).rejects.toMatchObject({
			status: 404
		});
		expect(await save('x', ['1'])).toMatchObject({ status: 404 });
	});
});
