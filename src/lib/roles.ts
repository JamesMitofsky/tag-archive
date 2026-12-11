/**
 * The account roles, in one place for the server and the browser alike.
 *
 * Every signed-in account is handed an access pass (see #lib/server/access), so
 * every one of them opens the archive from anywhere, not only at the Cube. What
 * the role decides is how much of it, and what else the account may do:
 *
 *  - `listener`: only the artefacts an admin chose for the account (the
 *    `listener_artefact` table, chosen at Admin → Accounts), on its own page
 *    (/listening), and nothing else. Their pass is a listener's (`l`), which
 *    opens that page alone (see `passOpens` in #lib/access/gate); tapping the
 *    Cube still opens the whole site to them, as to anyone in the garden. They
 *    are not a keeper: hooks.server.ts never puts them on `locals.user`, so
 *    every keeper check in the app (the keeper area, keeper uploads, keeper
 *    submissions) already turns them away, and they reach only the keeper hub,
 *    to sign out.
 *  - `contributor`: a keeper whose entries land as proposed additions.
 *  - `admin`: a keeper with full access, accounts included.
 *
 * On the site, a `listener` is called a gazer: they sign in at Cloud Gazer
 * (/gazer, see #lib/signInDoors), and every label and message says gazer. The
 * stored value, the code and the pages' paths (/listening) keep `listener`, so
 * that no account row or link has to change with the word.
 *
 * The better-auth admin plugin stores the role as free text (no `roles` map is
 * configured in #lib/server/auth), so this list, not the plugin, is what keeps
 * the column to known values: the forms that set a role validate against it.
 */

export const ROLES = ['contributor', 'listener', 'admin'] as const;
export type Role = (typeof ROLES)[number];

/** The roles that make an account a keeper. An allow-list on purpose: a role
 *  this list does not name, or no role at all, gets no keeper tools. */
const KEEPER_ROLES: readonly string[] = ['contributor', 'admin'] satisfies Role[];

export function isRole(value: unknown): value is Role {
	return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

/** Whether an account with this role is a keeper (see the top of this file). */
export function isKeeperRole(role: string | null | undefined): boolean {
	return !!role && KEEPER_ROLES.includes(role);
}

/** Labels and one-line descriptions for the pages that show or set a role. */
export const ROLE_META: Record<Role, { label: string; blurb: string }> = {
	contributor: { label: 'Contributor', blurb: 'Submits entries as proposed additions.' },
	listener: {
		label: 'Gazer',
		blurb: 'Can view specific, assigned artefacts, albums and the meditation walk from anywhere.'
	},
	admin: { label: 'Admin', blurb: 'Full access: edit, vet, and manage accounts.' }
};

/** A role's label, or the stored value itself for a role this list doesn't know. */
export function roleLabel(role: string | null | undefined): string {
	if (isRole(role)) return ROLE_META[role].label;
	return role || 'No role';
}
