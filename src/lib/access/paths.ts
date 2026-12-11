/**
 * Paths the client needs from the access gate. Kept apart from ./gate so the
 * browser bundle never pulls in the gate, and with it the door phrase
 * (./door.server). ./gate imports these same constants, so the two sides
 * can never disagree about which path is which.
 */

/** Where a locked page view is sent. */
export const LOCKED_PATH = '/locked';

/** The keeper sign-in page (and the prefix of the signed-in keeper area). */
export const KEEPER_PATH = '/keeper';

/**
 * The gazer sign-in page: the door for `listener` accounts, shown on the site
 * as gazers (see #lib/roles). Signed in, it lists what they were given, each
 * opening on their own pages at LISTENER_PATH.
 */
export const GAZER_PATH = '/gazer';

/**
 * A listener's page (see #lib/roles): the artefacts an admin chose for their
 * account, and the only page their pass opens (see ./gate, `passOpens`).
 */
export const LISTENER_PATH = '/gazing';

/**
 * Where a gazer's pages lived before they moved to LISTENER_PATH. Open at the
 * gate (./gate) so that an old link or bookmark reaches SvelteKit, whose first
 * hook sends it on to the same page under LISTENER_PATH (`movedPath`). Nothing
 * is served from here any more.
 */
export const MOVED_LISTENER_PATH = '/listening';

/** The public contribution forms (artefacts here, photographs beneath it), whose actions guard themselves (see ./gate). */
export const CONTRIBUTE_PATH = '/contribute';

/**
 * The presence beat: a body-less POST that re-mints the visitor's pass while
 * the site is on their screen (see ./presence and src/routes/api/presence).
 */
export const PRESENCE_PATH = '/api/presence';

/**
 * The Archive Stream installation: a projector page and the iPad that steers
 * it. Both are drawn without the site's chrome (see +layout.svelte).
 */
export const INSTALLATION_PATH = '/installation';

/**
 * How often the page beats while visible. Well under the pass's lifetime
 * (PASS_TTL_MS in ./pass; pass.spec.ts pins the ratio), so a beat or two lost
 * to a flaky garden signal does not shut the site on someone still reading it.
 */
export const PRESENCE_INTERVAL_MS = 4 * 60 * 1000;

/**
 * Where a lapsed pass must NOT send the visitor to the locked page. Under
 * /contribute the form's own action refuses with "tap again" and keeps what
 * was typed; under /keeper a 401 means a lapsed keeper session, which the
 * keeper guard handles on the next navigation (see #lib/server/keeperGuard).
 * The gazer sign-in page stays put for the same reason as the keeper's: a
 * lapse mid-code must not swap the form for the locked page.
 * The installation's pages run unattended all evening with what they loaded at
 * the start, and a lapse there (a long dropout on the venue's hotspot, say)
 * must not turn the projector into the locked page in front of everyone.
 */
export const KEEPS_WORK_WHEN_LOCKED = [CONTRIBUTE_PATH, KEEPER_PATH, GAZER_PATH, INSTALLATION_PATH];

/** True when `pathname` is `prefix` itself or a path beneath it. */
export function isUnder(pathname: string, prefix: string): boolean {
	return pathname === prefix || pathname.startsWith(`${prefix}/`);
}
