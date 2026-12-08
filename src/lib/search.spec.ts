import { describe, it, expect } from 'vitest';
import type { EventItem } from '#lib/events.ts';
import type { PublicImage, PublicImageSet } from '#lib/images/types.ts';
import type { PublicAlbum } from '#lib/albums/types.ts';
import type { FloatingDocument } from '#lib/floatingDocuments.ts';
import { filterAlbums, filterAndSortEvents, filterDocuments, filterImageSets } from './search';

function photo(id: number): PublicImage {
	return {
		id,
		url: `https://example.test/images/${id}/display.webp`,
		width: 4,
		height: 3,
		placeholder: null,
		capturedDate: null
	};
}

function set(id: number, fields: Partial<Omit<PublicImageSet, 'id'>> = {}): PublicImageSet {
	return { id, description: null, event: null, date: null, images: [photo(id * 10)], ...fields };
}

/** Ids of the sets a query finds, so failures read as a list rather than a diff of objects. */
function found(rows: PublicImageSet[], q: string): number[] {
	return filterImageSets(rows, q).map((row) => row.id);
}

describe('filterImageSets', () => {
	const july = set(1, { date: '2024-07-12', description: 'Lanterns along the river' });
	const garden = set(2, {
		event: 'Garden Opening',
		date: '2023-05',
		description: 'First light\nThe beds before planting'
	});
	const undated = set(3, { images: [photo(31), photo(32), photo(33)] });
	const rows = [july, garden, undated];

	it('finds nothing for a blank query, like the other searches', () => {
		expect(found(rows, '')).toEqual([]);
		expect(found(rows, '   ')).toEqual([]);
	});

	it('finds a set by its date as stored and as read', () => {
		expect(found(rows, '2024-07')).toEqual([1]);
		expect(found(rows, '2024-07-12')).toEqual([1]);
		expect(found(rows, 'July 2024')).toEqual([1]);
		expect(found(rows, 'july 12, 2024')).toEqual([1]);
		// Day-first, the way it would be said aloud in much of the world.
		expect(found(rows, '12 July 2024')).toEqual([1]);
		// An abbreviated month is a prefix of the long name.
		expect(found(rows, 'Jul 2024')).toEqual([1]);
	});

	it('reads a partial date at the precision it carries', () => {
		expect(found(rows, 'May 2023')).toEqual([2]);
		expect(found(rows, '2023-05')).toEqual([2]);
		// Never widened to a made-up first of the month.
		expect(found(rows, '2023-05-01')).toEqual([]);
	});

	it('requires every word to appear somewhere on the set (AND across fields)', () => {
		expect(found(rows, 'garden 2023')).toEqual([2]);
		expect(found(rows, 'garden 2024')).toEqual([]);
		expect(found(rows, 'lanterns july')).toEqual([1]);
	});

	it('matches the event title and the whole description, ignoring case', () => {
		expect(found(rows, 'GARDEN opening')).toEqual([2]);
		// Past the first line, which only the label carries.
		expect(found(rows, 'planting')).toEqual([2]);
		expect(found(rows, 'river')).toEqual([1]);
	});

	it('finds a set with nothing else to go by under its count, the label it is shown under', () => {
		expect(found(rows, '3 photographs')).toEqual([3]);
		expect(found(rows, 'photographs')).toEqual([3]);
	});

	it("does not let a set's photograph count answer a date query", () => {
		// The garden set holds one photograph and is dated only to the month: a
		// count searched on every set would let its "1" pass for the day.
		expect(found(rows, 'May 1')).toEqual([]);
	});

	it('copes with an undated set that has neither event nor description', () => {
		expect(found([undated], '2024')).toEqual([]);
		expect(found([undated], 'undated')).toEqual([]);
	});

	it('keeps the input order and returns the rows themselves', () => {
		const result = filterImageSets([undated, july, garden], 'a');
		expect(result.map((row) => row.id)).toEqual([3, 1, 2]);
		expect(result[1]).toBe(july);
	});
});

describe('filterAndSortEvents', () => {
	const TEMPERANCE = 'Temperance Alley Beautification';
	const ev = (id: number, title: string, date: string | null): EventItem => ({
		id,
		title,
		date,
		time: null,
		location: null,
		description: null,
		hosts: [],
		url: null
	});
	const events = [
		ev(1, TEMPERANCE, '2021-04-17'),
		ev(2, TEMPERANCE, '2021-04-24'),
		ev(3, TEMPERANCE, '2021-05-01'),
		ev(4, TEMPERANCE, '2021-05-08'),
		// An exact repeat of the 2021-05-01 row: the same choice to anyone picking.
		ev(5, TEMPERANCE, '2021-05-01'),
		ev(6, 'Morning Meditation', '2021-06-16')
	];

	it('lists every dated occurrence of a recurring title, each with its own id', () => {
		expect(filterAndSortEvents(events, 'temperance')).toEqual([
			{ id: 1, name: TEMPERANCE, date: '2021-04-17' },
			{ id: 2, name: TEMPERANCE, date: '2021-04-24' },
			{ id: 3, name: TEMPERANCE, date: '2021-05-01' },
			{ id: 4, name: TEMPERANCE, date: '2021-05-08' }
		]);
	});

	it('collapses only exact repeats of a title and date', () => {
		const may1 = filterAndSortEvents(events, '').filter((o) => o.date === '2021-05-01');
		expect(may1).toEqual([{ id: 3, name: TEMPERANCE, date: '2021-05-01' }]);
		// Undated rows of one title are repeats of each other too.
		expect(
			filterAndSortEvents([ev(7, 'Open house', null), ev(8, 'Open house', null)], 'open')
		).toEqual([{ id: 7, name: 'Open house', date: null }]);
	});

	it('orders the occurrences by nearness to the form date', () => {
		const ids = filterAndSortEvents(events, TEMPERANCE, '2021-05-02').map((o) => o.id);
		expect(ids).toEqual([3, 4, 2, 1]);
		// A vague date ranks from the first day it covers.
		expect(filterAndSortEvents(events, TEMPERANCE, '2021-05')[0]).toMatchObject({ id: 3 });
	});

	it('keeps the nearest of an exact repeat when sorting', () => {
		const repeat = [ev(9, 'Gala', '2020-01-01'), ev(10, 'Gala', '2020-01-01')];
		expect(filterAndSortEvents(repeat, 'gala', '2020-01-01')).toEqual([
			{ id: 9, name: 'Gala', date: '2020-01-01' }
		]);
	});
});

describe('filterAlbums', () => {
	const album = (id: number, fields: Partial<Omit<PublicAlbum, 'id'>> = {}): PublicAlbum => ({
		id,
		title: `Album ${id}`,
		artist: null,
		description: null,
		event: null,
		date: null,
		tracks: [],
		...fields
	});
	const choir = album(1, {
		title: 'Songs from the Garden',
		artist: 'The Garden Choir',
		date: '2024-06',
		tracks: [
			{ id: 11, title: 'Ocean Drum', url: 'https://example.test/a.mp3', duration: 90 },
			{ id: 12, title: 'Gate Gong', url: 'https://example.test/b.mp3', duration: 60 }
		]
	});
	const live = album(2, { title: 'Live at the Alley', event: 'Solstice Concert' });
	const rows = [choir, live];
	const found = (q: string) => filterAlbums(rows, q).map((row) => row.id);

	it('finds nothing for a blank query', () => {
		expect(found('  ')).toEqual([]);
	});

	it('finds an album by its title, artist, event, or a song on it', () => {
		expect(found('garden')).toEqual([1]);
		expect(found('choir')).toEqual([1]);
		expect(found('solstice')).toEqual([2]);
		expect(found('ocean drum')).toEqual([1]);
	});

	it('wants every word to match somewhere, as artefact search does', () => {
		expect(found('choir gong')).toEqual([1]);
		expect(found('choir solstice')).toEqual([]);
	});

	it('finds an album by its date as stored and as read', () => {
		expect(found('2024-06')).toEqual([1]);
		expect(found('june 2024')).toEqual([1]);
	});
});

describe('filterDocuments', () => {
	const reading: FloatingDocument = {
		id: 1,
		title: 'Reading list',
		entries: [
			{ kind: 'link', href: 'https://example.test/garden-notes', label: 'Notes from the garden' },
			{ kind: 'image', src: '/a.webp', alt: 'A map of the alley' }
		]
	};
	const photos: FloatingDocument = {
		id: 2,
		title: 'Photographs',
		entries: [{ kind: 'image', src: '/b.webp', alt: 'Lanterns at dusk' }]
	};
	const rows = [reading, photos];
	const found = (q: string) => filterDocuments(rows, q).map((row) => row.id);

	it('finds nothing for a blank query', () => {
		expect(found('  ')).toEqual([]);
	});

	it("finds a document by its title, a link's words or address, or an image's alt text", () => {
		expect(found('reading')).toEqual([1]);
		expect(found('notes')).toEqual([1]);
		expect(found('garden-notes')).toEqual([1]);
		expect(found('lanterns')).toEqual([2]);
	});

	it('wants every word to match somewhere, as artefact search does', () => {
		expect(found('map garden')).toEqual([1]);
		expect(found('map lanterns')).toEqual([]);
	});
});
