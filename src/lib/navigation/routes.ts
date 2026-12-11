export interface ParentRouteInfo {
	href: string;
	label: string;
}

interface RouteDefinition {
	title: string;
	parent: string;
}

const STATIC_ROUTES: Record<string, RouteDefinition> = {
	'/': { title: 'Home', parent: '/' },
	'/events': { title: 'Events', parent: '/' },
	'/images': { title: 'Images', parent: '/' },
	'/music': { title: 'Music', parent: '/' },
	'/contribute': { title: 'Contribute', parent: '/' },
	// Photographs are one of the ways to contribute, so their form backs out there.
	'/contribute/images': { title: 'Contribute', parent: '/contribute' },
	'/keeper': { title: 'Cloud Keeper', parent: '/' },
	'/gazer': { title: 'Cloud Gazer', parent: '/' },
	'/keeper/artefacts': { title: 'Artefacts', parent: '/keeper' },
	'/keeper/artefacts/new': { title: 'Artefacts', parent: '/keeper/artefacts' },
	'/keeper/images': { title: 'Images', parent: '/keeper' },
	'/keeper/images/new': { title: 'Images', parent: '/keeper/images' },
	'/keeper/music': { title: 'Music', parent: '/keeper' },
	'/keeper/music/new': { title: 'Music', parent: '/keeper/music' },
	'/keeper/events': { title: 'Events', parent: '/keeper' },
	'/keeper/events/new': { title: 'Events', parent: '/keeper/events' },
	'/keeper/series': { title: 'Series', parent: '/keeper' },
	'/keeper/series/new': { title: 'Series', parent: '/keeper/series' },
	'/keeper/settings': { title: 'Admin', parent: '/keeper' },
	'/keeper/settings/accounts': { title: 'Accounts', parent: '/keeper/settings' },
	'/keeper/settings/create-user': { title: 'New account', parent: '/keeper/settings/accounts' },
	'/keeper/settings/review': { title: 'Review Queue', parent: '/keeper/settings' },
	'/keeper/settings/review/artefacts': { title: 'Review Queue', parent: '/keeper/settings/review' },
	'/keeper/settings/review/events': { title: 'Review Queue', parent: '/keeper/settings/review' },
	'/keeper/settings/review/series': { title: 'Review Queue', parent: '/keeper/settings/review' },
	'/keeper/settings/review/images': { title: 'Review Queue', parent: '/keeper/settings/review' },
	'/keeper/settings/review/music': { title: 'Review Queue', parent: '/keeper/settings/review' },
	'/keeper/live': { title: 'Live feed', parent: '/keeper/settings' },
	'/keeper/contributors': { title: 'Contributors', parent: '/keeper/settings' },
	'/keeper/contributors/merge': { title: 'Merge Contributors', parent: '/keeper/contributors' },
	'/keeper/contributors/merge/review': {
		title: 'Merge Contributors',
		parent: '/keeper/contributors/merge'
	}
};

const DYNAMIC_ROUTE_PATTERNS: Array<{
	pattern: RegExp;
	title: string;
	getParent: (match: RegExpMatchArray) => ParentRouteInfo;
}> = [
	{
		// /keeper/series/[id]
		pattern: /^\/keeper\/series\/([^/]+)$/,
		title: 'Series',
		getParent: () => ({ href: '/keeper/series', label: 'Series' })
	},
	{
		// /keeper/events/[id]/edit
		pattern: /^\/keeper\/events\/([^/]+)\/edit$/,
		title: 'Edit Event',
		getParent: (m) => ({ href: `/keeper/events/${m[1]}`, label: 'Event' })
	},
	{
		// /keeper/events/[id]
		pattern: /^\/keeper\/events\/([^/]+)$/,
		title: 'Event',
		getParent: () => ({ href: '/keeper/events', label: 'Events' })
	},
	{
		// /keeper/contributors/[id]
		pattern: /^\/keeper\/contributors\/([^/]+)$/,
		title: 'Contributor',
		getParent: () => ({ href: '/keeper/contributors', label: 'Contributors' })
	},
	{
		// /keeper/artefacts/[id]/edit
		pattern: /^\/keeper\/artefacts\/([^/]+)\/edit$/,
		title: 'Edit Artefact',
		getParent: (m) => ({ href: `/keeper/artefacts/${m[1]}`, label: 'Artefact' })
	},
	{
		// /keeper/artefacts/[id]
		pattern: /^\/keeper\/artefacts\/([^/]+)$/,
		title: 'Artefact',
		getParent: () => ({ href: '/keeper/artefacts', label: 'Artefacts' })
	},
	{
		// /keeper/images/[id]/edit
		pattern: /^\/keeper\/images\/([^/]+)\/edit$/,
		title: 'Edit Image Set',
		getParent: (m) => ({ href: `/keeper/images/${m[1]}`, label: 'Image Set' })
	},
	{
		// /keeper/images/[id]
		pattern: /^\/keeper\/images\/([^/]+)$/,
		title: 'Image Set',
		getParent: () => ({ href: '/keeper/images', label: 'Images' })
	},
	{
		// /keeper/music/[id]/edit
		pattern: /^\/keeper\/music\/([^/]+)\/edit$/,
		title: 'Edit Album',
		getParent: (m) => ({ href: `/keeper/music/${m[1]}`, label: 'Album' })
	},
	{
		// /keeper/music/[id]
		pattern: /^\/keeper\/music\/([^/]+)$/,
		title: 'Album',
		getParent: () => ({ href: '/keeper/music', label: 'Music' })
	},
	{
		// /music/[id]: the public player backs out to the Music cloud.
		pattern: /^\/music\/([^/]+)$/,
		title: 'Album',
		getParent: () => ({ href: '/music', label: 'Music' })
	}
];

export function getRouteTitle(href: string): string | null {
	const cleanPath = href.replace(/\/$/, '') || '/';
	if (STATIC_ROUTES[cleanPath]) {
		return STATIC_ROUTES[cleanPath].title;
	}
	for (const dyn of DYNAMIC_ROUTE_PATTERNS) {
		if (dyn.pattern.test(cleanPath)) {
			return dyn.title;
		}
	}
	return null;
}

export function getParentRoute(currentPathname: string, explicitHref?: string): ParentRouteInfo {
	if (explicitHref) {
		const cleanHref = explicitHref.replace(/\/$/, '') || '/';
		const label = getRouteTitle(cleanHref) ?? 'Back';
		return { href: explicitHref, label };
	}

	const cleanPath = currentPathname.replace(/\/$/, '') || '/';

	// 1. Check exact static routes first
	if (STATIC_ROUTES[cleanPath]) {
		const parentHref = STATIC_ROUTES[cleanPath].parent;
		const label = STATIC_ROUTES[parentHref]?.title ?? 'Back';
		return { href: parentHref, label };
	}

	// 2. Check dynamic patterns
	for (const dyn of DYNAMIC_ROUTE_PATTERNS) {
		const match = cleanPath.match(dyn.pattern);
		if (match) {
			return dyn.getParent(match);
		}
	}

	// 3. Fallback: segment truncation
	const segments = cleanPath.split('/').filter(Boolean);
	if (segments.length > 1) {
		segments.pop();
		const parentHref = '/' + segments.join('/');
		const label = getRouteTitle(parentHref) ?? 'Back';
		return { href: parentHref, label };
	}

	return { href: '/', label: 'Home' };
}
