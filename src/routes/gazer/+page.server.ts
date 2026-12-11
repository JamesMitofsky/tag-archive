import { redirect } from '@sveltejs/kit';
import { GAZER_PATH, KEEPER_PATH } from '#lib/access/paths.ts';
import { loadListenerGiven } from '#lib/server/listeners.ts';
import { signInActions } from '#lib/server/signIn.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, setHeaders }) => {
	// The gazer door (#lib/signInDoors): the keeper sign-in's twin for accounts
	// with the `listener` role, shown on the site as gazers (see #lib/roles).
	// A keeper belongs at their own door, so one who comes here, or signs in
	// here (the sign-in's reload of this load), is sent on to it.
	if (locals.user) throw redirect(303, KEEPER_PATH);
	// Unlisted: open to everyone (see #lib/access/gate) but linked from nowhere,
	// and kept out of search engines in the header as well as the page's meta.
	setHeaders({ 'x-robots-tag': 'noindex' });
	const listener = locals.listener;
	if (!listener) return { listener: null };
	// Signed in, the hub lists what an admin gave this one account, so no cache
	// may keep it (as listenerPage sets for /listening).
	setHeaders({ 'cache-control': 'private, no-store' });
	return { listener: { email: listener.email, given: await loadListenerGiven(listener.id) } };
};

export const actions = signInActions(GAZER_PATH);
