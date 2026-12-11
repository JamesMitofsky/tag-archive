import { BETTER_AUTH_SECRET } from '$app/env/private';
import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { admin, emailOTP, magicLink } from 'better-auth/plugins';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { getRequestEvent } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { siteOrigin } from '#lib/server/origin.ts';
import { otpResendCooldown } from '#lib/server/otpResendCooldown.ts';
import { closePassOnSignOut } from '#lib/server/closePassOnSignOut.ts';
import { signInDoorForEmail } from '#lib/server/signInDoor.ts';

export const auth = betterAuth({
	baseURL: siteOrigin(),
	secret: BETTER_AUTH_SECRET,
	database: drizzleAdapter(db, { provider: 'sqlite' }),
	session: {
		// Read the session from a short-lived signed cookie instead of hitting the
		// DB on every request. Without this, once a session ages past `updateAge`
		// better-auth issues a session-refresh WRITE on each request; if that write
		// transiently fails on the shared libsql HTTP client it deletes the cookie
		// and signs the user out ("disconnected right after doing something"). The
		// cache serves most requests with no DB write, so the refresh path — and its
		// logout-on-failure branch — is hit far less often.
		cookieCache: { enabled: true, maxAge: 300 }
	},
	plugins: [
		emailOTP({
			otpLength: 6,
			expiresIn: 300,
			storeOTP: 'hashed',
			// Accounts are made by an admin (Admin → Create user), never by signing
			// in: without this, a code sent to any address would create a
			// contributor account on use, and an account an admin deleted would come
			// straight back. An unknown address is answered as if a code went out,
			// so the form can't be used to tell which emails have accounts.
			disableSignUp: true,
			sendVerificationOTP: async ({ email, otp }) => {
				// Sign-in is the only OTP flow (passwordless app), so `type` is ignored.
				// Imported lazily so `better-auth generate` can load this config
				// without the Node ESM loader traversing OtpEmail.svelte (which it
				// can't parse — ERR_UNKNOWN_FILE_EXTENSION on ".svelte").
				const { sendOtpEmail } = await import('#lib/server/email.ts');
				return sendOtpEmail(email, otp, await signInDoorForEmail(email));
			}
		}),
		// A sent code holds off another for 30 seconds, by any route in.
		otpResendCooldown(),
		magicLink({
			// One-click sign-in embedded in the account-created email. Long-lived
			// (7 days) so a newly-invited user can act on the email at their leisure;
			// once it lapses the verify endpoint just bounces them to their sign-in
			// page (/keeper, or /gazer for a gazer), where they request a fresh OTP. Hashed at rest to match the OTP flow.
			expiresIn: 60 * 60 * 24 * 7,
			storeToken: 'hashed',
			// The link only ever targets pre-created accounts, so never silently
			// spin up a new user off a stale/forged token.
			disableSignUp: true,
			sendMagicLink: async ({ email, url }) => {
				// Account creation is the only caller of signInMagicLink, so this
				// callback *is* the account-created notification. Lazy import keeps
				// `.svelte` out of the module graph the better-auth CLI traverses.
				const { sendAccountCreatedEmail } = await import('#lib/server/email.ts');
				return sendAccountCreatedEmail(email, url, await signInDoorForEmail(email));
			}
		}),
		admin({ defaultRole: 'contributor', adminRoles: ['admin'] }),
		// Signing out closes the archive on that browser too.
		closePassOnSignOut(),
		sveltekitCookies(getRequestEvent) // make sure this is the last plugin in the array
	]
});
