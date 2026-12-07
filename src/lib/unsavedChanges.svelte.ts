import { tick } from 'svelte';
import type { Attachment } from 'svelte/attachments';
import type { SubmitFunction } from '$app/forms';

/**
 * Whether a form holds edits that haven't been saved, for `UnsavedChangesGuard`.
 *
 * The form's fields are compared against a baseline: what the form showed when
 * it mounted, which is what the server already has (an edit form's loaded
 * values, a create form's empty fields, or values echoed after a refused
 * save). The baseline moves only when the server confirms a save, so:
 *
 * - a submit stopped by client-side validation, refused by the server, or
 *   never answered leaves the edits counted as unsaved;
 * - the redirect a successful save causes is let through, as the values it
 *   sent are now stored;
 * - a form that unmounts (swapped for a success message, say) takes its edits
 *   with it, so it no longer counts at all.
 *
 * Wire it on the `<form>` with both `{@attach unsaved.form}` and
 * `use:enhance={unsaved.enhance(submit)}`, and hand it to the guard.
 */
export class UnsavedChanges {
	#form: HTMLFormElement | null = null;
	#baseline: string | null = null;

	/** Attach to the `<form>`: tracks the element and baselines its fields. */
	form: Attachment<HTMLFormElement> = (el) => {
		this.#form = el;
		this.#baseline = serialize(el);
		// Fields that settle their hidden inputs in an effect of their own have
		// done so by the next tick: baseline again then, before anyone can type.
		void tick().then(() => this.#settle(el, serialize(el)));
		return () => {
			if (this.#form !== el) return;
			this.#form = null;
			this.#baseline = null;
		};
	};

	/** The form's fields differ from what the server has. */
	get changed(): boolean {
		const el = this.#form;
		return el !== null && this.#baseline !== null && serialize(el) !== this.#baseline;
	}

	/**
	 * Wraps the form's submit function to learn how each submit ended, which a
	 * `submit` listener can't: `cancel()` stops the request without a trace on
	 * the event.
	 */
	enhance(submit?: SubmitFunction): SubmitFunction {
		return async (input) => {
			// What is sent, as the form shows it: the submit function may add to
			// `formData` what no field holds.
			const sent = serialize(input.formElement);
			let canceled = false;
			const callback = await submit?.({
				...input,
				cancel: () => {
					canceled = true;
					input.cancel();
				}
			});
			if (canceled) return;

			return async (opts) => {
				const { result, formElement } = opts;
				// Stored, and about to leave for wherever the action sends it:
				// settle first, so that navigation sees nothing to lose.
				if (result.type === 'redirect') this.#settle(formElement, sent);
				const before = serialize(formElement);
				if (callback) await callback(opts);
				else await opts.update();
				if (result.type !== 'success') return;
				await tick();
				// Stored and staying. If the page reset or re-rendered the form, what
				// it shows now is the clean state. If it left the fields alone, what
				// was sent is: edits made while the save was in flight stay unsaved.
				const after = serialize(formElement);
				this.#settle(formElement, after === before ? sent : after);
			};
		};
	}

	#settle(el: HTMLFormElement, baseline: string) {
		if (this.#form === el) this.#baseline = baseline;
	}
}

// Stable, order-preserving serialization of the form's string fields (skips
// File entries so forms with uploads don't throw). Custom fields — DateField,
// TagsField, ComboField — all mirror into hidden inputs, so they're captured.
function serialize(form: HTMLFormElement): string {
	const parts: string[] = [];
	for (const [key, value] of new FormData(form).entries()) {
		if (typeof value === 'string') parts.push(`${key}=${value}`);
	}
	return parts.join('&');
}
