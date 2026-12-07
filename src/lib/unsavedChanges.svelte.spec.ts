import { afterEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import type { ActionResult } from '$app/forms';
import { UnsavedChanges } from './unsavedChanges.svelte.ts';

const mounted: HTMLFormElement[] = [];

afterEach(() => {
	for (const form of mounted.splice(0)) form.remove();
});

/** A form with one text field, attached to `unsaved` as `{@attach}` would. */
async function mount(unsaved: UnsavedChanges, value = '') {
	const form = document.createElement('form');
	form.innerHTML = `<input name="name" value="${value}" />`;
	document.body.append(form);
	mounted.push(form);
	const detach = unsaved.form(form) as () => void;
	await tick();
	const field = form.querySelector('input')!;
	return { form, field, detach };
}

type Callback = Exclude<Awaited<ReturnType<ReturnType<UnsavedChanges['enhance']>>>, void>;

/**
 * Submit `form` through `unsaved.enhance(submit)` as SvelteKit's `enhance`
 * would, answering with `result`. Returns undefined when the submit canceled.
 */
async function submit(
	unsaved: UnsavedChanges,
	form: HTMLFormElement,
	result: ActionResult,
	submitFn: Parameters<UnsavedChanges['enhance']>[0] = () => {},
	update: () => Promise<void> = async () => {}
) {
	const cancel = vi.fn();
	const callback = (await unsaved.enhance(submitFn)({
		action: new URL('http://localhost/?/save'),
		formData: new FormData(form),
		formElement: form,
		controller: new AbortController(),
		submitter: null,
		cancel
	})) as Callback | undefined;
	if (!callback) return { canceled: cancel.mock.calls.length > 0 };
	await callback({
		action: new URL('http://localhost/?/save'),
		formData: new FormData(form),
		formElement: form,
		result,
		update
	});
	return { canceled: false };
}

describe('UnsavedChanges', () => {
	it('counts an edit until the field goes back to what it was', async () => {
		const unsaved = new UnsavedChanges();
		const { field } = await mount(unsaved, 'Ada');
		expect(unsaved.changed).toBe(false);

		field.value = 'Ada Lovelace';
		expect(unsaved.changed).toBe(true);

		field.value = 'Ada';
		expect(unsaved.changed).toBe(false);
	});

	it('stops counting a form once it unmounts, as its edits went with it', async () => {
		// The new-account page swaps its submitted form for a success message:
		// leaving it afterwards must not warn about the form it no longer shows.
		const unsaved = new UnsavedChanges();
		const { field, detach } = await mount(unsaved);
		field.value = 'Ada';
		await submit(unsaved, field.form!, { type: 'success', status: 200, location: '/' });

		detach();
		expect(unsaved.changed).toBe(false);
	});

	it('baselines a form that mounts afresh, rather than compare it to the last one', async () => {
		const unsaved = new UnsavedChanges();
		const first = await mount(unsaved);
		first.field.value = 'Ada';
		first.detach();

		await mount(unsaved);
		expect(unsaved.changed).toBe(false);
	});

	it('keeps edits unsaved when the submit function cancels', async () => {
		const unsaved = new UnsavedChanges();
		const { form, field } = await mount(unsaved);
		field.value = 'not an email';

		const { canceled } = await submit(
			unsaved,
			form,
			{ type: 'success', status: 200, location: '/' },
			(input) => input.cancel()
		);
		expect(canceled).toBe(true);
		expect(unsaved.changed).toBe(true);
	});

	it('keeps edits unsaved when the server refuses them or never answers', async () => {
		const unsaved = new UnsavedChanges();
		const { form, field } = await mount(unsaved);
		field.value = 'taken@example.org';

		await submit(unsaved, form, { type: 'failure', status: 400, location: '/' });
		expect(unsaved.changed).toBe(true);

		await submit(unsaved, form, { type: 'error', error: { status: 500, message: 'offline' } });
		expect(unsaved.changed).toBe(true);
	});

	it('lets the redirect a save causes through', async () => {
		const unsaved = new UnsavedChanges();
		const { form, field } = await mount(unsaved);
		field.value = 'Ada';

		// `update()` follows the redirect: the guard asks while it does.
		let changedWhileLeaving: boolean | undefined;
		await submit(
			unsaved,
			form,
			{ type: 'redirect', status: 303, location: '/keeper/settings' },
			() => {},
			async () => {
				changedWhileLeaving = unsaved.changed;
			}
		);
		expect(changedWhileLeaving).toBe(false);
	});

	it('takes a reset after a save as the clean state', async () => {
		const unsaved = new UnsavedChanges();
		const { form, field } = await mount(unsaved);
		field.value = 'Ada';

		await submit(
			unsaved,
			form,
			{ type: 'success', status: 200, location: '/' },
			undefined,
			async () => {
				form.reset();
			}
		);
		expect(field.value).toBe('');
		expect(unsaved.changed).toBe(false);
	});

	it('takes what was sent as saved, not edits made while the save was in flight', async () => {
		const unsaved = new UnsavedChanges();
		const { form, field } = await mount(unsaved);
		field.value = 'Ada';

		// The page leaves the fields alone (`update({ reset: false })`), and a
		// keystroke lands after the request went out.
		await submit(unsaved, form, { type: 'success', status: 200, location: '/' }, () => {
			field.value = 'Ada Lovelace';
		});
		expect(unsaved.changed).toBe(true);

		field.value = 'Ada';
		expect(unsaved.changed).toBe(false);
	});
});
