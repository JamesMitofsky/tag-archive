import { dev } from '$app/env';
import { error } from '@sveltejs/kit';
import { render } from 'svelte/server';
import OtpEmail from '#lib/server/emails/OtpEmail.svelte';
import AccountCreatedEmail from '#lib/server/emails/AccountCreatedEmail.svelte';
import logoSrc from '#lib/server/emails/wordmark.png?inline';
import { otpEmailSubject, accountCreatedEmailSubject } from '#lib/server/emails/subjects.ts';
import { GAZER_DOOR, KEEPER_DOOR } from '#lib/signInDoors.ts';
import type { PageServerLoad } from './$types';

// Dev-only email gallery: renders every template to HTML so they can be
// previewed in the browser without sending mail. 404s in production builds.
export const load: PageServerLoad = () => {
	if (!dev) throw error(404, 'Not found');

	// Random 6-digit code so the preview reflects real, varied digits each reload.
	const otp = String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');

	// The wordmark as a data URI, since a browser can't resolve the `cid:` a real
	// send uses (the PNG travels there as an inline attachment, see email.ts).
	const previews = [
		// One of each per door: the bodies match, the subjects name the door.
		...[KEEPER_DOOR, GAZER_DOOR].flatMap((door) => [
			{
				label: `OtpEmail — sign-in (${door.name})`,
				subject: otpEmailSubject(otp, door.name),
				html: `<!DOCTYPE html>${render(OtpEmail, { props: { otp, logoSrc } }).body}`
			},
			{
				label: `AccountCreatedEmail (${door.name})`,
				subject: accountCreatedEmailSubject(door.name),
				html: `<!DOCTYPE html>${render(AccountCreatedEmail, { props: { signInUrl: `https://example.com${door.path}`, logoSrc } }).body}`
			}
		])
	];

	return { previews };
};
