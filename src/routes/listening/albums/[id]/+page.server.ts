import { redirect } from '@sveltejs/kit';
import { listenerPaths } from '#lib/listening.ts';
import { listenerPage } from '#lib/server/listenerPage.ts';
import { listenerAccess, loadListenerAlbums } from '#lib/server/listeners.ts';
import type { PageServerLoad } from './$types';

// One album a listener was given, in its player. One they weren't given (a
// link copied from someone else's, or one an admin has since taken away)
// sends them back to the albums they have.
export const load: PageServerLoad = async (event) => {
	const id = Number(event.params.id);
	const valid = Number.isSafeInteger(id) && id > 0;
	const userId = listenerPage(event, valid ? `/albums/${id}` : '/albums');
	if (!valid) throw redirect(303, listenerPaths.albums);

	const [albums, access] = await Promise.all([loadListenerAlbums(userId), listenerAccess(userId)]);
	const album = albums.find((a) => a.id === id);
	if (!album) throw redirect(303, listenerPaths.albums);
	return { album, access };
};
