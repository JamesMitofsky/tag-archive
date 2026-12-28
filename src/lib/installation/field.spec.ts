import { describe, expect, it } from 'vitest';
import {
	A4_ASPECT,
	bloomScale,
	reshaped,
	calmness,
	carryCamera,
	floorZoom,
	focusAmount,
	focusScale,
	groupBySeason,
	isPicture,
	itemScale,
	layoutField,
	nearestItem,
	offsetFrom,
	openHeight,
	orderByCluster,
	parting,
	roomNeeded,
	thinningRoom,
	thinningStarts,
	widestZoom,
	wrapDelta,
	type FieldItem
} from './field';
import { buildFieldItems } from './items';

const item = (
	id: string,
	cluster: string,
	date: string | null,
	kind: FieldItem['kind'] = 'photo'
): FieldItem => ({
	id,
	kind,
	src: kind === 'event' ? null : `https://bucket.test/${id}.webp`,
	prints: null,
	aspect: 1.5,
	placeholder: null,
	title: id,
	date,
	details: null,
	cluster
});

// Clusters of four, spread over six years and every month, plus some known
// only to the year: like the archive, whose years hold dozens of things each.
const many = (n: number) =>
	Array.from({ length: n }, (_, i) => {
		const c = Math.floor(i / 4);
		const year = 2020 + (c % 6);
		const month = String(1 + ((c * 5) % 12)).padStart(2, '0');
		return item(`i${i}`, `c${c}`, c % 9 === 0 ? `${year}` : `${year}-${month}`);
	});

describe('wrapDelta', () => {
	it('takes the short way round the loop', () => {
		expect(wrapDelta(10, 100)).toBe(10);
		expect(wrapDelta(90, 100)).toBe(-10);
		expect(wrapDelta(-90, 100)).toBe(10);
		expect(wrapDelta(1010, 100)).toBeCloseTo(10);
	});

	it('stays within half the loop either way', () => {
		for (let d = -500; d <= 500; d += 7) {
			expect(Math.abs(wrapDelta(d, 120))).toBeLessThanOrEqual(60);
		}
	});
});

describe('orderByCluster', () => {
	it('dates a cluster by its finest date, not an earlier year-only one', () => {
		const ordered = orderByCluster([
			item('mid', 'b', '2019-03'),
			item('coarse', 'a', '2019'),
			item('fine', 'a', '2019-07-04')
		]).map((i) => i.id);
		expect(ordered).toEqual(['mid', 'coarse', 'fine']);
	});

	it('keeps clusters together, in date order, undated last', () => {
		const ordered = orderByCluster([
			item('late', 'b', '2020'),
			item('undated', 'c', null),
			item('early', 'a', '2012-05'),
			item('late-2', 'b', null),
			item('early-2', 'a', '2012')
		]).map((i) => i.id);
		expect(ordered).toEqual(['early', 'early-2', 'late', 'late-2', 'undated']);
	});
});

describe('groupBySeason', () => {
	it('gathers clusters into seasons across the years, never splitting a cluster', () => {
		const groups = groupBySeason([
			item('undated', 'u', null),
			item('july', 'a', '2024-07-04'),
			item('july-photo', 'a', '2024-09-02'),
			item('december', 'b', '2023-12-10'),
			item('february', 'c', '2024-02'),
			item('year', 'd', '2024'),
			item('old-summer', 'e', '2016-08-20'),
			item('old-winter', 'f', '2017-01')
		]);
		expect(groups.map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
			['Winter', ['old-winter', 'december', 'february']],
			['Summer', ['old-summer', 'july', 'july-photo']],
			['Season unknown', ['year', 'undated']]
		]);
	});

	it('gathers each season into its years, in date order, a winter across New Year', () => {
		const groups = groupBySeason([
			item('undated', 'u', null),
			item('july', 'a', '2024-07-04'),
			item('december', 'b', '2023-12-10'),
			item('february', 'c', '2024-02'),
			item('late-december', 'g', '2024-12-01'),
			item('year', 'd', '2024'),
			item('old-year', 'h', '2019'),
			item('old-summer', 'e', '2016-08-20'),
			item('old-winter', 'f', '2017-01')
		]);
		expect(
			groups.map((g) => [g.label, g.years.map((y) => [y.label, y.items.map((i) => i.id)])])
		).toEqual([
			[
				'Winter',
				[
					['2016–17', ['old-winter']],
					['2023–24', ['december', 'february']],
					['2024–25', ['late-december']]
				]
			],
			[
				'Summer',
				[
					['2016', ['old-summer']],
					['2024', ['july']]
				]
			],
			[
				'Season unknown',
				[
					['2019', ['old-year']],
					['2024', ['year']],
					['Undated', ['undated']]
				]
			]
		]);
	});
});

describe('layoutField', () => {
	const viewW = 1920;
	const viewH = 1080;
	const world = layoutField(many(400), { viewW, viewH });

	it('places every item exactly once', () => {
		expect(world.placed).toHaveLength(400);
		expect(new Set(world.placed.map((p) => p.item.id)).size).toBe(400);
	});

	it('keeps every item inside the world', () => {
		for (const p of world.placed) {
			expect(p.x).toBeGreaterThanOrEqual(0);
			expect(p.x).toBeLessThanOrEqual(world.width);
			expect(p.y).toBeGreaterThanOrEqual(0);
			expect(p.y).toBeLessThanOrEqual(world.height);
		}
	});

	it('is wider and taller than a screen, so nothing shows twice across the seam', () => {
		const small = layoutField(many(3), { viewW, viewH });
		expect(small.width).toBeGreaterThan(viewW);
		expect(small.height).toBeGreaterThan(viewH);
	});

	it('shows about the asked number of items per screen over an island, fewer on average', () => {
		const perScreen = (400 * viewW * viewH) / (world.width * world.height);
		// The channels between seasons, the straits between years and the band at
		// each season's head are open water, so well under the default 37. (The
		// archive itself, with its years fuller than these, shows about 12.)
		expect(perScreen).toBeGreaterThan(6);
		expect(perScreen).toBeLessThan(37);
		// Around a bubble, a screen's worth of island holds about the asked number,
		// a little under it for the empty cells.
		const summer = layoutField(
			Array.from({ length: 300 }, (_, i) => item(`s${i}`, `c${i}`, '2024-07-01')),
			{ viewW, viewH }
		);
		const group = summer.groups.find((g) => g.level === 'year')!;
		const near = summer.placed.filter((p) => {
			const o = offsetFrom(group, p, summer);
			return Math.abs(o.x) < viewW / 2 && Math.abs(o.y) < viewH / 2;
		});
		expect(near.length).toBeGreaterThan(28);
		expect(near.length).toBeLessThan(37);
	});

	it('gives each season one bubble, winter to fall, then the unknown', () => {
		expect(world.groups.filter((g) => g.level === 'season').map((g) => g.label)).toEqual([
			'Winter',
			'Spring',
			'Summer',
			'Fall',
			'Season unknown'
		]);
	});

	it('gives each year of each season a bubble, in date order after its season’s', () => {
		const expected = groupBySeason(many(400)).flatMap((g) => [
			g.label,
			...g.years.map((y) => y.label)
		]);
		expect(world.groups.map((g) => g.label)).toEqual(expected);
		expect(new Set(world.groups.map((g) => g.key)).size).toBe(world.groups.length);
		const summer = world.groups.filter((g) => g.key.startsWith('3/')).map((g) => g.label);
		expect(summer.length).toBeGreaterThan(1);
		expect(summer).toEqual([...summer].sort());
	});

	it('keeps the water clear at each bubble', () => {
		for (const group of world.groups) {
			for (const p of world.placed) {
				const o = offsetFrom(group, p, world);
				// A year's bubble has its island's three middle cells, less how far an
				// item may be nudged and its half-size. A season's has the band at its
				// head, the whole width of its archipelago.
				const clear =
					group.level === 'year'
						? Math.abs(o.y) < world.cell * 0.4 && Math.abs(o.x) < world.cell * 1.4
						: Math.abs(o.y) < world.cell * 0.6 && Math.abs(o.x) < world.cell * 2;
				expect(clear).toBe(false);
			}
		}
	});

	it('heads each season with its bubble, above all its years', () => {
		const seasons = groupBySeason(many(400));
		const byId = new Map(world.placed.map((p) => [p.item.id, p]));
		for (const season of seasons) {
			const bubble = world.groups.find((g) => g.key === season.key)!;
			for (const i of season.items) {
				expect(offsetFrom(bubble, byId.get(i.id)!, world).y).toBeGreaterThan(world.cell);
			}
		}
	});

	it('gathers each year onto an island of its own', () => {
		const byId = new Map(world.placed.map((p) => [p.item.id, p]));
		for (const season of groupBySeason(many(400))) {
			const extents = season.years.map((year) => {
				const ps = year.items.map((i) => byId.get(i.id)!);
				const xs = ps.map((p) => p.x);
				const ys = ps.map((p) => p.y);
				return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
			});
			// No two years' items reach into each other's span on both axes.
			for (let a = 0; a < extents.length; a++) {
				for (let b = a + 1; b < extents.length; b++) {
					const [ax0, ax1, ay0, ay1] = extents[a];
					const [bx0, bx1, by0, by1] = extents[b];
					const overlap = ax0 < bx1 && bx0 < ax1 && ay0 < by1 && by0 < ay1;
					expect(overlap).toBe(false);
				}
			}
		}
	});

	it('parts the years by open water, and the seasons by wider', () => {
		const seasons = groupBySeason(many(400));
		const seasonOf = new Map(seasons.flatMap((g) => g.items.map((i) => [i.id, g.key])));
		const yearOf = new Map(
			seasons.flatMap((g) => g.years.flatMap((y) => y.items.map((i) => [i.id, y.key])))
		);
		let seasonGap = Infinity;
		let yearGap = Infinity;
		for (const p of world.placed) {
			for (const q of world.placed) {
				const sameSeason = seasonOf.get(p.item.id) === seasonOf.get(q.item.id);
				if (sameSeason && yearOf.get(p.item.id) === yearOf.get(q.item.id)) continue;
				const o = offsetFrom(p, q, world);
				const distance = Math.hypot(o.x, o.y);
				if (sameSeason) yearGap = Math.min(yearGap, distance);
				else seasonGap = Math.min(seasonGap, distance);
			}
		}
		// Within an island, neighbors sit about a cell apart.
		expect(yearGap).toBeGreaterThan(world.cell * 1.3);
		expect(seasonGap).toBeGreaterThan(world.cell * 2.3);
	});

	it('is the same every time', () => {
		const again = layoutField(many(400), { viewW, viewH });
		expect(again.placed.map((p) => [p.x, p.y])).toEqual(world.placed.map((p) => [p.x, p.y]));
	});

	it('keeps a cluster near itself', () => {
		const byId = new Map(world.placed.map((p) => [p.item.id, p]));
		// i0..i3 share a cluster.
		const a = byId.get('i0')!;
		for (const id of ['i1', 'i2', 'i3']) {
			const b = byId.get(id)!;
			const o = offsetFrom(a, b, world);
			expect(Math.hypot(o.x, o.y)).toBeLessThan(world.cell * 6);
		}
	});

	it('copes with an empty archive', () => {
		const empty = layoutField([], { viewW, viewH });
		expect(empty.placed).toEqual([]);
		expect(empty.width).toBeGreaterThan(0);
	});
});

describe('nearestItem', () => {
	const world = layoutField(many(50), { viewW: 1000, viewH: 600 });

	it('finds the item at a point', () => {
		const p = world.placed[7];
		expect(nearestItem(world, { x: p.x + 1, y: p.y })).toEqual({ x: p.x, y: p.y });
	});

	it('looks across the seam, answering beside the point', () => {
		const p = world.placed[0];
		const from = { x: p.x + world.width, y: p.y + world.height };
		const found = nearestItem(world, from)!;
		expect(found.x).toBeCloseTo(from.x);
		expect(found.y).toBeCloseTo(from.y);
	});

	it('answers null when nothing is within reach', () => {
		expect(nearestItem(layoutField([], { viewW: 100, viewH: 100 }), { x: 0, y: 0 })).toBeNull();
		expect(
			nearestItem(world, { x: world.placed[0].x + 0.5, y: world.placed[0].y }, 0.1)
		).toBeNull();
	});
});

describe('focus', () => {
	it('falls smoothly and steadily from the center to the edge of the lens', () => {
		expect(focusAmount(0, 100)).toBe(1);
		expect(focusAmount(100, 100)).toBe(0);
		expect(focusAmount(250, 100)).toBe(0);
		let last = 1;
		for (let d = 0; d <= 100; d += 5) {
			const f = focusAmount(d, 100);
			expect(f).toBeLessThanOrEqual(last);
			last = f;
		}
	});

	it('holds the bloom back while the field moves fast', () => {
		const still = focusScale(1, calmness(0), 4);
		const moving = focusScale(1, calmness(2000), 4);
		expect(still).toBe(4);
		expect(moving).toBeGreaterThan(1);
		expect(moving).toBeLessThan(2);
		expect(focusScale(0, 1, 4)).toBe(1);
	});

	it('opens a card as tall as its words need, up to the most it may take', () => {
		// 800 wide, bloomed to 615 tall: words needing 1× its width want 800.
		expect(openHeight(800, 615, 1, 1000, 1)).toBe(800);
		expect(openHeight(800, 615, 1, 1000, 0.5)).toBeCloseTo((615 + 800) / 2);
		expect(openHeight(800, 615, 3, 1000, 1)).toBe(1000);
		// Words that already fit, or a cap below the bloom, leave it as it is.
		expect(openHeight(800, 615, 0.5, 1000, 1)).toBe(615);
		expect(openHeight(800, 615, 1, 500, 1)).toBe(615);
		expect(openHeight(800, 615, 2, 1000, 0)).toBe(615);
	});

	it('blooms an item to fit the screen, never shrinking it', () => {
		expect(bloomScale(100, 100, 1920, 1080)).toBeCloseTo((1080 * 0.62) / 100);
		// A wide panorama is held by the width instead.
		expect(bloomScale(400, 100, 1920, 1080)).toBeCloseTo((1920 * 0.5) / 400);
		expect(bloomScale(5000, 5000, 1920, 1080)).toBe(1);
	});

	it('parts neighbors outward, and only those within reach', () => {
		const push = parting({ x: 30, y: 40 }, 100, 1);
		expect(push.x).toBeGreaterThan(0);
		expect(push.y).toBeGreaterThan(0);
		expect(push.y / push.x).toBeCloseTo(40 / 30);
		expect(parting({ x: 300, y: 0 }, 100, 1)).toEqual({ x: 0, y: 0 });
		expect(parting({ x: 30, y: 0 }, 100, 0)).toEqual({ x: 0, y: 0 });
	});

	it('parts across and down apart, for something wider than tall', () => {
		const reach = { x: 400, y: 100 };
		// As far out as a circle of the larger reach would push it, across…
		expect(parting({ x: 300, y: 0 }, reach, 1).x).toBeCloseTo(parting({ x: 300, y: 0 }, 400, 1).x);
		// …but the same distance down is already clear of it.
		expect(parting({ x: 0, y: 300 }, reach, 1)).toEqual({ x: 0, y: 0 });
		// Pushed straight out from the center, as the circle does.
		const push = parting({ x: 100, y: 50 }, reach, 1);
		expect(push.y / push.x).toBeCloseTo(50 / 100);
	});
});

describe('carryCamera', () => {
	const view = { viewW: 1920, viewH: 1080 };
	const all = Array.from({ length: 80 }, (_, i) =>
		item(
			`i${i}`,
			`c${i}`,
			`2020-01-${String((i % 28) + 1).padStart(2, '0')}`,
			i % 2 ? 'photo' : 'event'
		)
	);
	const from = layoutField(all, view);
	const to = layoutField(
		all.filter((i) => i.kind === 'photo'),
		view
	);

	it('keeps an item that stays where it was on screen', () => {
		const on = from.placed.find((p) => p.item.kind === 'photo')!;
		const cam = { x: on.x - 30, y: on.y + 12 };
		const next = carryCamera(from, to, cam)!;
		const now = to.placed.find((p) => p.item.id === on.item.id)!;
		expect(now.x - next.x).toBeCloseTo(30);
		expect(now.y - next.y).toBeCloseTo(-12);
	});

	it('goes to the nearest item that stays when the one in view is gone', () => {
		const gone = from.placed.find((p) => p.item.kind === 'event')!;
		const next = carryCamera(from, to, gone)!;
		const stays = from.placed
			.filter((p) => p.item.kind === 'photo')
			.map((p) => ({ p, offset: offsetFrom(gone, p, from) }))
			.sort((a, b) => Math.hypot(a.offset.x, a.offset.y) - Math.hypot(b.offset.x, b.offset.y))[0];
		const now = to.placed.find((p) => p.item.id === stays.p.item.id)!;
		expect(now.x - next.x).toBeCloseTo(stays.offset.x);
		expect(now.y - next.y).toBeCloseTo(stays.offset.y);
	});

	it('has nowhere to go when the layouts share nothing', () => {
		expect(carryCamera(from, layoutField([], view), { x: 0, y: 0 })).toBeNull();
		expect(carryCamera(layoutField([], view), to, { x: 0, y: 0 })).toBeNull();
	});
});

describe('buildFieldItems', () => {
	const data = {
		artefacts: [
			{
				id: 1,
				artefact: 'Program',
				date: '2019-07',
				fileUrls: ['/artefacts/a_page_1.webp', '/artefacts/a.pdf', '/artefacts/a_page_2.webp'],
				event: 'Garden Party'
			},
			{ id: 2, artefact: 'Loose flyer', date: null, fileUrls: ['/artefacts/b.webp'], event: null }
		],
		imageSets: [
			{
				id: 5,
				description: 'Set',
				event: 'Garden Party',
				date: '2019',
				images: [
					{
						id: 9,
						url: 'https://bucket.test/9.webp',
						width: 1600,
						height: 1200,
						placeholder: 'abc',
						capturedDate: null
					},
					{
						id: 10,
						url: 'https://bucket.test/10.webp',
						width: 900,
						height: 1200,
						placeholder: null,
						capturedDate: '2019-07-05'
					}
				]
			}
		],
		events: [
			{
				id: 3,
				title: 'Garden Party',
				date: '2019-07-04',
				time: null,
				location: null,
				description: null,
				hosts: [],
				url: null,
				featureImage: { url: 'https://bucket.test/9.webp', width: 1600, height: 1200 }
			},
			{
				id: 6,
				title: 'Garden Party',
				date: '2021-07-03',
				time: null,
				location: null,
				description: null,
				hosts: [],
				url: null
			},
			{
				id: 4,
				title: 'Jazz Night: Live!  (Second set)',
				date: null,
				time: '7:00 PM - 9:00 PM',
				location: null,
				description: 'Two sets.\n\nBring a chair.',
				hosts: ['Rae', 'The Alley Band'],
				url: null
			}
		]
	};
	const items = buildFieldItems(data);
	const byId = new Map(items.map((i) => [i.id, i]));

	it('floats each artefact as one pile of its raster pages, in order, skipping PDFs', () => {
		expect(items.filter((i) => i.kind === 'artefact').map((i) => i.id)).toEqual(['a1', 'a2']);
		const program = byId.get('a1')!;
		expect(program.prints?.map((p) => p.src)).toEqual([
			'/artefacts/a_page_1.webp',
			'/artefacts/a_page_2.webp'
		]);
		expect(program.src).toBe('/artefacts/a_page_1.webp');
		expect(byId.get('a2')!.prints).toHaveLength(1);
	});

	it('takes every artefact page for an A4 sheet', () => {
		for (const id of ['a1', 'a2']) {
			const artefact = byId.get(id)!;
			expect(artefact.aspect).toBeCloseTo(A4_ASPECT);
			for (const page of artefact.prints!) expect(page.aspect).toBeCloseTo(A4_ASPECT);
		}
	});

	it('takes a page’s learned shape over the A4 guess, the pile its top page’s', () => {
		const learned = buildFieldItems({
			...data,
			pageAspect: (url) => (url === '/artefacts/a_page_1.webp' ? 1.6 : undefined)
		});
		const program = learned.find((i) => i.id === 'a1')!;
		expect(program.prints!.map((p) => p.aspect)).toEqual([1.6, A4_ASPECT]);
		expect(program.aspect).toBe(1.6);
	});

	it('leaves out an artefact with no page it can draw', () => {
		const pdfOnly = buildFieldItems({
			...data,
			artefacts: [{ id: 9, artefact: 'PDF', date: null, fileUrls: ['/x.pdf'], event: null }]
		});
		expect(pdfOnly.some((i) => i.kind === 'artefact')).toBe(false);
	});

	it('clusters an event with its artefacts and photographs', () => {
		const cluster = byId.get('e3')!.cluster;
		expect(byId.get('a1')!.cluster).toBe(cluster);
		expect(byId.get('s5')!.cluster).toBe(cluster);
		expect(byId.get('a2')!.cluster).not.toBe(cluster);
	});

	it('joins the same-titled event nearest in date, not every one of them', () => {
		expect(byId.get('e6')!.cluster).not.toBe(byId.get('e3')!.cluster);
		expect(byId.get('a1')!.cluster).toBe(byId.get('e3')!.cluster);
	});

	it('draws an event as a card when its picture already floats nearby', () => {
		expect(byId.get('e3')!.src).toBeNull();
	});

	it('keeps an event title exactly as the archive holds it', () => {
		expect(byId.get('e4')!.title).toBe('Jazz Night: Live!  (Second set)');
	});

	it('carries an event’s details verbatim, and none for pictures', () => {
		expect(byId.get('e4')!.details).toEqual({
			time: '7:00 PM - 9:00 PM',
			description: 'Two sets.\n\nBring a chair.',
			hosts: ['Rae', 'The Alley Band']
		});
		expect(byId.get('a1')!.details).toBeNull();
		expect(byId.get('s5')!.details).toBeNull();
	});

	it('leaves out the kinds that are not wanted', () => {
		const only = buildFieldItems({ ...data, kinds: new Set(['artefact', 'event'] as const) });
		expect(new Set(only.map((i) => i.kind))).toEqual(new Set(['artefact', 'event']));
		expect(buildFieldItems({ ...data, kinds: new Set() })).toEqual([]);
	});

	it('still gathers artefacts by event when the events are hidden', () => {
		const only = buildFieldItems({ ...data, kinds: new Set(['artefact', 'photo'] as const) });
		const cluster = (id: string) => only.find((i) => i.id === id)!.cluster;
		expect(cluster('a1')).toBe(cluster('s5'));
		expect(cluster('a2')).not.toBe(cluster('a1'));
	});

	it('gives an event its picture back when the photograph showing it is hidden', () => {
		const only = buildFieldItems({ ...data, kinds: new Set(['event'] as const) });
		expect(only.find((i) => i.id === 'e3')!.src).toBe('https://bucket.test/9.webp');
	});

	it('floats an image set as one pile of its photographs, in order', () => {
		expect(items.filter((i) => i.kind === 'photo').map((i) => i.id)).toEqual(['s5']);
		const set = byId.get('s5')!;
		expect(set.prints).toEqual([
			{ src: 'https://bucket.test/9.webp', aspect: 4 / 3, placeholder: 'abc' },
			{ src: 'https://bucket.test/10.webp', aspect: 0.75, placeholder: null }
		]);
		// The pile has the shape of its top print, and shows it.
		expect(set.src).toBe('https://bucket.test/9.webp');
		expect(set.aspect).toBeCloseTo(4 / 3);
	});

	it('dates a set by the finest date its photographs have', () => {
		expect(byId.get('s5')!.date).toBe('2019-07-05');
	});

	it('gives prints to everything but events', () => {
		expect(items.filter((i) => !i.prints).every((i) => i.kind === 'event')).toBe(true);
		expect(items.filter((i) => i.kind === 'event').some((i) => i.prints)).toBe(false);
	});

	it('leaves out an image set with no photographs', () => {
		const empty = buildFieldItems({
			...data,
			imageSets: [{ id: 7, description: null, event: null, date: null, images: [] }]
		});
		expect(empty.some((i) => i.kind === 'photo')).toBe(false);
	});
});

describe('thinningRoom', () => {
	const world = layoutField(
		many(300).map((it, i) => (i % 5 === 0 ? { ...it, kind: 'event' as const, src: null } : it)),
		{ viewW: 1600, viewH: 900 }
	);
	const tierOf = (p: (typeof world.placed)[number]) => (isPicture(p.item) ? 0 : 1);
	const room = thinningRoom(world, tierOf);

	it('gives one item infinite room and every other a finite one', () => {
		const infinite = [...room].filter((r) => r === Infinity);
		expect(infinite).toHaveLength(1);
		expect([...room].every((r) => r > 0)).toBe(true);
	});

	it('keeps whatever is shown at a given room at least that far apart', () => {
		for (const need of [world.cell * 0.8, world.cell * 1.5, world.cell * 3]) {
			const kept = world.placed.filter((_, i) => room[i] >= need);
			expect(kept.length).toBeGreaterThan(0);
			for (let a = 0; a < kept.length; a++) {
				for (let b = a + 1; b < kept.length; b++) {
					const o = offsetFrom(kept[a], kept[b], world);
					expect(Math.hypot(o.x, o.y)).toBeGreaterThanOrEqual(need - 1e-6);
				}
			}
		}
	});

	it('thins evenly rather than leaving bare patches', () => {
		// Farthest-point sampling covers as it thins: every picture left out is
		// within the room of one that stays.
		for (const need of [world.cell * 1.2, world.cell * 2, world.cell * 3]) {
			const pictures = world.placed.flatMap((p, i) => (isPicture(p.item) ? [i] : []));
			const kept = pictures.filter((i) => room[i] >= need);
			for (const i of pictures) {
				const nearest = Math.min(
					...kept.map((k) => {
						const o = offsetFrom(world.placed[i], world.placed[k], world);
						return Math.hypot(o.x, o.y);
					})
				);
				expect(nearest).toBeLessThan(need);
			}
		}
	});

	it('places every picture before any card, so cards thin first', () => {
		const order = world.placed
			.map((p, i) => ({ picture: isPicture(p.item), room: room[i] }))
			.sort((a, b) => b.room - a.room);
		// A card's room is measured to the pictures too, so it is never more than
		// the gap to its nearest picture, while pictures are measured only to each other.
		// That gap is a cell or so, or two across an empty cell or a strait.
		const cards = order.filter((o) => !o.picture);
		const leastPicture = Math.min(...order.filter((o) => o.picture).map((o) => o.room));
		expect(cards.length).toBeGreaterThan(0);
		for (const card of cards) expect(card.room).toBeLessThanOrEqual(world.cell * 2.5);
		expect(leastPicture).toBeGreaterThan(world.cell * 0.5);
	});
});

describe('zoom levels', () => {
	it('lets pictures shrink with the zoom down to the floor, then only slowly', () => {
		expect(itemScale(1, 0.5)).toBe(1);
		expect(itemScale(0.5, 0.5)).toBe(0.5);
		expect(itemScale(0.25, 0.5)).toBeGreaterThan(0.4);
		expect(itemScale(0.25, 0.5)).toBeLessThan(0.5);
	});

	it('puts the floor where a cell is a set share of the screen, never above 1', () => {
		expect(floorZoom(200, 1000, 0.1)).toBeCloseTo(0.5);
		expect(floorZoom(50, 1000, 0.1)).toBe(1);
	});

	it('needs a fixed room on screen, so more world as it zooms out', () => {
		expect(roomNeeded(1, 1000, 0.1)).toBeCloseTo(100);
		expect(roomNeeded(0.25, 1000, 0.1)).toBeCloseTo(400);
	});

	it('begins thinning where the least room stops being enough', () => {
		const zoom = thinningStarts([300, 150, 600], 1000);
		expect(roomNeeded(zoom, 1000)).toBeCloseTo(150);
		expect(thinningStarts([], 1000)).toBe(0);
	});

	it('zooms no farther out than one world fits the screen', () => {
		expect(widestZoom({ width: 4000, height: 2000 }, 1000, 800, 100)).toBeCloseTo(0.5);
	});
});

describe('reshaped', () => {
	it('keeps an item as long along its longer side, in its new shape', () => {
		expect(reshaped({ w: 70, h: 100 }, 1.6)).toEqual({ w: 100, h: 62.5 });
		const tall = reshaped({ w: 100, h: 62.5 }, 0.5);
		expect(tall.h).toBe(100);
		expect(tall.w).toBe(50);
	});
});
