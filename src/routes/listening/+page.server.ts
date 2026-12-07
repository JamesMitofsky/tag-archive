import { redirect } from '@sveltejs/kit';
import type { ArtefactCardItem } from '#lib/components/ArtefactCard.svelte';
import { grantFiles } from '#lib/server/access.ts';
import { listenerPaths } from '#lib/listening.ts';
import { listenerPage } from '#lib/server/listenerPage.ts';
import { listenerAccess, loadListenerArtefacts } from '#lib/server/listeners.ts';
import type { PageServerLoad } from './$types';

// A listener's own page (see #lib/roles): the artefacts an admin chose for
// their account. Where they were given none, it sends them on to whatever
// else they were given, so it is always their way into the archive.
export const load: PageServerLoad = async (event) => {
	const userId = listenerPage(event, '/');

	const [rows, access] = await Promise.all([loadListenerArtefacts(userId), listenerAccess(userId)]);
	if (rows.length === 0) {
		if (access.albums > 0) throw redirect(303, listenerPaths.albums);
		if (access.walk) throw redirect(303, listenerPaths.walk);
	}

	const artefacts: ArtefactCardItem[] = await Promise.all(
		rows.map(async (row) => ({
			// What a card draws and nothing more: no storage location, no audit
			// columns naming who entered the artefact.
			id: row.id,
			artefact: row.artefact,
			event: row.event,
			date: row.date,
			description: row.description,
			programArea: row.programArea,
			provenance: row.provenance,
			fileUrls: await grantFiles(row.fileUrls)
		}))
	);
	return { artefacts, access };
};
