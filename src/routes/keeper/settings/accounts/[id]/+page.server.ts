import { error, fail, redirect } from '@sveltejs/kit';
import {
	getAccount,
	hasListenerWalk,
	listAlbumChoices,
	listArtefactChoices,
	setListenerAccess
} from '#lib/server/listeners.ts';
import type { Actions, PageServerLoad } from './$types';

// What a listener's account may view (see #lib/roles): admins tick its
// artefacts, albums and the meditation walk here, from the account's row at
// Settings → Accounts.

function requireAdmin(locals: App.Locals): string {
	// Re-checked on the action as well as the load: load guards don't protect POSTs.
	if (!locals.user) throw redirect(303, '/keeper');
	if (locals.user.role !== 'admin') throw redirect(303, '/keeper/settings');
	return locals.user.id;
}

const ids = (fd: FormData, name: string) =>
	fd
		.getAll(name)
		.map((value) => Number(value))
		.filter((id) => Number.isSafeInteger(id) && id > 0);

export const load: PageServerLoad = async ({ locals, params }) => {
	requireAdmin(locals);
	const account = await getAccount(params.id);
	if (!account) throw error(404, 'That account no longer exists');
	const isListener = account.role === 'listener';
	const [choices, albums, walk] = isListener
		? await Promise.all([
				listArtefactChoices(account.id),
				listAlbumChoices(account.id),
				hasListenerWalk(account.id)
			])
		: [[], [], false];
	return {
		account: { id: account.id, name: account.name, email: account.email, role: account.role },
		isListener,
		choices,
		albums,
		walk
	};
};

export const actions: Actions = {
	save: async ({ request, locals, params }) => {
		const actorId = requireAdmin(locals);
		const fd = await request.formData();
		// The form always sends all three, so leaving one unticked takes it away.
		const outcome = await setListenerAccess(actorId, params.id, {
			artefactIds: ids(fd, 'artefact'),
			albumIds: ids(fd, 'album'),
			walk: fd.get('walk') === 'on'
		});
		if (outcome === 'missing') return fail(404, { error: 'That account no longer exists' });
		if (outcome === 'not-listener') {
			return fail(400, { error: 'Only a listener’s access is chosen here' });
		}
		return { saved: true };
	}
};
