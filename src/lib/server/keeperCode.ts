import { eq } from 'drizzle-orm';
import { Marked } from 'marked';
import { db } from './db';
import { user } from './db/auth.schema';
import { keeperCode } from './db/schema';

/**
 * The Cloud Keeper's Code (the `keeper_code` table), shown and edited at
 * /keeper/settings/code, for admins alone.
 *
 * The text lives in the database, not the repository, because the repository
 * is public. It reaches a browser only through that page's load, which only an
 * admin passes.
 */

/** Far beyond any code worth reading; only here to refuse a runaway paste. */
export const MAX_KEEPER_CODE_LENGTH = 100_000;

export interface KeeperCode {
	markdown: string;
	html: string;
	updatedAt: Date;
	/** Who last saved it, or null for a write with no account behind it. */
	updatedBy: string | null;
}

const ESCAPES: Record<string, string> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;'
};
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** Web links, mail, and paths on this site; never `javascript:` and the like. */
const safeHref = (href: string) => /^(https?:|mailto:|#|\/(?!\/))/i.test(href.trim());

/**
 * Markdown, rendered once on the server so the page gets finished HTML and the
 * parser never ships to the browser. Raw HTML is shown as the text it is
 * rather than passed through, so a heading like `<Cloud Keeper’s Code/>` reads
 * as written, and nothing typed into the code can run on an admin's screen.
 * For the same reason a link or image keeps its address only when it is a web
 * address, an email address or a path on this site.
 */
const markdown = new Marked({
	gfm: true,
	renderer: {
		html: ({ text }) => escapeHtml(text),
		link(token) {
			return safeHref(token.href) ? false : this.parser.parseInline(token.tokens);
		},
		image: (token) => (safeHref(token.href) ? false : escapeHtml(token.text))
	}
});

export function renderKeeperCode(source: string): string {
	return markdown.parse(source, { async: false });
}

/** Line endings as a browser's textarea submits them, folded to `\n`. */
export function normalizeKeeperCode(source: string): string {
	return source.replace(/\r\n?/g, '\n');
}

/** The code as last saved, rendered; null until an admin first writes it. */
export async function getKeeperCode(): Promise<KeeperCode | null> {
	const [row] = await db
		.select({
			markdown: keeperCode.markdown,
			updatedAt: keeperCode.updatedAt,
			updatedBy: user.name
		})
		.from(keeperCode)
		.leftJoin(user, eq(user.id, keeperCode.updatedBy))
		.where(eq(keeperCode.id, 1));
	if (!row) return null;
	return { ...row, html: renderKeeperCode(row.markdown) };
}

/** Replaces the code with `source`, as written by the account `userId`. */
export async function saveKeeperCode(source: string, userId: string): Promise<void> {
	const text = normalizeKeeperCode(source);
	await db
		.insert(keeperCode)
		.values({ id: 1, markdown: text, createdBy: userId, updatedBy: userId })
		.onConflictDoUpdate({
			target: keeperCode.id,
			set: { markdown: text, updatedBy: userId, updatedAt: new Date() }
		});
}
