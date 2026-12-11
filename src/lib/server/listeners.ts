import { and, asc, desc, eq, getTableColumns, inArray, notInArray, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { db } from './db';
import { attachProvenance, loadPublicAlbums } from './db/queries';
import { stampInsert } from './db/audit';
import {
	album,
	artefact,
	event,
	listenerAlbum,
	listenerArtefact,
	listenerWalk,
	track,
	user
} from './db/schema';
import type { ArtefactWithEvent } from './db/schema';
import type { PublicAlbum } from '#lib/albums/types.ts';
import type { ListenerAccess } from '#lib/listening.ts';

/**
 * What a listener's account may view (see #lib/roles), as an admin chose it:
 * artefacts (`listener_artefact`), albums (`listener_album`) and the garden
 * meditation walk (`listener_walk`), one row each. Read by the listener's pages
 * (src/routes/listening) and read and written by the admin page that chooses
 * them (src/routes/keeper/settings/accounts/[id]).
 */

/**
 * The artefacts listener `userId` may view, as the public cloud draws them:
 * vetted ones only, like everything public (a chosen artefact still waiting in
 * the review queue stays hidden until vetted), with the event's title only
 * while that event is vetted too. Newest first, the undated last.
 */
export async function loadListenerArtefacts(userId: string): Promise<ArtefactWithEvent[]> {
	const vettedEvent = and(eq(artefact.eventId, event.id), eq(event.proposedAddition, false));
	const rows = await db
		.select({ ...getTableColumns(artefact), event: event.title })
		.from(listenerArtefact)
		.innerJoin(artefact, eq(artefact.id, listenerArtefact.artefactId))
		.leftJoin(event, vettedEvent)
		.where(and(eq(listenerArtefact.userId, userId), eq(artefact.proposedAddition, false)))
		// SQLite sorts NULL lowest, so a descending date lists the undated last.
		.orderBy(desc(artefact.date), desc(artefact.id));
	return attachProvenance(rows);
}

/** The albums listener `userId` may hear, vetted ones only, in the public dataset's shape. */
export function loadListenerAlbums(userId: string): Promise<PublicAlbum[]> {
	const given = db
		.select({ id: listenerAlbum.albumId })
		.from(listenerAlbum)
		.where(eq(listenerAlbum.userId, userId));
	return loadPublicAlbums(inArray(album.id, given));
}

/** Whether listener `userId` was given the meditation walk. */
export async function hasListenerWalk(userId: string): Promise<boolean> {
	const row = await db
		.select({ userId: listenerWalk.userId })
		.from(listenerWalk)
		.where(eq(listenerWalk.userId, userId))
		.get();
	return !!row;
}

/**
 * What listener `userId` was given, as the gazer hub lists it (src/routes/gazer):
 * each artefact and album by name and date, and whether they have the
 * meditation walk. Read from the same queries as the listener's own pages, so
 * it lists exactly what those pages open (vetted artefacts, vetted albums with
 * a track).
 */
export async function loadListenerGiven(userId: string) {
	const [artefacts, albums, walk] = await Promise.all([
		loadListenerArtefacts(userId),
		loadListenerAlbums(userId),
		hasListenerWalk(userId)
	]);
	return {
		artefacts: artefacts.map((a) => ({ id: a.id, title: a.artefact, date: a.date })),
		albums: albums.map((a) => ({ id: a.id, title: a.title, artist: a.artist, date: a.date })),
		walk
	};
}

const NOTHING: ListenerAccess = { artefacts: 0, albums: 0, walk: false };

/**
 * What each account has been given, by account id, counted as the listener's
 * pages show it: vetted artefacts, and vetted albums that have a track (the
 * public dataset leaves out an album without one, see `loadPublicAlbums`).
 * An account given nothing is absent.
 */
export async function countListenerAccess(): Promise<Map<string, ListenerAccess>> {
	const [artefactRows, albumRows, walkRows] = await Promise.all([
		db
			.select({ userId: listenerArtefact.userId, n: sql<number>`count(*)` })
			.from(listenerArtefact)
			.innerJoin(artefact, eq(artefact.id, listenerArtefact.artefactId))
			.where(eq(artefact.proposedAddition, false))
			.groupBy(listenerArtefact.userId),
		db
			.select({
				userId: listenerAlbum.userId,
				n: sql<number>`count(distinct ${listenerAlbum.albumId})`
			})
			.from(listenerAlbum)
			.innerJoin(album, eq(album.id, listenerAlbum.albumId))
			.innerJoin(track, eq(track.albumId, album.id))
			.where(eq(album.proposedAddition, false))
			.groupBy(listenerAlbum.userId),
		db.select({ userId: listenerWalk.userId }).from(listenerWalk)
	]);
	const access = new Map<string, ListenerAccess>();
	const of = (userId: string) => {
		let entry = access.get(userId);
		if (!entry) access.set(userId, (entry = { ...NOTHING }));
		return entry;
	};
	for (const r of artefactRows) of(r.userId).artefacts = r.n;
	for (const r of albumRows) of(r.userId).albums = r.n;
	for (const r of walkRows) of(r.userId).walk = true;
	return access;
}

/** What listener `userId` has been given (see `countListenerAccess`). */
export async function listenerAccess(userId: string): Promise<ListenerAccess> {
	return (await countListenerAccess()).get(userId) ?? { ...NOTHING };
}

export type ListenerAccount = { id: string; name: string; email: string; role: string | null };

/** The account an admin is choosing for, or null if there is none. */
export function getAccount(id: string): Promise<ListenerAccount | undefined> {
	return db
		.select({ id: user.id, name: user.name, email: user.email, role: user.role })
		.from(user)
		.where(eq(user.id, id))
		.get();
}

export type ArtefactChoice = {
	id: number;
	artefact: string;
	date: string | null;
	event: string | null;
	chosen: boolean;
};

/**
 * Every vetted artefact an admin can give `userId`, marked with whether it is
 * already given, in the archive's own order (by id, the number written on the
 * object). Proposed additions are left out: they could be given, but would
 * stay hidden from the listener until vetted, which the page could only explain.
 */
export async function listArtefactChoices(userId: string): Promise<ArtefactChoice[]> {
	const vettedEvent = and(eq(artefact.eventId, event.id), eq(event.proposedAddition, false));
	return db
		.select({
			id: artefact.id,
			artefact: artefact.artefact,
			date: artefact.date,
			event: event.title,
			chosen: sql<boolean>`${listenerArtefact.artefactId} is not null`.mapWith(Boolean)
		})
		.from(artefact)
		.leftJoin(event, vettedEvent)
		.leftJoin(
			listenerArtefact,
			and(eq(listenerArtefact.artefactId, artefact.id), eq(listenerArtefact.userId, userId))
		)
		.where(eq(artefact.proposedAddition, false))
		.orderBy(asc(artefact.id));
}

export type AlbumChoice = {
	id: number;
	title: string;
	artist: string | null;
	date: string | null;
	chosen: boolean;
};

/**
 * Every vetted album an admin can give `userId`, marked with whether it is
 * already given, newest first as the public albums are listed. Like the
 * public dataset, an album without a track (a create that failed halfway) is
 * left out, since the listener's page would never show it.
 */
export async function listAlbumChoices(userId: string): Promise<AlbumChoice[]> {
	const hasTrack = db.select({ albumId: track.albumId }).from(track);
	return db
		.select({
			id: album.id,
			title: album.title,
			artist: album.artist,
			date: album.date,
			chosen: sql<boolean>`${listenerAlbum.albumId} is not null`.mapWith(Boolean)
		})
		.from(album)
		.leftJoin(
			listenerAlbum,
			and(eq(listenerAlbum.albumId, album.id), eq(listenerAlbum.userId, userId))
		)
		.where(and(eq(album.proposedAddition, false), inArray(album.id, hasTrack)))
		.orderBy(desc(album.date), desc(album.id));
}

/**
 * What to give a listener. A field left out is left as it is, so a caller
 * that only knows about artefacts can't take away an album by not naming it.
 */
export type ListenerChoice = { artefactIds?: number[]; albumIds?: number[]; walk?: boolean };

/**
 * Give listener `userId` exactly what `choice` names, as admin `actorId`. For
 * artefacts and albums alike: rows for the rest of the vetted ones go, new
 * ones are added, and ones already there keep the stamp of whoever first gave
 * them. Ids that name nothing vetted (a stale form, a row deleted meanwhile)
 * are ignored, and a row for one still awaiting review, which the page never
 * offers, is left alone. One atomic batch, so a listener never sees half a
 * change.
 *
 * Refuses an account that is not a listener (`not-listener`): only a listener
 * is held to what it was given, so choosing for anyone else would mean nothing.
 */
export async function setListenerAccess(
	actorId: string,
	userId: string,
	choice: ListenerChoice
): Promise<'updated' | 'missing' | 'not-listener'> {
	const account = await getAccount(userId);
	if (!account) return 'missing';
	if (account.role !== 'listener') return 'not-listener';

	const statements: BatchItem<'sqlite'>[] = [];

	if (choice.artefactIds) {
		const vettedIds = db
			.select({ id: artefact.id })
			.from(artefact)
			.where(eq(artefact.proposedAddition, false));
		const vetted = await vettedArtefacts(choice.artefactIds);
		statements.push(
			db
				.delete(listenerArtefact)
				.where(
					and(
						eq(listenerArtefact.userId, userId),
						inArray(listenerArtefact.artefactId, vettedIds),
						vetted.length ? notInArray(listenerArtefact.artefactId, vetted) : undefined
					)
				)
		);
		if (vetted.length) {
			statements.push(
				db
					.insert(listenerArtefact)
					.values(vetted.map((artefactId) => ({ userId, artefactId, ...stampInsert(actorId) })))
					.onConflictDoNothing()
			);
		}
	}

	if (choice.albumIds) {
		const vettedIds = db
			.select({ id: album.id })
			.from(album)
			.where(eq(album.proposedAddition, false));
		const vetted = await vettedAlbums(choice.albumIds);
		statements.push(
			db
				.delete(listenerAlbum)
				.where(
					and(
						eq(listenerAlbum.userId, userId),
						inArray(listenerAlbum.albumId, vettedIds),
						vetted.length ? notInArray(listenerAlbum.albumId, vetted) : undefined
					)
				)
		);
		if (vetted.length) {
			statements.push(
				db
					.insert(listenerAlbum)
					.values(vetted.map((albumId) => ({ userId, albumId, ...stampInsert(actorId) })))
					.onConflictDoNothing()
			);
		}
	}

	if (choice.walk === true) {
		statements.push(
			db
				.insert(listenerWalk)
				.values({ userId, ...stampInsert(actorId) })
				.onConflictDoNothing()
		);
	} else if (choice.walk === false) {
		statements.push(db.delete(listenerWalk).where(eq(listenerWalk.userId, userId)));
	}

	const [first, ...rest] = statements;
	if (first) await db.batch([first, ...rest]);
	return 'updated';
}

/** Which of `ids` name a vetted artefact. */
async function vettedArtefacts(ids: number[]): Promise<number[]> {
	const unique = [...new Set(ids)];
	if (!unique.length) return [];
	const rows = await db
		.select({ id: artefact.id })
		.from(artefact)
		.where(and(inArray(artefact.id, unique), eq(artefact.proposedAddition, false)));
	return rows.map((r) => r.id);
}

/** Which of `ids` name a vetted album. */
async function vettedAlbums(ids: number[]): Promise<number[]> {
	const unique = [...new Set(ids)];
	if (!unique.length) return [];
	const rows = await db
		.select({ id: album.id })
		.from(album)
		.where(and(inArray(album.id, unique), eq(album.proposedAddition, false)));
	return rows.map((r) => r.id);
}

/** Give listener `userId` exactly the vetted artefacts `artefactIds` (see `setListenerAccess`). */
export function setListenerArtefacts(
	actorId: string,
	userId: string,
	artefactIds: number[]
): ReturnType<typeof setListenerAccess> {
	return setListenerAccess(actorId, userId, { artefactIds });
}
