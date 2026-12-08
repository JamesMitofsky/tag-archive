import { redirect } from '@sveltejs/kit';
import { auth } from '#lib/server/auth.ts';
import { countPendingReview } from '#lib/server/db/queries.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	// Settings holds only admin tools. Contributors and listeners sign out from
	// the hub instead, so send anyone else back there.
	const account = locals.user;
	if (account?.role !== 'admin') throw redirect(303, '/keeper');

	// The review queue's pending total, for the Review link's badge.
	const pending = await countPendingReview();
	const pendingTotal =
		pending.artefacts + pending.events + pending.series + pending.images + pending.albums;

	return {
		user: { email: account.email, role: account.role },
		pendingTotal
	};
};

export const actions: Actions = {
	signOut: async ({ request }) => {
		await auth.api.signOut({ headers: request.headers });
		throw redirect(303, '/keeper');
	}
};
