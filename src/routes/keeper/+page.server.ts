import { redirect } from '@sveltejs/kit';
import { GAZER_PATH, KEEPER_PATH } from '#lib/access/paths.ts';
import { signInActions } from '#lib/server/signIn.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, setHeaders }) => {
	// The keeper page is the sign-in gateway + hub; the archive lists live on the
	// artefacts/events/series sub-routes.
	// Settings holds only admin tools, so only an admin gets the cog to it; every
	// other signed-in account gets a sign-out button in its place (?/signOut).
	// A gazer (the `listener` role, see #lib/roles) is signed in but no keeper,
	// so they are sent on to their own door, whose hub lists what they were
	// given. That covers one who signed in here too: the sign-in's reload of
	// this load sends them on.
	if (locals.listener) throw redirect(303, GAZER_PATH);
	// Unlisted: open to everyone (see #lib/access/gate) but linked from nowhere,
	// and kept out of search engines in the header as well as the page's meta.
	setHeaders({ 'x-robots-tag': 'noindex' });
	return {
		user: locals.user ? { email: locals.user.email, role: locals.user.role } : null
	};
};

export const actions = signInActions(KEEPER_PATH);
