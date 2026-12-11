import type { SubmitFunction } from '$app/forms';
import type { BeforeNavigate } from '$app/navigation';
import type { ActionResult } from '$app/forms';
import { page } from 'vitest/browser';
import { beforeEach, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { ComponentProps } from 'svelte';

// Rendered without a running app: keep what the page hands `beforeNavigate`
// and `use:enhance`, so each test can play the part SvelteKit would.
const app = vi.hoisted(() => ({
	beforeNavigate: null as ((nav: BeforeNavigate) => void) | null,
	submit: undefined as SubmitFunction | undefined
}));
vi.mock('$app/navigation', () => ({
	beforeNavigate: (fn: (nav: BeforeNavigate) => void) => {
		app.beforeNavigate = fn;
	},
	goto: vi.fn()
}));
vi.mock('$app/forms', () => ({
	enhance: (_form: HTMLFormElement, submit: SubmitFunction) => {
		app.submit = submit;
		return { destroy() {} };
	}
}));
vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/keeper/settings/create-user') }
}));

const { default: CreateUserPage } = await import('./+page.svelte');
type Props = ComponentProps<typeof CreateUserPage>;

beforeEach(() => {
	app.beforeNavigate = null;
	app.submit = undefined;
});

const data = { roles: ['contributor', 'listener', 'admin'] } as unknown as Props['data'];

/** A client-side navigation to accounts, as the "Back to accounts" link makes. */
function leave() {
	const cancel = vi.fn();
	app.beforeNavigate!({
		shallow: false,
		willUnload: false,
		to: {
			url: new URL('http://localhost/keeper/settings/accounts'),
			params: {},
			route: { id: null }
		},
		cancel
	} as unknown as BeforeNavigate);
	return cancel;
}

/** Submit the form, with the server answering `result` and `update` applying it. */
async function submit(result: ActionResult, update: () => Promise<void>) {
	const form = document.querySelector('form')!;
	const callback = await app.submit!({
		action: new URL('http://localhost/keeper/settings/create-user?/createUser'),
		formData: new FormData(form),
		formElement: form,
		controller: new AbortController(),
		submitter: null,
		cancel: vi.fn()
	});
	if (callback) {
		await callback({
			action: new URL('http://localhost/keeper/settings/create-user?/createUser'),
			formData: new FormData(form),
			formElement: form,
			result,
			update
		});
	}
}

async function fillIn() {
	await page.getByLabelText('Name').fill('Ada');
	await page.getByLabelText('Email').fill('ada@example.org');
}

it('leaves without asking once the account is created', async () => {
	const screen = await render(CreateUserPage, { data, form: null } as unknown as Props);
	await fillIn();

	const created = { created: { name: 'Ada', email: 'ada@example.org', role: 'contributor' } };
	await submit(
		{ type: 'success', status: 200, data: created, location: '/keeper/settings/create-user' },
		async () => {
			await screen.rerender({ data, form: created } as unknown as Props);
		}
	);
	await expect.element(page.getByText('Account created')).toBeInTheDocument();

	expect(leave()).not.toHaveBeenCalled();
	await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
});

it('asks before leaving a filled-in form', async () => {
	await render(CreateUserPage, { data, form: null } as unknown as Props);
	await fillIn();

	expect(leave()).toHaveBeenCalledOnce();
	await expect.element(page.getByRole('dialog')).toBeInTheDocument();
});

it('still asks after the server refuses the account, as nothing was saved', async () => {
	const screen = await render(CreateUserPage, { data, form: null } as unknown as Props);
	await fillIn();

	const refused = {
		name: 'Ada',
		email: 'ada@example.org',
		role: 'contributor',
		errors: { email: ['An account with this email already exists'] }
	};
	await submit(
		{ type: 'failure', status: 400, data: refused, location: '/keeper/settings/create-user' },
		async () => {
			await screen.rerender({ data, form: refused } as unknown as Props);
		}
	);

	expect(leave()).toHaveBeenCalledOnce();
});
