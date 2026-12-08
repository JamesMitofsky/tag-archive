import { createAuthMiddleware } from 'better-auth/api';
import type { BetterAuthPlugin } from 'better-auth';
import { PASS_COOKIE } from '#lib/access/pass.ts';
import { passCookieAttributes } from '#lib/server/access.ts';

/**
 * A better-auth plugin that takes the access pass (#lib/access/pass) away when
 * an account signs out, so the archive closes on that browser at once instead
 * of staying open until the pass runs out. Without it the pass outlives the
 * session by up to PASS_TTL_MS, and for as long as any tab stays on screen,
 * since every presence beat slides it again (src/routes/api/presence).
 *
 * Any pass goes, whatever its kind, not only the `k` or `l` a session was
 * handed: a keeper may hold a `d` from the old door bookmark (KEEPER_DOOR_URL)
 * or a `t` from the Cube, and signing out should leave the browser where a
 * visitor who has done nothing yet would stand. Tapping again reopens it.
 *
 * It lives in better-auth's hook pipeline, like ./otpResendCooldown, because
 * better-auth runs these hooks for `auth.api.signOut` (the hub's and the
 * admin page's sign-out actions) and for its public `POST /api/auth/sign-out` alike. The expiry goes
 * on better-auth's own response headers, as its multi-session plugin expires
 * its cookies: the HTTP endpoint sends them as they are, and for a server call
 * the sveltekitCookies plugin, which runs after this one, copies them onto
 * SvelteKit's cookies, where they replace any pass set earlier in the request.
 *
 * One race remains: a presence beat already in flight when the sign-out lands
 * still carries the old pass and can set a fresh one after it. Closing that
 * would take a revocation list the edge gate could read, which a beat every
 * few minutes does not warrant.
 */
export const closePassOnSignOut = () =>
	({
		id: 'close-pass-on-sign-out',
		hooks: {
			after: [
				{
					matcher: (ctx) => ctx.path === '/sign-out',
					handler: createAuthMiddleware(async (ctx) => {
						ctx.setCookie(PASS_COOKIE, '', { ...passCookieAttributes(), maxAge: 0 });
					})
				}
			]
		}
	}) satisfies BetterAuthPlugin;
