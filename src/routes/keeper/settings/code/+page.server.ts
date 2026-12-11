import { redirect } from '@sveltejs/kit';
import { KEEPER_CODE } from '#lib/server/keeperCode.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	// Admins only, like the rest of settings. hooks.server.ts has already sent
	// anyone signed out, and every listener, to sign-in; this sends contributors
	// back to the hub. The code's text is handed over only past this line (see
	// #lib/server/keeperCode).
	if (locals.user?.role !== 'admin') throw redirect(303, '/keeper');
	return { code: KEEPER_CODE };
};
