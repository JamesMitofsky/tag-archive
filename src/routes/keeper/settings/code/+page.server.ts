import { fail, redirect } from '@sveltejs/kit';
import { getKeeperCode, MAX_KEEPER_CODE_LENGTH, saveKeeperCode } from '#lib/server/keeperCode.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Admins only, like the rest of settings: hooks.server.ts has already sent
 * anyone signed out, and every listener, to sign-in, and this sends
 * contributors back to the hub. Checked on the action as well as the load,
 * since a load's guard doesn't protect a POST. Returns the admin's account id.
 */
function requireAdmin(locals: App.Locals): string {
	if (locals.user?.role !== 'admin') throw redirect(303, '/keeper');
	return locals.user.id;
}

export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals);
	return { code: await getKeeperCode(), maxLength: MAX_KEEPER_CODE_LENGTH };
};

export const actions: Actions = {
	save: async ({ request, locals }) => {
		const userId = requireAdmin(locals);
		const markdown = (await request.formData()).get('markdown');
		if (typeof markdown !== 'string')
			return fail(400, { markdown: '', error: 'Nothing was sent to save' });
		if (markdown.length > MAX_KEEPER_CODE_LENGTH) {
			return fail(400, {
				markdown,
				error: `Keep it under ${MAX_KEEPER_CODE_LENGTH.toLocaleString('en-US')} characters`
			});
		}
		await saveKeeperCode(markdown, userId);
		return { saved: true };
	}
};
