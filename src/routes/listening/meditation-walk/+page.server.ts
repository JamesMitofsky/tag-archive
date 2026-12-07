import { redirect } from '@sveltejs/kit';
import { listenerPaths } from '#lib/listening.ts';
import { playerTracks } from '#lib/meditationWalk.ts';
import { grantFiles } from '#lib/server/access.ts';
import { listenerPage } from '#lib/server/listenerPage.ts';
import { listenerAccess } from '#lib/server/listeners.ts';
import type { PageServerLoad } from './$types';

// The garden meditation, for a listener an admin gave it to (see #lib/roles).
// Its chapters are files of the deployment, behind the middleware, so each is
// signed for them (see #lib/access/fileGrant). Without the walk, back to
// whatever they do have.
export const load: PageServerLoad = async (event) => {
	const userId = listenerPage(event, '/meditation-walk');
	const access = await listenerAccess(userId);
	if (!access.walk) throw redirect(303, listenerPaths.artefacts);

	const urls = await grantFiles(playerTracks.map((t) => t.url));
	const tracks = playerTracks.map((t, i) => ({ ...t, url: urls[i] }));
	return { tracks, access };
};
