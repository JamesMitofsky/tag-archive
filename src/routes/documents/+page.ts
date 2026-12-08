import type { PageLoad } from './$types';

// Unlisted, like /meditation-walk: reachable by link only, and kept out of
// search engines by this header (on the server-rendered response) backed by
// the <meta name="robots"> in the page head. Not named in robots.txt, which
// would advertise the path and stop crawlers from ever seeing the noindex.
// Still behind the access gate like every other archive page (see
// #lib/access/gate): unlisted is not the same as open.
export const load: PageLoad = ({ setHeaders }) => {
	setHeaders({ 'X-Robots-Tag': 'noindex, nofollow, noarchive' });
};
