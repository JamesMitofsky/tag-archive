import { redirect } from '@sveltejs/kit';
import { listenerPaths } from '#lib/listening.ts';
import { listenerPage } from '#lib/server/listenerPage.ts';
import { listenerAccess, loadListenerAlbums } from '#lib/server/listeners.ts';
import type { PageServerLoad } from './$types';

// The albums an admin gave a listener's account (see #lib/roles), as /albums
// draws the archive's. Their tracks are bucket URLs, public already, so they
// need no file grant.
export const load: PageServerLoad = async (event) => {
	const userId = listenerPage(event, '/albums');
	const [albums, access] = await Promise.all([loadListenerAlbums(userId), listenerAccess(userId)]);
	if (albums.length === 0) throw redirect(303, listenerPaths.artefacts);
	return { albums, access };
};
