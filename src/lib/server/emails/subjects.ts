// Single source of truth for email subject lines. Consumed by the send helpers
// in ../email.ts and surfaced in the dev email gallery (routes/dev/emails) so
// the preview matches exactly what recipients see — no duplicated strings.
// `door` names the sign-in page the account belongs at (#lib/signInDoors):
// Cloud Keeper for a keeper, Cloud Gazer for a gazer.

export const otpEmailSubject = (otp: string, door: string): string =>
	`${otp} is your ${door} sign-in code`;

export const accountCreatedEmailSubject = (door: string): string => `Your ${door} account is ready`;
