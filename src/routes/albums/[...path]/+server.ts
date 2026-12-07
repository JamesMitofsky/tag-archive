import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

// Albums moved to /music. Links shared before the rename (/albums and
// /albums/{id}) are sent on for good, query and all; 308 rather than 301 so a
// client keeps the method.
export const GET: RequestHandler = ({ params, url }) => {
	const rest = params.path ? `/${params.path}` : '';
	throw redirect(308, `/music${rest}${url.search}`);
};
