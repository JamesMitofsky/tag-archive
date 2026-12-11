import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/auth.schema.ts';
import { signInDoorFor, type SignInDoor } from '#lib/signInDoors.ts';

/**
 * The door (#lib/signInDoors) the account with this email signs in at, for the
 * emails better-auth sends with nothing but an address to go on: a sign-in
 * code and the account-created link. better-auth stores addresses lowercased,
 * as the sign-in forms send them (#lib/validation/auth). An address with no
 * account, or a lookup that fails, gets the keeper's door: the email is still
 * worth sending, and only its wording is at stake.
 */
export async function signInDoorForEmail(email: string): Promise<SignInDoor> {
	try {
		const row = await db
			.select({ role: user.role })
			.from(user)
			.where(eq(user.email, email.toLowerCase()))
			.get();
		return signInDoorFor(row?.role);
	} catch (e) {
		console.error('[sign-in] could not look up the account’s door', e);
		return signInDoorFor(null);
	}
}
