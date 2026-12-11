/**
 * Client loaders for the public archive. The public pages fetch `/api/dataset`
 * (the whole, small, edge-cached dataset) and take their slice; the browser caches
 * the response, so visiting several downloads it at most once. /keeper/live instead
 * polls `/api/live`, a short feed of the latest arrivals.
 */
import { goto } from '$app/navigation';
import { LOCKED_PATH } from '#lib/access/paths.ts';
import { sendBeat } from '#lib/access/presence.ts';
import type { ArtefactWithEvent } from '#lib/server/db/schema.ts';
import type { EventItem } from '#lib/events.ts';
import type { LiveArrival } from '#lib/live.ts';
import type { PublicImageSet } from '#lib/images/types.ts';
import { normalizeContentQuery } from '#lib/images/cards.ts';
import type { PublicAlbum } from '#lib/albums/types.ts';

export type Dataset = {
	artefacts: ArtefactWithEvent[];
	events: EventItem[];
	people: string[];
	images: PublicImageSet[];
	albums: PublicAlbum[];
};

const EMPTY: Dataset = { artefacts: [], events: [], people: [], images: [], albums: [] };

/**
 * GET a gated archive path. A 401 means the gate turned us away: the pass lapsed
 * while the tab was away, or a keeper's ran out between visits. One beat settles
 * which — it hands a signed-in keeper a new pass (see #lib/server/access) and
 * does nothing for anyone else — so try once more, and if the archive really has
 * drifted shut, show the locked page and answer null.
 */
async function gatedFetch(path: string, init?: RequestInit): Promise<Response | null> {
	let res = await fetch(path, init);
	if (res.status === 401) {
		await sendBeat().catch(() => {});
		res = await fetch(path, init);
		if (res.status === 401) {
			await goto(LOCKED_PATH);
			return null;
		}
	}
	if (!res.ok) throw new Error(`${path} fetch failed: ${res.status}`);
	return res;
}

/**
 * Partial, because a blob cached before a slice existed (at the edge, or in the
 * browser) arrives without that key: each loader defaults its own slice to empty.
 * A locked archive shows the locked page rather than an empty cloud.
 */
async function fetchDataset(): Promise<Partial<Dataset>> {
	const res = await gatedFetch('/api/dataset');
	return res ? res.json() : EMPTY;
}

/**
 * The /keeper/live feed (#lib/live), newest first; null when the archive has drifted
 * shut and the page is on its way to the locked page.
 */
export async function loadLiveFeed(): Promise<LiveArrival[] | null> {
	const res = await gatedFetch('/api/live');
	return res ? res.json() : null;
}

/** Every slice at once, in one request, for a page that shows the whole archive. */
export async function loadDataset(): Promise<Dataset> {
	return { ...EMPTY, ...(await fetchDataset()) };
}

export async function loadArtefacts(): Promise<ArtefactWithEvent[]> {
	return (await fetchDataset()).artefacts ?? [];
}

export async function loadEvents(): Promise<EventItem[]> {
	return (await fetchDataset()).events ?? [];
}

export async function loadPeople(): Promise<string[]> {
	return (await fetchDataset()).people ?? [];
}

export async function loadImageSets(): Promise<PublicImageSet[]> {
	return (await fetchDataset()).images ?? [];
}

/** A photograph that shows what a query names, and how near it is (see /api/images/search). */
export type ContentMatch = { id: number; score: number };

/**
 * The photographs that show what `q` names, best first. Throws when the search
 * fails, so the caller can fall back to words alone; empty when the archive
 * has drifted shut and the page is on its way to the locked page.
 */
export async function loadContentMatches(q: string, signal?: AbortSignal): Promise<ContentMatch[]> {
	const query = normalizeContentQuery(q);
	if (!query) return [];
	const res = await gatedFetch(`/api/images/search?q=${encodeURIComponent(query)}`, { signal });
	return res ? res.json() : [];
}

export async function loadAlbums(): Promise<PublicAlbum[]> {
	return (await fetchDataset()).albums ?? [];
}
