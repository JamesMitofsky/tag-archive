/**
 * The documents on the unlisted `/documents` page: a handful of pages floating
 * in the same sky as the archive's own (see #lib/components/CardCloud), each a
 * plain list of links and images in the order written here.
 *
 * Static on purpose. Nothing here touches the database, so adding, removing or
 * reordering a document is an edit to `DOCUMENTS` below and a deploy. The cloud
 * handles any number of them: it floats as many as the screen has room for,
 * stacks them into a scrolling grid on a phone, and the search box finds the
 * rest.
 */

/** A link on a document. A full `https://` URL opens in a new tab; a path stays in the archive. */
export interface DocumentLink {
	kind: 'link';
	href: string;
	label: string;
}

/**
 * An image on a document: a file in `static/` (by its path) or a full URL.
 * Give `width` and `height` when known, so the page holds its space while the
 * image loads instead of jumping.
 */
export interface DocumentImage {
	kind: 'image';
	src: string;
	alt: string;
	width?: number;
	height?: number;
}

export type DocumentEntry = DocumentLink | DocumentImage;

/** One document as written below: a title, then its entries in reading order. */
export interface DocumentSource {
	title: string;
	entries: DocumentEntry[];
}

/** A document as the cloud gets it. The cloud keys its cards by a numeric id. */
export interface FloatingDocument extends DocumentSource {
	id: number;
}

/** What the page is called, in its tab. */
export const DOCUMENTS_TITLE = 'Documents';

/**
 * The documents, in no particular order: the cloud shuffles them on every
 * visit. Sample content, to be replaced with the real list.
 */
const SOURCES: DocumentSource[] = [
	{
		title: 'Around the archive',
		entries: [
			{ kind: 'link', href: '/', label: 'Artefacts' },
			{ kind: 'link', href: '/events', label: 'Events' },
			{ kind: 'link', href: '/images', label: 'Images' },
			{ kind: 'link', href: '/music', label: 'Music' }
		]
	},
	{
		title: 'About the Order of Good Death',
		entries: [
			{
				kind: 'image',
				src: '/artefacts/About the Order of Good Death_page_1.webp',
				alt: 'About the Order of Good Death, page 1',
				width: 1167,
				height: 1650
			},
			{
				kind: 'image',
				src: '/artefacts/About the Order of Good Death_page_2.webp',
				alt: 'About the Order of Good Death, page 2',
				width: 1275,
				height: 1571
			},
			{ kind: 'link', href: 'https://www.ustreetcommunity.org', label: 'ustreetcommunity.org' }
		]
	},
	{
		title: 'Attention Sphere launch zine',
		entries: [
			{
				kind: 'image',
				src: '/artefacts/Attention Sphere launch zine_page_1.webp',
				alt: 'Attention Sphere launch zine, page 1',
				width: 1650,
				height: 1275
			},
			{ kind: 'link', href: '/events', label: 'Find its launch among the events' },
			{
				kind: 'image',
				src: '/artefacts/Attention Sphere launch zine_page_2.webp',
				alt: 'Attention Sphere launch zine, page 2',
				width: 1650,
				height: 1275
			}
		]
	}
];

/** The documents with their ids: position in the list, from 1. */
export const DOCUMENTS: FloatingDocument[] = SOURCES.map((doc, i) => ({ id: i + 1, ...doc }));

/** Whether a link leaves the archive, and so opens in a new tab. */
export function isExternal(href: string): boolean {
	return /^https?:\/\//i.test(href);
}
