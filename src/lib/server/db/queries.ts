import {
	and,
	desc,
	eq,
	exists,
	getTableColumns,
	inArray,
	like,
	or,
	sql,
	type SQL
} from 'drizzle-orm';
import { client, db } from './index';
import { purgeArchiveCache } from '../cache';
import { deleteUnreferencedImages } from '../uploads';
import { featureImagesWhere, publicFeatureImage } from '../eventFeatures';
import { stampInsert, stampUpdate } from './audit';
import {
	album,
	artefact,
	artefactProvenance,
	event,
	eventHost,
	image,
	imageSet,
	person,
	series,
	track
} from './schema';
import type { ArtefactWithEvent, EventWithMeta, Series } from './schema';
import type { EventItem } from '#lib/events.ts';
import type { LiveArrival } from '#lib/live.ts';
import type { FeatureImage } from '#lib/featureImage.ts';
import type { PublicImage, PublicImageSet } from '#lib/images/types.ts';
import type { PublicAlbum, PublicTrack } from '#lib/albums/types.ts';
import { isFullDate } from '#lib/partialDate.ts';

/**
 * Fold one or more people into a single kept entry: every artefact/event link on
 * a removed person moves to `keepId`, then the removed row is deleted so one id is
 * used everywhere. Powers both the manual two-way picker and the group review tool.
 *
 * `UPDATE OR IGNORE` skips any link that would duplicate an existing
 * (event/artefact, person) pair — a person already on both sides — leaving those
 * source rows behind; the trailing deletes then clear them. The whole set runs as
 * one atomic write batch (single round-trip, no held interactive stream).
 *
 * Raw SQL bypasses Drizzle's `$onUpdate` / audit stamps, so the re-pointed rows
 * carry their audit columns explicitly: `updated_at` is `timestamp_ms` → epoch ms,
 * `updated_by` is `userId` (the admin performing the merge).
 */
export async function mergePeople(
	keepId: number,
	removeIds: number[],
	userId: string
): Promise<void> {
	const targets = [...new Set(removeIds)].filter(
		(id) => Number.isInteger(id) && id > 0 && id !== keepId
	);
	if (targets.length === 0) return;

	const now = Date.now();
	const statements = targets.flatMap((removeId) => [
		{
			sql: 'UPDATE OR IGNORE event_host SET person_id = ?, updated_at = ?, updated_by = ? WHERE person_id = ?',
			args: [keepId, now, userId, removeId]
		},
		{ sql: 'DELETE FROM event_host WHERE person_id = ?', args: [removeId] },
		{
			sql: 'UPDATE OR IGNORE artefact_provenance SET person_id = ?, updated_at = ?, updated_by = ? WHERE person_id = ?',
			args: [keepId, now, userId, removeId]
		},
		{ sql: 'DELETE FROM artefact_provenance WHERE person_id = ?', args: [removeId] },
		{ sql: 'DELETE FROM person WHERE id = ?', args: [removeId] }
	]);

	await client.batch(statements, 'write');
	// Re-pointed provenance/host names change the public blob — refresh it.
	await purgeArchiveCache();
}

/**
 * Re-expand the normalised provenance links back to a plain name array per
 * artefact. Runs one extra query for a whole result set (no N+1), then groups
 * in memory — keeps the artefact list/search selects simple and join-free.
 */
export async function attachProvenance<T extends { id: number }>(
	rows: T[]
): Promise<(T & { provenance: string[] })[]> {
	if (rows.length === 0) return [];

	const links = await db
		.select({ artefactId: artefactProvenance.artefactId, name: person.name })
		.from(artefactProvenance)
		.innerJoin(person, eq(person.id, artefactProvenance.personId))
		.where(
			inArray(
				artefactProvenance.artefactId,
				rows.map((r) => r.id)
			)
		)
		.orderBy(person.name);

	const byArtefact = new Map<number, string[]>();
	for (const link of links) {
		const list = byArtefact.get(link.artefactId) ?? [];
		list.push(link.name);
		byArtefact.set(link.artefactId, list);
	}

	return rows.map((row) => ({ ...row, provenance: byArtefact.get(row.id) ?? [] }));
}

/**
 * Re-expand the normalised host links back to a plain name array per event. Same
 * shape as `attachProvenance`: one grouped query for the whole set, no N+1.
 */
export async function attachHosts<T extends { id: number }>(
	rows: T[]
): Promise<(T & { hosts: string[] })[]> {
	if (rows.length === 0) return [];

	const links = await db
		.select({ eventId: eventHost.eventId, name: person.name })
		.from(eventHost)
		.innerJoin(person, eq(person.id, eventHost.personId))
		.where(
			inArray(
				eventHost.eventId,
				rows.map((r) => r.id)
			)
		)
		.orderBy(person.name);

	const byEvent = new Map<number, string[]>();
	for (const link of links) {
		const list = byEvent.get(link.eventId) ?? [];
		list.push(link.name);
		byEvent.set(link.eventId, list);
	}

	return rows.map((row) => ({ ...row, hosts: byEvent.get(row.id) ?? [] }));
}

/**
 * One page of events matching an optional text query, plus the total match count
 * so the list can size its scrollbar and page the rest in lazily. Search mirrors
 * the old client-side filter: title, series name, description, location, date,
 * and host names (the last via an EXISTS over the host join). Ordered newest
 * first, matching the eager loader. Each row carries its feature image for the
 * list's thumbnail (see ../eventFeatures), pending sources included, as keeper
 * pages show them.
 */
export async function searchEvents({
	q,
	offset,
	limit
}: {
	q: string;
	offset: number;
	limit: number;
}): Promise<{ rows: EventListRow[]; total: number }> {
	const term = q.trim().toLowerCase();
	const filter = term
		? or(
				like(sql`lower(${event.title})`, `%${term}%`),
				like(sql`lower(${series.name})`, `%${term}%`),
				like(sql`lower(${event.description})`, `%${term}%`),
				like(sql`lower(${event.location})`, `%${term}%`),
				like(sql`lower(${event.date})`, `%${term}%`),
				exists(
					db
						.select({ one: sql`1` })
						.from(eventHost)
						.innerJoin(person, eq(person.id, eventHost.personId))
						.where(
							and(eq(eventHost.eventId, event.id), like(sql`lower(${person.name})`, `%${term}%`))
						)
				)
			)
		: undefined;

	// Both queries need the series join: the filter and the flattened `series` name
	// both read from it. Fire the slice and the total count together — they're
	// independent, so on a remote DB this is one round-trip instead of two.
	const [slice, [{ total }]] = await Promise.all([
		db
			.select({ ...getTableColumns(event), series: series.name })
			.from(event)
			.leftJoin(series, eq(event.seriesId, series.id))
			.where(filter)
			.orderBy(desc(event.date), desc(event.id))
			.limit(limit)
			.offset(offset),
		db
			.select({ total: sql<number>`count(*)` })
			.from(event)
			.leftJoin(series, eq(event.seriesId, series.id))
			.where(filter)
	]);

	// Hosts and feature images need the slice's ids, so they are one follow-up
	// round-trip, together. Only the rendering fields of each image ride along:
	// a thumbnail needs no source label or ids.
	const ids = slice.map((row) => row.id);
	const [withHosts, features] = await Promise.all([
		attachHosts(slice),
		ids.length === 0
			? new Map<number, FeatureImage>()
			: featureImagesWhere(inArray(event.id, ids), { vettedOnly: false })
	]);
	const rows = withHosts.map((row) => {
		const feature = features.get(row.id);
		return { ...row, featureImage: feature ? publicFeatureImage(feature) : null };
	});
	return { rows, total };
}

/** An event as the keeper list reads it: `EventWithMeta` plus its thumbnail's image. */
export type EventListRow = EventWithMeta & { featureImage: FeatureImage | null };

/** The public archive blob: everything the public pages search, client-side. */
export type PublicDataset = {
	artefacts: ArtefactWithEvent[];
	events: EventItem[];
	people: string[];
	/** Vetted image sets, newest first, each with its photographs in display order. */
	images: PublicImageSet[];
	/** Vetted albums, newest first, each with its tracks in play order. */
	albums: PublicAlbum[];
};

/**
 * Load the public archive blob. Artefacts and image sets still carrying
 * `proposedAddition` are submissions nobody has reviewed yet (anonymous
 * contributions included), so they must not reach the public pages. Events are
 * the exception: every event is public whether or not it awaits review. An
 * event's title and description are copied verbatim from ustreetcommunity.org,
 * already public there, and the review flag only asks a keeper to double-check
 * its hosts and series. Hiding a pending event would also keep it out of the
 * event field on every artefact and image form, which reads this blob.
 *
 *  - artefacts: vetted rows only;
 *  - events: every row, pending or vetted, each with its hosts;
 *  - an artefact's event title: whenever it links one;
 *  - people: only names linked to at least one vetted artefact or to any
 *    event (an event's hosts are public with it). A submission creates its
 *    provenance people immediately (find-or-create by name), so without this
 *    an unreviewed name would surface in the people list — and in the
 *    provenance autocomplete — before anyone vetted it;
 *  - image sets: vetted sets only, with their event title as for an
 *    artefact, and each photograph as a whitelist of fields (see
 *    `PublicImage`). An image row also holds the original's URL, its parsed
 *    metadata and its exact capture time, any of which can carry GPS or
 *    device details — so its columns are picked one by one, never spread;
 *  - an event's feature image: only while the photograph's set, or the
 *    artefact the page belongs to, is itself vetted, and only as the URL and
 *    size that render it — the photograph's display copy, never its original;
 *  - albums: vetted albums only, with their event title as for an artefact,
 *    and each track as a whitelist of fields (see `PublicTrack`): who
 *    uploaded it and the file name their device gave it stay with keepers.
 */
export async function loadPublicDataset(): Promise<PublicDataset> {
	const [artefactRows, eventRows, personRows, setRows, imageRows, features, albums] =
		await Promise.all([
			db
				.select({ ...getTableColumns(artefact), event: event.title })
				.from(artefact)
				.leftJoin(event, eq(artefact.eventId, event.id))
				.where(eq(artefact.proposedAddition, false)),
			db.select(getTableColumns(event)).from(event),
			db
				.select({ name: person.name })
				.from(person)
				.where(
					or(
						exists(
							db
								.select({ one: sql`1` })
								.from(artefactProvenance)
								.innerJoin(artefact, eq(artefact.id, artefactProvenance.artefactId))
								.where(
									and(
										eq(artefactProvenance.personId, person.id),
										eq(artefact.proposedAddition, false)
									)
								)
						),
						exists(
							db
								.select({ one: sql`1` })
								.from(eventHost)
								.where(eq(eventHost.personId, person.id))
						)
					)
				),
			db
				.select({
					id: imageSet.id,
					description: imageSet.description,
					event: event.title,
					date: imageSet.date
				})
				.from(imageSet)
				.leftJoin(event, eq(imageSet.eventId, event.id))
				.where(eq(imageSet.proposedAddition, false))
				.orderBy(desc(imageSet.date), desc(imageSet.id)),
			// Every photograph of every vetted set in one query, grouped below (no
			// N+1). The capture time is cut to its day: the hour and the camera's
			// offset say more about the photographer than the archive needs to.
			db
				.select({
					setId: image.setId,
					id: image.id,
					url: image.url,
					width: image.width,
					height: image.height,
					placeholder: image.placeholder,
					capturedDate: sql<string | null>`substr(${image.capturedAt}, 1, 10)`
				})
				.from(image)
				.innerJoin(imageSet, eq(image.setId, imageSet.id))
				.where(eq(imageSet.proposedAddition, false))
				.orderBy(image.setId, image.position, image.id),
			// Every event's feature image, each only while its own source is vetted.
			featureImagesWhere(undefined, { vettedOnly: true }),
			loadPublicAlbums()
		]);

	const [artefacts, eventsWithHosts] = await Promise.all([
		attachProvenance(artefactRows),
		attachHosts(eventRows)
	]);
	const events: EventItem[] = eventsWithHosts.map((e) => ({
		id: e.id,
		title: e.title,
		date: e.date,
		time: e.time,
		location: e.location,
		description: e.description,
		hosts: e.hosts,
		url: e.url,
		// Rendering fields only: which row it came from stays with the keepers.
		featureImage: features.has(e.id) ? publicFeatureImage(features.get(e.id)!) : null
	}));

	const imagesBySet = new Map<number, PublicImage[]>();
	for (const row of imageRows) {
		if (row.setId === null) continue;
		const list = imagesBySet.get(row.setId) ?? [];
		// Built field by field, like the select: nothing else may ride along.
		list.push({
			id: row.id,
			url: row.url,
			width: row.width,
			height: row.height,
			placeholder: row.placeholder,
			capturedDate: row.capturedDate && isFullDate(row.capturedDate) ? row.capturedDate : null
		});
		imagesBySet.set(row.setId, list);
	}
	const images: PublicImageSet[] = setRows
		.map((set) => ({
			id: set.id,
			description: set.description,
			event: set.event,
			date: set.date,
			images: imagesBySet.get(set.id) ?? []
		}))
		// A set with no photographs is a create that failed halfway; nothing to show.
		.filter((set) => set.images.length > 0);

	return { artefacts, events, people: personRows.map((p) => p.name), images, albums };
}

/**
 * The public dataset's albums slice (see `loadPublicDataset`): vetted albums,
 * newest first, each with its tracks in play order, every column picked one
 * by one. An album with no tracks is a create that failed halfway, and is
 * left out.
 *
 * `scope`, a condition on `album`, narrows it further: a listener's page asks
 * for the albums given to them (#lib/server/listeners) and gets them in the
 * same public shape, through the same whitelist.
 */
export async function loadPublicAlbums(scope?: SQL): Promise<PublicAlbum[]> {
	const vetted = and(eq(album.proposedAddition, false), scope);
	const [albumRows, trackRows] = await Promise.all([
		db
			.select({
				id: album.id,
				title: album.title,
				artist: album.artist,
				description: album.description,
				event: event.title,
				date: album.date
			})
			.from(album)
			.leftJoin(event, eq(album.eventId, event.id))
			.where(vetted)
			.orderBy(desc(album.date), desc(album.id)),
		db
			.select({
				albumId: track.albumId,
				id: track.id,
				title: track.title,
				url: track.url,
				duration: track.duration
			})
			.from(track)
			.innerJoin(album, eq(track.albumId, album.id))
			.where(vetted)
			.orderBy(track.albumId, track.position, track.id)
	]);

	const tracksByAlbum = new Map<number, PublicTrack[]>();
	for (const row of trackRows) {
		if (row.albumId === null) continue;
		const list = tracksByAlbum.get(row.albumId) ?? [];
		list.push({ id: row.id, title: row.title, url: row.url, duration: row.duration });
		tracksByAlbum.set(row.albumId, list);
	}
	return albumRows
		.map((row) => ({ ...row, tracks: tracksByAlbum.get(row.id) ?? [] }))
		.filter((row) => row.tracks.length > 0);
}

/**
 * The /keeper/live feed (#lib/live): the `limit` vetted artefacts that most recently
 * went public, newest first. Arrival is `coalesce(approved_at, created_at)`: an
 * approved submission arrived when it was approved, however long it waited, and
 * an artefact a keeper made already vetted arrived when it was made. Vetted rows
 * only, like the public blob, and its columns picked one by one, never spread,
 * so nothing the page doesn't draw (the actor columns, storage location) leaves.
 *
 * No index serves the expression order: it sorts every vetted row, which is
 * nothing at this archive's size, and the CDN answers nearly every poll anyway
 * (see src/routes/api/live).
 */
export async function loadLiveArrivals(limit: number): Promise<LiveArrival[]> {
	const arrivedAt = sql<number>`coalesce(${artefact.approvedAt}, ${artefact.createdAt})`;
	const rows = await db
		.select({
			id: artefact.id,
			artefact: artefact.artefact,
			event: event.title,
			date: artefact.date,
			description: artefact.description,
			programArea: artefact.programArea,
			fileUrls: artefact.fileUrls,
			arrivedAt
		})
		.from(artefact)
		.leftJoin(event, eq(artefact.eventId, event.id))
		.where(eq(artefact.proposedAddition, false))
		.orderBy(desc(arrivedAt), desc(artefact.id))
		.limit(limit);
	return attachProvenance(rows);
}

/**
 * Every person's name, vetted or not, for a keeper's provenance picker. Keepers
 * already see unvetted rows and their provenance in the keeper lists, and read
 * fresh from the database, a name added on the last artefact is offered on the
 * next one, whether or not it awaits review or the CDN copy has caught up. Not
 * for public pages: `loadPublicDataset` is what they may see.
 */
export async function listPersonNames(): Promise<string[]> {
	const rows = await db.select({ name: person.name }).from(person).orderBy(person.name);
	return rows.map((row) => row.name);
}

/**
 * Find-or-create each person by name, returning their ids. Dedupes names first
 * so the same person always maps to one row (canonical, searchable across the
 * provenance and host roles alike).
 */
export async function resolvePersonIds(names: string[], userId: string | null): Promise<number[]> {
	const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
	if (unique.length === 0) return [];

	const existing = await db
		.select({ id: person.id, name: person.name })
		.from(person)
		.where(inArray(person.name, unique));
	const idByName = new Map(existing.map((row) => [row.name, row.id]));

	const missing = unique.filter((name) => !idByName.has(name));
	if (missing.length > 0) {
		const created = await db
			.insert(person)
			.values(missing.map((name) => ({ name, ...stampInsert(userId) })))
			.returning({ id: person.id, name: person.name });
		for (const row of created) idByName.set(row.name, row.id);
	}

	return unique.map((name) => idByName.get(name)!);
}

// ── Review queue ─────────────────────────────────────────────────────────────
// Contributor submissions land with `proposedAddition` true (see ./proposals)
// and wait here until an admin vets them. Approving flips the flag to false;
// rejecting deletes the row. Each list mirrors its keeper-list loader but scopes
// to the pending set, so the review pages read like a smaller version of the
// full archive.

/** How many rows of each kind are still awaiting a keeper's vetting. */
export async function countPendingReview(): Promise<{
	artefacts: number;
	events: number;
	series: number;
	images: number;
	albums: number;
}> {
	const [[a], [e], [s], [i], [m]] = await Promise.all([
		db
			.select({ n: sql<number>`count(*)` })
			.from(artefact)
			.where(eq(artefact.proposedAddition, true)),
		db
			.select({ n: sql<number>`count(*)` })
			.from(event)
			.where(eq(event.proposedAddition, true)),
		db
			.select({ n: sql<number>`count(*)` })
			.from(series)
			.where(eq(series.proposedAddition, true)),
		db
			.select({ n: sql<number>`count(*)` })
			.from(imageSet)
			.where(eq(imageSet.proposedAddition, true)),
		db
			.select({ n: sql<number>`count(*)` })
			.from(album)
			.where(eq(album.proposedAddition, true))
	]);
	return { artefacts: a.n, events: e.n, series: s.n, images: i.n, albums: m.n };
}

/** Proposed artefacts with their event title and provenance names, newest first. */
export async function listProposedArtefacts(): Promise<ArtefactWithEvent[]> {
	const rows = await db
		.select({ ...getTableColumns(artefact), event: event.title })
		.from(artefact)
		.leftJoin(event, eq(artefact.eventId, event.id))
		.where(eq(artefact.proposedAddition, true))
		.orderBy(desc(artefact.date), desc(artefact.id));
	return attachProvenance(rows);
}

/** Proposed events with their series name + host names, newest first. */
export async function listProposedEvents(): Promise<EventWithMeta[]> {
	const rows = await db
		.select({ ...getTableColumns(event), series: series.name })
		.from(event)
		.leftJoin(series, eq(event.seriesId, series.id))
		.where(eq(event.proposedAddition, true))
		.orderBy(desc(event.date), desc(event.id));
	return attachHosts(rows);
}

/** Proposed series, alphabetical. */
export async function listProposedSeries(): Promise<Series[]> {
	return db.select().from(series).where(eq(series.proposedAddition, true)).orderBy(series.name);
}

/** The domain tables that carry a `proposed_addition` flag. */
export type ReviewKind = 'artefact' | 'event' | 'series' | 'imageSet' | 'album';
const reviewTable = { artefact, event, series, imageSet, album } as const;

/** Vet a proposed row: clear the flag so it joins the archive proper. No-op if
 *  the row is already vetted or gone. */
export async function approveProposed(kind: ReviewKind, id: number, userId: string): Promise<void> {
	const table = reviewTable[kind];
	// An artefact also records the moment it went public, which /keeper/live orders its
	// arrivals by. In the same statement as the flag, so a row can never be public
	// without its stamp; the shared `set` below can't name an artefact-only column.
	const set =
		kind === 'artefact'
			? { proposedAddition: false, approvedAt: new Date(), ...stampUpdate(userId) }
			: { proposedAddition: false, ...stampUpdate(userId) };
	await db
		.update(table)
		.set(set)
		.where(and(eq(table.id, id), eq(table.proposedAddition, true)));
	// A vetted row becomes visible in the public blob — refresh it.
	await purgeArchiveCache();
}

/** Discard a proposed row entirely. Clears the FK references a delete would trip
 *  (artefacts and image sets point at events; events point at series) before
 *  removing the row. */
export async function rejectProposed(kind: ReviewKind, id: number, userId: string): Promise<void> {
	// Only ever delete a still-pending row — an approved row is real archive data.
	const guard = await db
		.select({ id: reviewTable[kind].id })
		.from(reviewTable[kind])
		.where(and(eq(reviewTable[kind].id, id), eq(reviewTable[kind].proposedAddition, true)))
		.limit(1);
	if (guard.length === 0) return;

	if (kind === 'imageSet') {
		// Its photographs and their stored objects go with it.
		// Imported here, not at the top: ../imageSets imports this module.
		// `proposedOnly` makes the delete itself conditional, so an approval that
		// lands after the guard above still wins. It refreshes the cache itself.
		const { deleteImageSet } = await import('../imageSets');
		await deleteImageSet(id, { proposedOnly: true });
		return;
	}

	if (kind === 'album') {
		// Its tracks and their stored files go with it, as for an image set, and
		// for the same reasons (see above). It refreshes the cache itself.
		const { deleteAlbum } = await import('../albums');
		await deleteAlbum(id, { proposedOnly: true });
		return;
	}

	if (kind === 'event') {
		// Artefacts, image sets and albums reference this event (nullable, no
		// cascade) — unlink them first, or the delete trips the foreign key.
		await unlinkEvent(id, userId);
		await db.delete(event).where(eq(event.id, id));
	} else if (kind === 'series') {
		// Events reference this series (nullable) — detach them into one-offs first.
		await db
			.update(event)
			.set({ seriesId: null, ...stampUpdate(userId) })
			.where(eq(event.seriesId, id));
		await db.delete(series).where(eq(series.id, id));
	} else {
		// Note what the artefact brings with it before the row goes: its images,
		// and its provenance people (the links cascade on delete; people don't).
		const [row] = await db
			.select({ fileUrls: artefact.fileUrls })
			.from(artefact)
			.where(eq(artefact.id, id));
		const links = await db
			.select({ personId: artefactProvenance.personId })
			.from(artefactProvenance)
			.where(eq(artefactProvenance.artefactId, id));

		await db.delete(artefact).where(eq(artefact.id, id));

		// A rejected submission shouldn't leave behind the names it introduced or
		// the images it uploaded — but only what nothing else still uses.
		await deleteOrphanPeople(links.map((l) => l.personId));
		await deleteUnreferencedImages(row?.fileUrls ?? []);
	}
	// A discarded row leaves the public blob — refresh it.
	await purgeArchiveCache();
}

/**
 * Clear every reference to event `id` that doesn't cascade: the artefacts,
 * image sets and albums linked to it keep their place in the archive,
 * unlinked. Run before deleting the event, or the delete trips the foreign key.
 */
export async function unlinkEvent(id: number, userId: string): Promise<void> {
	await db
		.update(artefact)
		.set({ eventId: null, ...stampUpdate(userId) })
		.where(eq(artefact.eventId, id));
	await db
		.update(imageSet)
		.set({ eventId: null, ...stampUpdate(userId) })
		.where(eq(imageSet.eventId, id));
	await db
		.update(album)
		.set({ eventId: null, ...stampUpdate(userId) })
		.where(eq(album.eventId, id));
}

/** Delete those of `ids` that no artefact or event links to any more. */
export async function deleteOrphanPeople(ids: number[]): Promise<void> {
	if (ids.length === 0) return;
	await db
		.delete(person)
		.where(
			and(
				inArray(person.id, ids),
				sql`not exists (select 1 from ${artefactProvenance} where ${artefactProvenance.personId} = ${person.id})`,
				sql`not exists (select 1 from ${eventHost} where ${eventHost.personId} = ${person.id})`
			)
		);
}

/**
 * Resolve a form's event to an existing event's id. Events are dated
 * happenings sourced from the events export — a bare title here can't create
 * one, so an unknown title yields null (the row stays unlinked). Any event
 * matches, pending or vetted: every event is public (see `loadPublicDataset`),
 * so every submitter can see and pick it.
 *
 * A recurring title is one event row per date, so the picker also posts the id
 * of the occurrence chosen (`pickedId`). That id wins, but only while it still
 * names an event with exactly this title: a stale id (the text was changed
 * after the pick, a draft outlived a reseed) or a forged one can't link a row
 * the title doesn't describe. Without a usable id (a form or draft from before
 * the picker sent one) the title alone resolves, to its earliest occurrence:
 * the lowest id among same-day repeats, so it's stable.
 */
export async function resolveEventId(
	name: string,
	pickedId: number | null = null
): Promise<number | null> {
	const trimmed = name.trim();
	if (!trimmed) return null;

	if (pickedId !== null) {
		const [picked] = await db
			.select({ id: event.id })
			.from(event)
			.where(and(eq(event.id, pickedId), eq(event.title, trimmed)))
			.limit(1);
		if (picked) return picked.id;
	}

	const [existing] = await db
		.select({ id: event.id })
		.from(event)
		.where(eq(event.title, trimmed))
		.orderBy(event.date, event.id)
		.limit(1);
	return existing?.id ?? null;
}

/**
 * Find-or-create a series by name, returning its id. A blank name yields null
 * (a one-off event has no series). `name` is unique, so a repeated banner always
 * resolves to the same row.
 */
export async function resolveSeriesId(name: string, userId: string): Promise<number | null> {
	const trimmed = name.trim();
	if (!trimmed) return null;

	const [existing] = await db
		.select({ id: series.id })
		.from(series)
		.where(eq(series.name, trimmed))
		.limit(1);
	if (existing) return existing.id;

	const [created] = await db
		.insert(series)
		.values({ name: trimmed, ...stampInsert(userId) })
		.returning({ id: series.id });
	return created.id;
}
