import { describe, expect, it } from 'vitest';
import { describeAccess, listenerNavLinks, listenerPaths } from './listening';

const access = (artefacts: number, albums: number, walk: boolean) => ({ artefacts, albums, walk });

describe('describeAccess', () => {
	it('names what an account was given, in plain words', () => {
		expect(describeAccess(access(0, 0, false))).toBe('');
		expect(describeAccess(access(1, 0, false))).toBe('1 artefact');
		expect(describeAccess(access(0, 0, true))).toBe('the meditation walk');
		expect(describeAccess(access(3, 1, false))).toBe('3 artefacts and 1 album');
		expect(describeAccess(access(3, 2, true))).toBe(
			'3 artefacts, 2 albums and the meditation walk'
		);
	});
});

describe('listenerNavLinks', () => {
	it('leads to each kind of thing given, in the public nav’s order', () => {
		expect(listenerNavLinks(access(2, 1, true)).map((l) => l.href)).toEqual([
			listenerPaths.artefacts,
			listenerPaths.albums,
			listenerPaths.walk
		]);
		expect(listenerNavLinks(access(0, 1, true)).map((l) => l.href)).toEqual([
			listenerPaths.albums,
			listenerPaths.walk
		]);
	});

	it('shows no nav for a single kind, which would only lead where they are', () => {
		expect(listenerNavLinks(access(5, 0, false))).toEqual([]);
		expect(listenerNavLinks(access(0, 0, true))).toEqual([]);
		expect(listenerNavLinks(access(0, 0, false))).toEqual([]);
	});
});
