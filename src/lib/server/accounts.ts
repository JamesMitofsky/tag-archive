import { asc, eq, is, sql } from 'drizzle-orm';
import { getTableConfig, SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { Role } from '#lib/roles.ts';
import { client, db } from './db';
import * as schema from './db/schema';

const { user } = schema;

/**
 * Accounts as admins manage them at Admin → Accounts. Read and written
 * straight from better-auth's `user` table: the admin plugin stores the role
 * there as plain text, and the page's own guard is the permission check (as
 * for unlock keys), so going through the plugin's endpoints would add nothing.
 */

export type AccountRow = {
	id: string;
	name: string;
	email: string;
	role: string | null;
	createdAt: Date;
};

/** Every account, by name (case-insensitive), then email. */
export function listAccounts(): Promise<AccountRow[]> {
	return db
		.select({
			id: user.id,
			name: user.name,
			email: user.email,
			role: user.role,
			createdAt: user.createdAt
		})
		.from(user)
		.orderBy(asc(sql`lower(${user.name})`), asc(user.email));
}

/**
 * Set account `id`'s role, as admin `actorId`. Refuses the admin's own account
 * (`self`): an admin who demoted themselves could lock the archive out of its
 * only admin, and refusing the actor's own row is what guarantees one remains.
 *
 * The change reaches someone already signed in on their next request after
 * better-auth's session cookie cache lapses (`cookieCache.maxAge` in
 * #lib/server/auth, five minutes): until then their cached session still
 * carries the old role.
 */
export async function setAccountRole(
	actorId: string,
	id: string,
	role: Role
): Promise<'updated' | 'self' | 'missing'> {
	if (id === actorId) return 'self';
	const rows = await db
		.update(user)
		.set({ role })
		.where(eq(user.id, id))
		.returning({ id: user.id });
	return rows.length ? 'updated' : 'missing';
}

/**
 * Every column that points at `user.id` without going with the account: the
 * `created_by`/`updated_by` audit columns, which carry no ON DELETE action.
 * SQLite enforces foreign keys here, so the account can't be deleted while
 * any of them still names it. Read from the schema rather than listed by hand,
 * so a table added later is covered without anyone remembering this file.
 * Columns that cascade (sessions, sign-in accounts, a listener's grants) or
 * already null themselves are left to the database.
 */
const attributionColumns = (Object.values(schema) as unknown[])
	.filter((value): value is SQLiteTable => is(value, SQLiteTable))
	.flatMap((table) => {
		const config = getTableConfig(table);
		return config.foreignKeys.flatMap((fk) => {
			const ref = fk.reference();
			if (ref.foreignTable !== user) return [];
			if (fk.onDelete === 'cascade' || fk.onDelete === 'set null') return [];
			return ref.columns.map((column) => ({ table: config.name, column: column.name }));
		});
	});

/**
 * Delete account `id`, as admin `actorId`, answering with the name and email
 * it had so the page can say who went. Refuses the admin's own account
 * (`self`), for the same reason `setAccountRole` does: the actor remains, so
 * the archive always keeps an admin.
 *
 * What the account made stays in the archive. Its name comes off those rows
 * (`created_by`/`updated_by` go to null, which the schema reads as "no
 * attributed actor"), and everything else that is the account's own goes with
 * it: sessions, sign-in accounts and a listener's grants cascade. All of it is
 * one atomic batch, so a failure leaves the account and its rows as they were.
 *
 * Nulling attribution is plain SQL on purpose: a Drizzle update would fire the
 * `updated_at` `$onUpdate`, marking every row the account ever touched as just
 * edited and moving the version that concurrent edits check against.
 *
 * Someone signed in when their account is deleted keeps a cached session for
 * up to five minutes (`cookieCache.maxAge` in #lib/server/auth). Any write
 * they try in that window fails on the foreign key to their deleted account,
 * and email-code sign-in can't recreate it (`disableSignUp` there).
 */
export async function deleteAccount(
	actorId: string,
	id: string
): Promise<{ name: string; email: string } | 'self' | 'missing'> {
	if (id === actorId) return 'self';
	const results = await client.batch(
		[
			...attributionColumns.map(({ table, column }) => ({
				sql: `UPDATE "${table}" SET "${column}" = NULL WHERE "${column}" = ?`,
				args: [id]
			})),
			{ sql: 'DELETE FROM "user" WHERE "id" = ? RETURNING "name", "email"', args: [id] }
		],
		'write'
	);
	const deleted = results.at(-1)?.rows[0];
	if (!deleted) return 'missing';
	return { name: String(deleted.name), email: String(deleted.email) };
}
