import { LISTENER_PATH } from '#lib/access/paths.ts';
import type { NavLink } from '#lib/components/PublicNav.svelte';

/**
 * A listener's pages (see #lib/roles): everything their pass opens lives under
 * LISTENER_PATH (see `passOpens` in #lib/access/gate), one page for each kind
 * of thing an admin can give them.
 */
export const listenerPaths = {
	artefacts: LISTENER_PATH,
	albums: `${LISTENER_PATH}/albums`,
	walk: `${LISTENER_PATH}/meditation-walk`
} as const;

/** How much an account was given (counted in #lib/server/listeners). */
export type ListenerAccess = { artefacts: number; albums: number; walk: boolean };

/**
 * The nav a listener's pages show: a button for each kind of thing they were
 * given, in the public nav's order. None when they were given only one kind,
 * since a lone button would lead where they already are.
 */
export function listenerNavLinks(access: ListenerAccess): NavLink[] {
	const links: NavLink[] = [];
	if (access.artefacts > 0) {
		links.push({
			href: listenerPaths.artefacts,
			label: 'Artefacts',
			src: '/drawing/icons/artefacts.webp',
			text: 'Artefacts'
		});
	}
	if (access.albums > 0) {
		// Typeset until its drawing is added at this path (see Drawing).
		links.push({
			href: listenerPaths.albums,
			label: 'Albums',
			src: '/drawing/icons/albums.webp',
			text: 'Albums'
		});
	}
	if (access.walk) {
		// Typeset until its drawing is added at this path (see Drawing).
		links.push({
			href: listenerPaths.walk,
			label: 'Meditation walk',
			src: '/drawing/icons/meditation-walk.webp',
			text: 'Walk'
		});
	}
	return links.length > 1 ? links : [];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * What an account was given, in words, as Settings → Accounts lists it:
 * "3 artefacts, 1 album and the meditation walk". Empty when nothing was.
 */
export function describeAccess(access: ListenerAccess): string {
	const parts = [
		access.artefacts > 0 && plural(access.artefacts, 'artefact', 'artefacts'),
		access.albums > 0 && plural(access.albums, 'album', 'albums'),
		access.walk && 'the meditation walk'
	].filter((part): part is string => !!part);
	if (parts.length <= 1) return parts[0] ?? '';
	return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}
