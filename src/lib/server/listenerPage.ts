import { redirect } from '@sveltejs/kit';
import { LOCKED_PATH } from '#lib/access/paths.ts';

/**
 * The rule every listener page (src/routes/listening) starts its load with:
 * the gate lets any pass reach these pages (see `passOpens` in
 * #lib/access/gate), so who sees what is settled here, by the session, which
 * only SvelteKit can read.
 *
 * Returns the listener's account id. A keeper sees the whole archive, and so
 * does anyone in from the garden, so both are sent to `publicPath`, the page
 * this one stands in for; anyone else is locked out.
 *
 * Every listener page is rendered for one account, so no cache anywhere may
 * keep a copy: the header is set here, the only place these pages set it
 * (SvelteKit refuses a header set twice in one response).
 */
export function listenerPage(
	event: { locals: App.Locals; setHeaders: (headers: Record<string, string>) => void },
	publicPath: string
): string {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	if (event.locals.user) throw redirect(303, publicPath);
	if (!event.locals.listener) throw redirect(303, event.locals.pass ? publicPath : LOCKED_PATH);
	return event.locals.listener.id;
}
