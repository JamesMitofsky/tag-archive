<script lang="ts">
	import { beforeNavigate, goto } from '$app/navigation';
	import * as Dialog from '#lib/components/ui/dialog/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import type { UnsavedChanges } from '#lib/unsavedChanges.svelte.ts';

	// Warns before leaving a form with unsaved edits. Whether there are any is
	// `unsaved`'s call (see UnsavedChanges): the form is wired to it, this only
	// asks at navigation time.
	let {
		unsaved,
		enabled = true,
		dirty = false,
		onDiscard,
		title = 'Discard unsaved changes?',
		description = 'You have unsaved changes. If you leave now, they will be lost.'
	}: {
		unsaved?: UnsavedChanges;
		enabled?: boolean;
		/**
		 * Unsaved work the form's fields don't show: photos taken but not yet
		 * added as pages, pages still uploading. Counts as a change on its own.
		 */
		dirty?: boolean;
		/** The user chose to leave and lose the changes. */
		onDiscard?: () => void;
		title?: string;
		description?: string;
	} = $props();

	let confirmedLeave = false;
	let pendingUrl: URL | null = null;
	let showPrompt = $state(false);

	function isDirty(): boolean {
		return enabled && (dirty || (unsaved?.changed ?? false));
	}

	// Client-side (SPA) navigation: cancel, then re-issue once the user confirms.
	beforeNavigate((nav) => {
		// A shallow navigation (goto with `shallow: true`, such as a full-screen
		// view's back-gesture entries) stays on this page, so nothing is lost.
		if (nav.shallow) return;
		if (confirmedLeave || nav.willUnload || !nav.to || !isDirty()) return;
		nav.cancel();
		pendingUrl = nav.to.url;
		showPrompt = true;
	});

	function leave() {
		showPrompt = false;
		confirmedLeave = true;
		onDiscard?.();
		if (pendingUrl) goto(pendingUrl);
	}

	function stay() {
		showPrompt = false;
		pendingUrl = null;
	}

	// Tab close / refresh / external navigation: native browser prompt.
	function handleBeforeUnload(event: BeforeUnloadEvent) {
		if (!isDirty()) return;
		event.preventDefault();
		// Chrome honors preventDefault() alone only from 119, and the build still
		// targets 110 (vite.config.ts `cssTarget`).
		// eslint-disable-next-line @typescript-eslint/no-deprecated
		event.returnValue = '';
	}
</script>

<svelte:window onbeforeunload={handleBeforeUnload} />

<Dialog.Root
	bind:open={showPrompt}
	onOpenChange={(open) => {
		if (!open) stay();
	}}
>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>{title}</Dialog.Title>
			<Dialog.Description>{description}</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer>
			<Button variant="outline" onclick={stay}>Keep editing</Button>
			<Button variant="destructive" onclick={leave}>Leave</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
