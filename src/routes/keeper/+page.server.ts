import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth';
import { auth } from '#lib/server/auth.ts';
import {
	hasListenerWalk,
	loadListenerAlbums,
	loadListenerArtefacts
} from '#lib/server/listeners.ts';
import { cooldownRetryAfter } from '#lib/server/otpResendCooldown.ts';
import {
	OTP_RESEND_COOLDOWN_S,
	createEmailSuite,
	createOtpSuite,
	parseEmailForm,
	parseOtpForm
} from '#lib/validation/auth.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, setHeaders }) => {
	// The keeper page is the sign-in gateway + hub; the archive lists live on the
	// artefacts/events/series sub-routes.
	// Settings holds only admin tools, so only an admin gets the cog to it; every
	// other signed-in account gets a sign-out button in its place (?/signOut).
	// A listener (see #lib/roles) is signed in but no keeper: the hub lists what
	// an admin gave them instead of the keeper tools, so it is drawn for one
	// account and no cache may keep it (as listenerPage sets for /listening).
	const listener = locals.listener;
	if (listener) setHeaders({ 'cache-control': 'private, no-store' });
	return {
		user: locals.user ? { email: locals.user.email, role: locals.user.role } : null,
		listener: listener ? { email: listener.email, given: await loadGiven(listener.id) } : null
	};
};

/**
 * What listener `userId` was given, as the hub lists it: each artefact and
 * album by name and date, and whether they have the meditation walk. Read from
 * the same queries as the listener's own pages, so it lists exactly what those
 * pages open (vetted artefacts, vetted albums with a track).
 */
async function loadGiven(userId: string) {
	const [artefacts, albums, walk] = await Promise.all([
		loadListenerArtefacts(userId),
		loadListenerAlbums(userId),
		hasListenerWalk(userId)
	]);
	return {
		artefacts: artefacts.map((a) => ({ id: a.id, title: a.artefact, date: a.date })),
		albums: albums.map((a) => ({ id: a.id, title: a.title, artist: a.artist, date: a.date })),
		walk
	};
}

export const actions: Actions = {
	sendOtp: async ({ request }) => {
		const form = await request.formData();
		const { email } = parseEmailForm(form);
		if (!createEmailSuite()({ email }).isValid()) {
			return fail(400, {
				step: 'email' as const,
				error: 'Enter a valid email address',
				errors: { email: ['Enter a valid email address'] }
			});
		}

		// The page counts `resendIn` down on its resend button; the server holds
		// the same line (#lib/server/otpResendCooldown). A send turned away by
		// the cooldown still lands on the code step, because the code sent a
		// moment ago is still good.
		try {
			await auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } });
		} catch (e) {
			const retryAfter = cooldownRetryAfter(e);
			if (retryAfter !== null) {
				return fail(429, {
					step: 'otp' as const,
					email,
					resendIn: retryAfter,
					error: `A code was sent a moment ago. You can ask for another in ${retryAfter} seconds.`
				});
			}
			console.error('[keeper] failed to send OTP', e);
			return fail(500, {
				step: 'email' as const,
				email,
				error: 'Could not send the code. Try again in a moment.'
			});
		}

		return { step: 'otp' as const, email, resendIn: OTP_RESEND_COOLDOWN_S };
	},

	verifyOtp: async ({ request }) => {
		const form = await request.formData();
		const { email } = parseEmailForm(form);
		const { otp } = parseOtpForm(form);
		if (!createEmailSuite()({ email }).isValid()) {
			return fail(400, { step: 'email' as const, error: 'Enter a valid email address' });
		}
		const otpResult = createOtpSuite()({ otp });
		if (!otpResult.isValid()) {
			return fail(400, {
				step: 'otp' as const,
				email,
				error: otpResult.getErrors('otp')[0]
			});
		}

		try {
			// sveltekitCookies (last auth plugin) sets the session cookie on this event.
			await auth.api.signInEmailOTP({
				body: { email, otp },
				headers: request.headers
			});
		} catch (e) {
			const message =
				e instanceof APIError
					? 'That code is wrong or expired. Request a new one.'
					: 'Sign-in failed. Try again.';
			if (!(e instanceof APIError)) console.error('[keeper] OTP sign-in failed', e);
			return fail(400, { step: 'otp' as const, email, error: message });
		}

		return { step: 'signed-in' as const };
	},

	signOut: async ({ request }) => {
		await auth.api.signOut({ headers: request.headers });
		throw redirect(303, '/keeper');
	}
};
