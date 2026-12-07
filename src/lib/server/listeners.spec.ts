import { eq } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

await vi.hoisted(async () => {
	const { useTestDatabaseUrl } = await import('#lib/server/db/testing.ts');
	useTestDatabaseUrl();
});
vi.mock('$app/env/private', async () => (await import('#lib/testing/env.ts')).privateEnv());

const { migrateTestDatabase } = await import('#lib/server/db/testing.ts');
const { db } = await import('#lib/server/db/index.ts');
const {
	album,
	artefact,
	artefactProvenance,
	event,
	listenerAlbum,
	listenerArtefact,
	listenerWalk,
	person,
	track,
	user
} = await import('#lib/server/db/schema.ts');
const {
	countListenerAccess,
	hasListenerWalk,
	listAlbumChoices,
	listArtefactChoices,
	listenerAccess,
	loadListenerAlbums,
	loadListenerArtefacts,
	setListenerAccess,
	setListenerArtefacts
} = await import('./listeners');

beforeAll(async () => {
	await migrateTestDatabase();
	await db.insert(user).values([
		{ id: 'admin', name: 'Ada', email: 'a@test', role: 'admin' },
		{ id: 'lena', name: 'Lena', email: 'l@test', role: 'listener' },
		{ id: 'lou', name: 'Lou', email: 'lou@test', role: 'listener' },
		{ id: 'cal', name: 'Cal', email: 'c@test', role: 'contributor' }
	]);
	await db.insert(event).values([
		{ id: 1, title: 'Vetted walk', date: '2024-05-01' },
		{ id: 2, title: 'Proposed jam', date: '2024-06-01', proposedAddition: true }
	]);
	await db.insert(artefact).values([
		{ id: 1, artefact: 'Program', eventId: 1, date: '2024-05-01', location: 'Binder' },
		{ id: 2, artefact: 'Zine', eventId: 2, date: '2024-06' },
		{ id: 3, artefact: 'Undated sign' },
		{ id: 4, artefact: 'Awaiting review', proposedAddition: true }
	]);
	await db.insert(person).values({ id: 1, name: 'Rachel' });
	await db.insert(artefactProvenance).values({ artefactId: 1, personId: 1 });
	await db.insert(album).values([
		{ id: 1, title: 'Live set', artist: 'The Band', eventId: 1, date: '2024-07' },
		{ id: 2, title: 'Half-made', date: '2024-08' },
		{ id: 3, title: 'Awaiting review', proposedAddition: true },
		{ id: 4, title: 'Older tape', date: '2023' }
	]);
	const tune = (id: number, albumId: number, position: number) => ({
		id,
		albumId,
		position,
		title: `Track ${id}`,
		url: `https://bucket.test/tracks/${id}.mp3`,
		type: 'audio/mpeg' as const,
		bytes: 1000,
		duration: 60,
		originalName: `${id}.mp3`,
		createdBy: 'admin',
		updatedBy: 'admin'
	});
	// Album 2 has no track, a create that failed halfway: never shown or offered.
	await db.insert(track).values([tune(1, 1, 1), tune(2, 1, 0), tune(3, 3, 0), tune(4, 4, 0)]);
});

beforeEach(async () => {
	await db.delete(listenerArtefact);
	await db.delete(listenerAlbum);
	await db.delete(listenerWalk);
});

const given = async (userId: string) =>
	(await loadListenerArtefacts(userId)).map((a) => a.id).sort();

describe('loadListenerArtefacts', () => {
	it('loads only what was given to that account, newest first, the undated last', async () => {
		await setListenerArtefacts('admin', 'lena', [3, 1, 2]);
		await setListenerArtefacts('admin', 'lou', [3]);
		const rows = await loadListenerArtefacts('lena');
		expect(rows.map((a) => a.id)).toEqual([2, 1, 3]);
		expect(rows.find((a) => a.id === 1)).toMatchObject({
			event: 'Vetted walk',
			provenance: ['Rachel']
		});
		expect(await given('lou')).toEqual([3]);
		expect(await given('cal')).toEqual([]);
	});

	it('names an event only while it is vetted, like the public archive', async () => {
		await setListenerArtefacts('admin', 'lena', [2]);
		expect((await loadListenerArtefacts('lena'))[0]).toMatchObject({ id: 2, event: null });
	});

	it('hides a given artefact still awaiting review', async () => {
		await db.insert(listenerArtefact).values({ userId: 'lena', artefactId: 4 });
		expect(await given('lena')).toEqual([]);
		expect((await countListenerAccess()).get('lena')).toBeUndefined();
	});
});

describe('setListenerArtefacts', () => {
	it('gives exactly the chosen artefacts, replacing what was there', async () => {
		expect(await setListenerArtefacts('admin', 'lena', [1, 2])).toBe('updated');
		expect(await setListenerArtefacts('admin', 'lena', [2, 3, 3])).toBe('updated');
		expect(await given('lena')).toEqual([2, 3]);
		expect(await setListenerArtefacts('admin', 'lena', [])).toBe('updated');
		expect(await given('lena')).toEqual([]);
	});

	it('stamps who gave each artefact, and keeps the first stamp on a re-save', async () => {
		await setListenerArtefacts('admin', 'lena', [1]);
		await db.update(user).set({ role: 'admin' }).where(eq(user.id, 'cal'));
		await setListenerArtefacts('cal', 'lena', [1, 3]);
		await db.update(user).set({ role: 'contributor' }).where(eq(user.id, 'cal'));
		const rows = await db
			.select({ artefactId: listenerArtefact.artefactId, by: listenerArtefact.createdBy })
			.from(listenerArtefact)
			.orderBy(listenerArtefact.artefactId);
		expect(rows).toEqual([
			{ artefactId: 1, by: 'admin' },
			{ artefactId: 3, by: 'cal' }
		]);
	});

	it('ignores ids that name no vetted artefact', async () => {
		await setListenerArtefacts('admin', 'lena', [1, 4, 999]);
		const rows = await db.select().from(listenerArtefact);
		expect(rows.map((r) => r.artefactId)).toEqual([1]);
	});

	it('leaves alone a row for an artefact awaiting review, which the page never offers', async () => {
		await db.insert(listenerArtefact).values({ userId: 'lena', artefactId: 4 });
		await setListenerArtefacts('admin', 'lena', [1]);
		const rows = await db.select().from(listenerArtefact).orderBy(listenerArtefact.artefactId);
		expect(rows.map((r) => r.artefactId)).toEqual([1, 4]);
	});

	it('refuses an account that is not a listener, and one that does not exist', async () => {
		expect(await setListenerArtefacts('admin', 'cal', [1])).toBe('not-listener');
		expect(await setListenerArtefacts('admin', 'nobody', [1])).toBe('missing');
		expect(await db.select().from(listenerArtefact)).toEqual([]);
	});
});

describe('listArtefactChoices / countListenerArtefacts', () => {
	it('offers every vetted artefact by number, marking those given', async () => {
		await setListenerArtefacts('admin', 'lena', [3]);
		expect(await listArtefactChoices('lena')).toEqual([
			{ id: 1, artefact: 'Program', date: '2024-05-01', event: 'Vetted walk', chosen: false },
			{ id: 2, artefact: 'Zine', date: '2024-06', event: null, chosen: false },
			{ id: 3, artefact: 'Undated sign', date: null, event: null, chosen: true }
		]);
	});

	it('counts what each account was given, as its pages will show it', async () => {
		await setListenerAccess('admin', 'lena', { artefactIds: [1, 2], albumIds: [1, 2], walk: true });
		await setListenerArtefacts('admin', 'lou', [3]);
		// Lena's album 2 has no track, so her page shows one album, and so does the count.
		expect(Object.fromEntries(await countListenerAccess())).toEqual({
			lena: { artefacts: 2, albums: 1, walk: true },
			lou: { artefacts: 1, albums: 0, walk: false }
		});
		expect(await listenerAccess('cal')).toEqual({ artefacts: 0, albums: 0, walk: false });
	});
});

describe('albums', () => {
	const albumsOf = async (userId: string) => (await loadListenerAlbums(userId)).map((a) => a.id);

	it('loads the given albums alone, vetted and with a track, in the public shape', async () => {
		await setListenerAccess('admin', 'lena', { albumIds: [4, 1, 2] });
		await setListenerAccess('admin', 'lou', { albumIds: [4] });
		const albums = await loadListenerAlbums('lena');
		expect(albums.map((a) => a.id)).toEqual([1, 4]);
		expect(albums[0]).toEqual({
			id: 1,
			title: 'Live set',
			artist: 'The Band',
			description: null,
			event: 'Vetted walk',
			date: '2024-07',
			tracks: [
				{ id: 2, title: 'Track 2', url: 'https://bucket.test/tracks/2.mp3', duration: 60 },
				{ id: 1, title: 'Track 1', url: 'https://bucket.test/tracks/1.mp3', duration: 60 }
			]
		});
		expect(await albumsOf('lou')).toEqual([4]);
		expect(await albumsOf('cal')).toEqual([]);
	});

	it('hides a given album still awaiting review, and never saves one', async () => {
		await setListenerAccess('admin', 'lena', { albumIds: [3, 999] });
		expect(await db.select().from(listenerAlbum)).toEqual([]);
		await db.insert(listenerAlbum).values({ userId: 'lena', albumId: 3 });
		expect(await albumsOf('lena')).toEqual([]);
		// And a save leaves that row alone, as for an artefact awaiting review.
		await setListenerAccess('admin', 'lena', { albumIds: [1] });
		const rows = await db.select().from(listenerAlbum).orderBy(listenerAlbum.albumId);
		expect(rows.map((r) => r.albumId)).toEqual([1, 3]);
	});

	it('offers every vetted album with a track, newest first, marking those given', async () => {
		await setListenerAccess('admin', 'lena', { albumIds: [4] });
		expect(await listAlbumChoices('lena')).toEqual([
			{ id: 1, title: 'Live set', artist: 'The Band', date: '2024-07', chosen: false },
			{ id: 4, title: 'Older tape', artist: null, date: '2023', chosen: true }
		]);
	});

	it('go with the album and with the account', async () => {
		await db.insert(user).values({ id: 'gone', name: 'Gone', email: 'g@test', role: 'listener' });
		await db.insert(album).values({ id: 9, title: 'Short-lived' });
		await setListenerAccess('admin', 'gone', { albumIds: [9, 1], walk: true });
		await setListenerAccess('admin', 'lena', { albumIds: [9] });
		await db.delete(album).where(eq(album.id, 9));
		expect(
			(await db.select().from(listenerAlbum).where(eq(listenerAlbum.userId, 'lena'))).length
		).toBe(0);
		await db.delete(user).where(eq(user.id, 'gone'));
		expect(await db.select().from(listenerAlbum)).toEqual([]);
		expect(await db.select().from(listenerWalk)).toEqual([]);
	});
});

describe('the walk', () => {
	it('is given and taken away, stamped by who gave it', async () => {
		expect(await hasListenerWalk('lena')).toBe(false);
		await setListenerAccess('admin', 'lena', { walk: true });
		await setListenerAccess('admin', 'lena', { walk: true });
		expect(await db.select({ by: listenerWalk.createdBy }).from(listenerWalk)).toEqual([
			{ by: 'admin' }
		]);
		expect(await hasListenerWalk('lena')).toBe(true);
		expect(await hasListenerWalk('lou')).toBe(false);
		await setListenerAccess('admin', 'lena', { walk: false });
		expect(await hasListenerWalk('lena')).toBe(false);
	});

	it('is refused to an account that is not a listener', async () => {
		expect(await setListenerAccess('admin', 'cal', { walk: true, albumIds: [1] })).toBe(
			'not-listener'
		);
		expect(await db.select().from(listenerWalk)).toEqual([]);
		expect(await db.select().from(listenerAlbum)).toEqual([]);
	});
});

describe('setListenerAccess', () => {
	it('leaves alone what a choice does not name', async () => {
		await setListenerAccess('admin', 'lena', { artefactIds: [1], albumIds: [1], walk: true });
		await setListenerArtefacts('admin', 'lena', [3]);
		expect(await listenerAccess('lena')).toEqual({ artefacts: 1, albums: 1, walk: true });
		await setListenerAccess('admin', 'lena', { albumIds: [] });
		expect(await listenerAccess('lena')).toEqual({ artefacts: 1, albums: 0, walk: true });
		expect(await given('lena')).toEqual([3]);
	});

	it('changes nothing for an empty choice', async () => {
		await setListenerAccess('admin', 'lena', { artefactIds: [1], walk: true });
		expect(await setListenerAccess('admin', 'lena', {})).toBe('updated');
		expect(await listenerAccess('lena')).toEqual({ artefacts: 1, albums: 0, walk: true });
	});
});

describe('listener_artefact', () => {
	it('goes with the artefact and with the account', async () => {
		await db.insert(user).values({ id: 'gone', name: 'Gone', email: 'g@test', role: 'listener' });
		await db.insert(artefact).values({ id: 9, artefact: 'Short-lived' });
		await setListenerArtefacts('admin', 'gone', [9, 1]);
		await setListenerArtefacts('admin', 'lena', [9]);
		await db.delete(artefact).where(eq(artefact.id, 9));
		expect(await given('lena')).toEqual([]);
		await db.delete(user).where(eq(user.id, 'gone'));
		expect(await db.select().from(listenerArtefact)).toEqual([]);
	});
});
