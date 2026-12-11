/**
 * The sign-in and account-creation flows, run against the real better-auth
 * config and a migrated SQLite database. These are the calls the sign-in pages
 * make (#lib/server/signIn, and src/routes/keeper/settings/create-user), so a
 * better-auth upgrade that changes their behavior fails here first: OTP sign-in
 * (to an existing account only: it never makes one), an admin creating a
 * keeper with the app's own `contributor` role, and the
 * account-created magic link. Also the 30-second wait between sign-in codes
 * (#lib/server/otpResendCooldown) and the access pass going at sign-out
 * (#lib/server/closePassOnSignOut), which ride on better-auth's hook pipeline.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';

await vi.hoisted(async () => {
	const { useTestDatabaseUrl } = await import('#lib/server/db/testing.ts');
	useTestDatabaseUrl();
	process.env.ORIGIN = 'http://localhost:5173';
	process.env.BETTER_AUTH_SECRET = 'test-secret-that-is-long-enough-for-better-auth-0123456789';
});

// SvelteKit fills $app/env/private when the Vite config loads, before this file sets
// the variables, so the spec hands the module the live process.env instead.
vi.mock('$app/env/private', async () => (await import('#lib/testing/env.ts')).privateEnv());

// The emails' contents are someone else's test; capture what would be sent.
// `doors` keeps the sign-in page each email was named for (#lib/signInDoors).
const sent = vi.hoisted(() => ({
	otps: new Map<string, string>(),
	links: new Map<string, string>(),
	doors: new Map<string, string>()
}));
type Door = { name: string };
vi.mock('#lib/server/email.ts', () => ({
	sendOtpEmail: async (email: string, otp: string, door: Door) => {
		sent.otps.set(email, otp);
		sent.doors.set(email, door.name);
	},
	sendAccountCreatedEmail: async (email: string, url: string, door: Door) => {
		sent.links.set(email, url);
		sent.doors.set(email, door.name);
	}
}));

// sveltekitCookies writes the session cookie onto the current request event.
// Outside a server there is none, so stand in one that keeps a cookie jar, and
// drops a cookie written with `maxAge: 0` as a browser would. `written` keeps
// the last write of each cookie, attributes and all.
type CookieWrite = { value: string; path?: string; maxAge?: number };
const { jar, written } = vi.hoisted(() => ({
	jar: new Map<string, string>(),
	written: new Map<string, CookieWrite>()
}));
vi.mock('$app/server', () => ({
	getRequestEvent: () => ({
		cookies: {
			set: (name: string, value: string, options: Omit<CookieWrite, 'value'> = {}) => {
				written.set(name, { value, ...options });
				if (options.maxAge === 0) jar.delete(name);
				else jar.set(name, value);
			}
		}
	})
}));

const { migrateTestDatabase } = await import('#lib/server/db/testing.ts');
const { db } = await import('#lib/server/db/index.ts');
const { user } = await import('#lib/server/db/auth.schema.ts');
const { auth } = await import('#lib/server/auth.ts');
const { cooldownRetryAfter } = await import('#lib/server/otpResendCooldown.ts');
const { mintPass, PASS_COOKIE } = await import('#lib/access/pass.ts');

beforeAll(migrateTestDatabase);

const ORIGIN = 'http://localhost:5173';

/** Request headers carrying whatever session cookie the last sign-in set. */
function signedInHeaders(): Headers {
	const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
	return new Headers({ cookie, origin: ORIGIN });
}

/**
 * The account `email` signs in to, as an admin would have made it: email-code
 * sign-in never creates one (`disableSignUp` in #lib/server/auth).
 */
async function accountFor(email: string) {
	const address = email.toLowerCase();
	await db
		.insert(user)
		.values({ id: address, name: address, email: address, role: 'contributor' })
		.onConflictDoNothing();
}

async function signInWithOtp(email: string) {
	await accountFor(email);
	jar.clear();
	await auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } });
	const otp = sent.otps.get(email);
	expect(otp).toMatch(/^\d{6}$/);
	await auth.api.signInEmailOTP({
		body: { email, otp: otp! },
		headers: new Headers({ origin: ORIGIN })
	});
	return auth.api.getSession({ headers: signedInHeaders() });
}

describe('auth flows', () => {
	it('signs a keeper in with an emailed one-time code', async () => {
		const session = await signInWithOtp('keeper@example.com');
		expect(session?.user.email).toBe('keeper@example.com');
		expect(session?.user.role).toBe('contributor');
	});

	it('rejects a wrong one-time code', async () => {
		await accountFor('wrong@example.com');
		await auth.api.sendVerificationOTP({ body: { email: 'wrong@example.com', type: 'sign-in' } });
		await expect(
			auth.api.signInEmailOTP({
				body: { email: 'wrong@example.com', otp: '000000' },
				headers: new Headers({ origin: ORIGIN })
			})
		).rejects.toThrow();
	});

	it('never makes an account for an address without one', async () => {
		const res = await auth.api.sendVerificationOTP({
			body: { email: 'stranger@example.com', type: 'sign-in' }
		});
		// Answered as for a real account, so the form can't tell which emails have one.
		expect(res).toMatchObject({ success: true });
		expect(sent.otps.has('stranger@example.com')).toBe(false);
		await expect(
			auth.api.signInEmailOTP({
				body: { email: 'stranger@example.com', otp: '123456' },
				headers: new Headers({ origin: ORIGIN })
			})
		).rejects.toThrow();
		expect(await db.select().from(user).where(eq(user.email, 'stranger@example.com'))).toEqual([]);
	});

	it('lets an admin create a contributor and emails them a sign-in link', async () => {
		await signInWithOtp('admin@example.com');
		await db.update(user).set({ role: 'admin' }).where(eq(user.email, 'admin@example.com'));
		// Sign in again so the cookie cache carries the new role.
		await signInWithOtp('admin@example.com');
		const headers = signedInHeaders();

		const created = await auth.api.createUser({
			body: { name: 'New Keeper', email: 'new@example.com', role: 'contributor' as 'admin' },
			headers
		});
		expect(created.user.role).toBe('contributor');

		await auth.api.signInMagicLink({
			body: { email: 'new@example.com', callbackURL: '/keeper', errorCallbackURL: '/keeper' },
			headers
		});
		expect(sent.links.get('new@example.com')).toContain('/magic-link/verify?token=');
	});

	it('names each account’s own door in its emails', async () => {
		await signInWithOtp('keeper@example.com');
		expect(sent.doors.get('keeper@example.com')).toBe('Cloud Keeper');

		// An admin of its own, so the test stands without the one above.
		await signInWithOtp('door-admin@example.com');
		await db.update(user).set({ role: 'admin' }).where(eq(user.email, 'door-admin@example.com'));
		await signInWithOtp('door-admin@example.com');
		const created = await auth.api.createUser({
			body: { name: 'Far Friend', email: 'friend@example.com', role: 'listener' as 'admin' },
			headers: signedInHeaders()
		});
		expect(created.user.role).toBe('listener');
		await auth.api.signInMagicLink({
			body: { email: 'friend@example.com', callbackURL: '/gazer', errorCallbackURL: '/gazer' },
			headers: signedInHeaders()
		});
		expect(sent.doors.get('friend@example.com')).toBe('Cloud Gazer');

		sent.doors.delete('friend@example.com');
		await auth.api.sendVerificationOTP({ body: { email: 'friend@example.com', type: 'sign-in' } });
		expect(sent.doors.get('friend@example.com')).toBe('Cloud Gazer');
	});

	it('refuses account creation to a contributor', async () => {
		await signInWithOtp('plain@example.com');
		await expect(
			auth.api.createUser({
				body: { name: 'Nope', email: 'nope@example.com', role: 'contributor' as 'admin' },
				headers: signedInHeaders()
			})
		).rejects.toThrow();
	});
});

describe('signing out', () => {
	/** Sign in, and hold the pass a session is handed (#lib/server/access). */
	async function signedInWithPass(email: string) {
		await signInWithOtp(email);
		const { token } = await mintPass(process.env.BETTER_AUTH_SECRET!, 'k');
		jar.set(PASS_COOKIE, token);
		written.clear();
	}

	it('takes the access pass away along with the session', async () => {
		await signedInWithPass('leaving@example.com');
		await auth.api.signOut({ headers: signedInHeaders() });

		expect(written.get(PASS_COOKIE)).toMatchObject({ value: '', path: '/', maxAge: 0 });
		expect(jar.has(PASS_COOKIE)).toBe(false);
		expect(await auth.api.getSession({ headers: signedInHeaders() })).toBeNull();
	});

	it('takes it away over the public endpoint too, not only the server call', async () => {
		await signedInWithPass('leaving-http@example.com');
		const res = await auth.handler(
			new Request(`${ORIGIN}/api/auth/sign-out`, {
				method: 'POST',
				headers: { cookie: signedInHeaders().get('cookie')!, origin: ORIGIN }
			})
		);

		expect(res.status).toBe(200);
		const expiry = res.headers.getSetCookie().find((c) => c.startsWith(`${PASS_COOKIE}=`));
		expect(expiry).toMatch(new RegExp(`^${PASS_COOKIE}=;`));
		expect(expiry).toMatch(/Max-Age=0/i);
		expect(expiry).toMatch(/Path=\//i);
	});
});

describe('the wait between sign-in codes', () => {
	const send = async (email: string) => {
		await accountFor(email);
		return auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } });
	};
	const signIn = (email: string, otp: string) =>
		auth.api.signInEmailOTP({ body: { email, otp }, headers: new Headers({ origin: ORIGIN }) });
	/** The cooldown's seconds left if `promise` was refused by it, else null. */
	const refusal = (promise: Promise<unknown>) => promise.then(() => null, cooldownRetryAfter);

	// Only the clock is faked, so the database driver's own timers run as normal.
	beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: Date.now() }));
	afterEach(() => vi.useRealTimers());
	const wait = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);

	it('turns away a second code for 30 seconds, without sending it', async () => {
		await send('again@example.com');
		const first = sent.otps.get('again@example.com');

		wait(10);
		expect(await refusal(send('again@example.com'))).toBe(20);
		expect(sent.otps.get('again@example.com')).toBe(first);

		wait(21);
		await send('again@example.com');
		const second = sent.otps.get('again@example.com');
		expect(second).toMatch(/^\d{6}$/);
		expect(second).not.toBe(first);
		// The new code replaces the old one.
		if (first !== second) await expect(signIn('again@example.com', first!)).rejects.toThrow();
		expect((await signIn('again@example.com', second!)).user.email).toBe('again@example.com');
	});

	it('keeps each email to its own wait', async () => {
		await send('one@example.com');
		await expect(send('two@example.com')).resolves.toBeTruthy();
		expect(await refusal(send('ONE@example.com'))).toBe(30);
	});

	it('is not restarted by a wrong guess', async () => {
		await send('typo@example.com');
		wait(25);
		await expect(signIn('typo@example.com', '000000')).rejects.toThrow();
		wait(6);
		expect(await refusal(send('typo@example.com'))).toBeNull();
	});

	it('ends with a successful sign-in', async () => {
		await send('quick@example.com');
		await signIn('quick@example.com', sent.otps.get('quick@example.com')!);
		expect(await refusal(send('quick@example.com'))).toBeNull();
	});

	it('holds over the public endpoint too, not only the server call', async () => {
		await send('http@example.com');
		const res = await auth.handler(
			new Request(`${ORIGIN}/api/auth/email-otp/send-verification-otp`, {
				method: 'POST',
				headers: { 'content-type': 'application/json', origin: ORIGIN },
				body: JSON.stringify({ email: 'http@example.com', type: 'sign-in' })
			})
		);
		expect(res.status).toBe(429);
		expect(res.headers.get('retry-after')).toBe('30');
	});
});
