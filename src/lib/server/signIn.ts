import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { APIError } from 'better-auth';
import { auth } from '#lib/server/auth.ts';
import { cooldownRetryAfter } from '#lib/server/otpResendCooldown.ts';
import {
	OTP_RESEND_COOLDOWN_S,
	createEmailSuite,
	createOtpSuite,
	parseEmailForm,
	parseOtpForm
} from '#lib/validation/auth.ts';

/**
 * The form actions behind both sign-in pages, Cloud Keeper and Cloud Gazer (see
 * #lib/signInDoors): ask for a one-time code, enter it, and sign out. The code
 * signs in whichever existing account the email names, at either door. Each
 * page's load then sends an account that belongs at the other door on to it,
 * so these actions need know nothing of roles. `doorPath` is where signing out
 * lands: back on the page it was pressed on.
 */
export function signInActions(doorPath: string) {
	return {
		sendOtp: async ({ request }: RequestEvent) => {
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
				console.error('[sign-in] failed to send OTP', e);
				return fail(500, {
					step: 'email' as const,
					email,
					error: 'Could not send the code. Try again in a moment.'
				});
			}

			return { step: 'otp' as const, email, resendIn: OTP_RESEND_COOLDOWN_S };
		},

		verifyOtp: async ({ request }: RequestEvent) => {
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
				if (!(e instanceof APIError)) console.error('[sign-in] OTP sign-in failed', e);
				return fail(400, { step: 'otp' as const, email, error: message });
			}

			return { step: 'signed-in' as const };
		},

		signOut: async ({ request }: RequestEvent) => {
			await auth.api.signOut({ headers: request.headers });
			throw redirect(303, doorPath);
		}
	};
}
