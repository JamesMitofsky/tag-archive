import { error, redirect } from '@sveltejs/kit';
import { sequence, type Handle } from '@sveltejs/kit/hooks';
import { building } from '$app/env';
import { withoutDoor } from '#lib/access/door.server.ts';
import {
	accessDecision,
	isDoorNavigation,
	isKeyNavigation,
	movedPath,
	passOpens,
	refusedPagePath
} from '#lib/access/gate.ts';
import { opensSite } from '#lib/access/pass.ts';
import { unlockUrl, withoutKey } from '#lib/access/key.server.ts';
import { auth } from '#lib/server/auth.ts';
import { isKeeperRole } from '#lib/roles.ts';
import { issuePass, readPass, sessionPass } from '#lib/server/access.ts';
import { issueDraft } from '#lib/server/drafts.ts';
import { anonymousKeeperAccess } from '#lib/server/keeperGuard.ts';
import { svelteKitHandler } from 'better-auth/svelte-kit';

const handleBetterAuth: Handle = async ({ event, resolve }) => {
	// A transient DB hiccup while reading the session must not 500 the whole
	// request — treat it as "not signed in" for this request and move on. The
	// cookie is left intact, so the next request can recover the session.
	let session: Awaited<ReturnType<typeof auth.api.getSession>> = null;
	try {
		session = await auth.api.getSession({ headers: event.request.headers });
	} catch (e) {
		console.error('[hooks] getSession failed', e);
	}

	// Only a keeper is `locals.user`, which every keeper check in the app reads
	// (see #lib/roles). Any other signed-in account, a listener, is kept apart on
	// `locals.listener`, so that no such check can let one through by forgetting
	// to look at the role: the role is read here, once.
	if (session) {
		event.locals.session = session.session;
		if (isKeeperRole(session.user.role)) event.locals.user = session.user;
		else event.locals.listener = session.user;
	}

	return svelteKitHandler({ event, resolve, auth, building });
};

// The site-wide access gate (see #lib/access/gate): the site opens to holders
// of an access pass — earned by tapping the garden's NFC tag or coming through
// the door, or handed to a signed-in keeper or listener — and kept alive by the presence
// beat while the site is on screen (src/routes/api/presence). A listener's pass
// opens only their own page (see `passOpens`). In production the
// middleware has already turned pass-less requests away; this is the same rule
// again for everything that reaches SvelteKit, and the only gate under `vite dev`.
const guardAccess: Handle = async ({ event, resolve }) => {
	if (building) return resolve(event);

	const request = {
		method: event.request.method,
		accept: event.request.headers.get('accept'),
		isDataRequest: event.isDataRequest,
		isEnhancedAction: event.request.headers.get('x-sveltekit-action') === 'true'
	};

	// Reading a pass costs one HMAC; a signed-in account without one is handed
	// one here (never on a response the CDN might cache, see #lib/server/access).
	// That is what lets a keeper open the archive from anywhere, and a listener
	// their own page of it.
	let pass = await readPass(event.cookies);

	if (event.locals.user) pass = await sessionPass(event.cookies, pass, request, 'k');
	else if (event.locals.listener) pass = await sessionPass(event.cookies, pass, request, 'l');

	const gateRequest = { ...request, pathname: event.url.pathname, search: event.url.search };

	// Through the door (see #lib/access/door.server), on any page: let the
	// visitor in as a tap would — a pass, and a draft so /contribute works —
	// then send them on to the same URL without the phrase, so the next click
	// still finds the site open and the phrase leaves the address bar. Someone
	// already holding a pass that opens the site keeps it and only loses the
	// phrase (a listener's opens too little). SvelteKit carries cookies set here
	// onto the redirect, a JSON one for a data load.
	if (isDoorNavigation(gateRequest)) {
		if (!opensSite(pass)) {
			await issuePass(event.cookies, 'd');
			issueDraft(event.cookies);
		}
		throw redirect(303, withoutDoor(event.url));
	}

	// With an unlock key (see #lib/access/key.server), on any page: only
	// /unlock checks it against the database, so send the visitor there (the
	// middleware already has, for a page view; this catches data loads, and everything under
	// `vite dev`). Someone already holding a pass that opens the site only loses the key.
	if (isKeyNavigation(gateRequest)) {
		throw redirect(303, opensSite(pass) ? withoutKey(event.url) : unlockUrl(event.url));
	}

	// A pass that opens one page is kept apart from one that opens the site, as
	// a listener is kept apart from `locals.user`: every check of `locals.pass`
	// (the contribution forms and uploads among them) means the whole site, and
	// none can be met by a listener's pass for forgetting to look at its kind.
	if (opensSite(pass)) event.locals.pass = pass;
	else event.locals.listenerPass = pass ?? undefined;
	if (pass && passOpens(pass, event.url.pathname)) return resolve(event);

	const decision = accessDecision(gateRequest);
	if (decision === 'open') return resolve(event);
	// SvelteKit serialises a redirect thrown here correctly for client-side data
	// loads and enhanced form actions too, so those land on the locked page
	// rather than an error.
	if (decision === 'redirect' || request.isDataRequest || request.isEnhancedAction) {
		throw redirect(303, refusedPagePath(pass));
	}
	throw error(401, 'Visit the Cube to open the Archive');
};

// The keeper sign-in gate (see #lib/server/keeperGuard): anonymous requests into
// /keeper/* never reach route code, and neither do a gazer's (the `listener`
// role): a gazer is no keeper, and their own door is /gazer, where /keeper
// itself sends them.
const guardKeeper: Handle = async ({ event, resolve }) => {
	if (event.locals.user) return resolve(event);

	const request = {
		pathname: event.url.pathname,
		method: event.request.method,
		isDataRequest: event.isDataRequest,
		accept: event.request.headers.get('accept'),
		isEnhancedAction: event.request.headers.get('x-sveltekit-action') === 'true'
	};
	const access = anonymousKeeperAccess(request);
	if (access === 'redirect') throw redirect(303, '/keeper');
	// A gazer is signed in but may not, so they get a 403 rather than a 401.
	if (access === 'refuse') {
		if (event.locals.listener) throw error(403, 'Gazers can’t use the keeper tools');
		throw error(401, 'Sign in to continue');
	}
	return resolve(event);
};

// A gazer's pages moved from /listening to /gazing (see #lib/access/paths):
// an old link or bookmark is sent on to the same page before anything else
// runs. The gate leaves these paths open for that reason alone.
const redirectMoved: Handle = ({ event, resolve }) => {
	const to = movedPath(event.url);
	if (to) throw redirect(308, to);
	return resolve(event);
};

export const handle: Handle = sequence(redirectMoved, handleBetterAuth, guardAccess, guardKeeper);
