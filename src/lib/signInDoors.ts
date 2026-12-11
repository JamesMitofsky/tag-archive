import { GAZER_PATH, KEEPER_PATH } from '#lib/access/paths.ts';

/**
 * The two sign-in pages, each an unlisted door for its own accounts (see
 * #lib/roles): keepers sign in at Cloud Keeper, gazers at Cloud Gazer. Both
 * take the same one-time code (#lib/server/signIn); what differs is who each
 * is for, what it is called in emails, and where a sign-in link lands.
 */
export type SignInDoor = { path: string; name: string };

export const KEEPER_DOOR: SignInDoor = { path: KEEPER_PATH, name: 'Cloud Keeper' };
export const GAZER_DOOR: SignInDoor = { path: GAZER_PATH, name: 'Cloud Gazer' };

/**
 * The door an account with this role signs in at: a gazer's (the `listener`
 * role) at Cloud Gazer, anyone else's at Cloud Keeper. A missing or unknown
 * role falls to the keeper's door, which turns a non-keeper away anyway.
 */
export function signInDoorFor(role: string | null | undefined): SignInDoor {
	return role === 'listener' ? GAZER_DOOR : KEEPER_DOOR;
}
