<script lang="ts">
	import { enhance } from '$app/forms';
	import BackButton from '#lib/components/BackButton.svelte';
	import FieldError from '#lib/components/FieldError.svelte';
	import UnsavedChangesGuard from '#lib/components/UnsavedChangesGuard.svelte';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { UnsavedChanges } from '#lib/unsavedChanges.svelte.ts';
	import CircleNotchIcon from 'phosphor-svelte/lib/CircleNotchIcon';
	import PencilSimpleIcon from 'phosphor-svelte/lib/PencilSimpleIcon';
	import type { ActionData, PageData } from './$types';

	// The code comes from the database through the load, rendered there: see
	// #lib/server/keeperCode.
	let { data, form }: { data: PageData; form: ActionData } = $props();

	// A refused save comes back with the text it sent, so the editor reopens
	// on it, with or without JavaScript.
	const refused = $derived(form && 'error' in form ? form : null);
	// svelte-ignore state_referenced_locally
	let editing = $state(!!refused);
	$effect.pre(() => {
		if (refused) editing = true;
	});

	let saving = $state(false);
	const unsaved = new UnsavedChanges();

	function cancel() {
		if (unsaved.changed && !confirm('Discard your changes to the code?')) return;
		editing = false;
	}

	const lastEdited = $derived(
		data.code &&
			data.code.updatedAt.toLocaleDateString('en-US', {
				month: 'long',
				day: 'numeric',
				year: 'numeric',
				timeZone: 'UTC'
			})
	);

	// Ink button, same graphite tone as the landing handwriting.
	const inkButton = 'bg-[#14120f] text-white transition hover:bg-[#33302a]';
	const quietButton =
		'border border-white/40 bg-white/25 text-gray-700 shadow-sm backdrop-blur-md transition hover:bg-white/40 hover:text-gray-900';
</script>

<svelte:head>
	<title>The Cloud Keeper’s Code</title>
</svelte:head>

<main class="relative min-h-dvh overflow-x-hidden px-4 py-8 sm:py-12">
	<UnsavedChangesGuard {unsaved} />
	<div class="relative z-10 mx-auto w-full max-w-2xl">
		<header class="mb-6 flex items-center justify-between gap-4">
			<BackButton />
			{#if data.code && !editing}
				<button
					type="button"
					onclick={() => (editing = true)}
					class="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm {quietButton}"
				>
					<PencilSimpleIcon size={16} />
					Edit
				</button>
			{/if}
		</header>

		{#if editing}
			<form
				method="POST"
				action="?/save"
				class="rounded-sm bg-white/95 p-6 text-gray-900 shadow-xl ring-1 ring-black/5 sm:p-8"
				{@attach unsaved.form}
				use:enhance={unsaved.enhance(() => {
					saving = true;
					return async ({ result, update }) => {
						await update();
						saving = false;
						if (result.type === 'success') editing = false;
					};
				})}
			>
				<label for="markdown" class="block text-sm font-medium text-gray-700">
					The Cloud Keeper’s Code
				</label>
				<p class="mt-0.5 text-sm text-gray-500">
					Written in Markdown. Only admins can read or change it.
				</p>
				<Textarea
					id="markdown"
					name="markdown"
					rows={24}
					maxlength={data.maxLength}
					value={refused?.markdown ?? data.code?.markdown ?? ''}
					class="mt-3 font-mono text-sm leading-relaxed"
				/>
				<FieldError message={refused?.error} />
				<div class="mt-5 flex justify-end gap-3">
					<button
						type="button"
						onclick={cancel}
						class="rounded-sm px-4 py-2 text-sm font-medium text-gray-600 transition hover:bg-gray-100 hover:text-gray-900"
					>
						Cancel
					</button>
					<button
						type="submit"
						disabled={saving}
						aria-busy={saving}
						class="inline-flex items-center gap-2 rounded-sm px-4 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 {inkButton}"
					>
						{#if saving}
							<CircleNotchIcon size={16} class="shrink-0 animate-spin" />
						{/if}
						Save
					</button>
				</div>
			</form>
		{:else if data.code}
			<article
				class="prose prose-sm max-w-none rounded-sm bg-white/95 p-6 text-gray-900 shadow-xl ring-1 ring-black/5 sm:prose-base sm:p-8 prose-headings:tracking-tight prose-headings:text-[#14120f] prose-h1:text-2xl prose-h1:font-semibold prose-h2:mt-10 prose-h2:text-lg prose-h2:font-semibold prose-blockquote:font-normal prose-blockquote:text-gray-600 prose-blockquote:not-italic [&_blockquote_p]:before:content-none [&_blockquote_p]:after:content-none"
			>
				<!-- eslint-disable-next-line svelte/no-at-html-tags -- rendered on the server, which shows raw HTML as text and keeps only safe links (#lib/server/keeperCode) -->
				{@html data.code.html}
			</article>
			<p class="mt-3 text-right text-xs text-gray-600">
				Last edited {lastEdited}{data.code.updatedBy ? ` by ${data.code.updatedBy}` : ''}
			</p>
		{:else}
			<section
				class="rounded-sm bg-white/95 p-6 text-gray-900 shadow-xl ring-1 ring-black/5 sm:p-8"
			>
				<h1 class="text-2xl font-semibold tracking-tight text-[#14120f]">
					The Cloud Keeper’s Code
				</h1>
				<p class="mt-2 text-sm text-gray-600">The code hasn’t been written yet.</p>
				<button
					type="button"
					onclick={() => (editing = true)}
					class="mt-5 inline-flex items-center gap-2 rounded-sm px-4 py-2 text-sm font-medium {inkButton}"
				>
					<PencilSimpleIcon size={16} />
					Write the code
				</button>
			</section>
		{/if}
	</div>
</main>
