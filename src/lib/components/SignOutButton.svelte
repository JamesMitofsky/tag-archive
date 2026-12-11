<!--
	Signing out from a sign-in page's hub (#lib/components/SignInPage), posting
	to the page's own `?/signOut` (#lib/server/signIn), which lands back on it.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import CircleNotchIcon from 'phosphor-svelte/lib/CircleNotchIcon';
	import SignOutIcon from 'phosphor-svelte/lib/SignOutIcon';

	let signingOut = $state(false);
</script>

<form
	method="POST"
	action="?/signOut"
	use:enhance={() => {
		signingOut = true;
		return async ({ update }) => {
			await update();
			signingOut = false;
		};
	}}
>
	<button
		type="submit"
		disabled={signingOut}
		aria-busy={signingOut}
		aria-label="Sign out"
		title="Sign out"
		class="inline-flex rounded-full border border-white/40 bg-white/25 p-2.5 text-gray-700 shadow-sm backdrop-blur-md transition hover:bg-white/40 hover:text-gray-900 disabled:cursor-not-allowed disabled:opacity-50"
	>
		{#if signingOut}
			<CircleNotchIcon size={20} class="shrink-0 animate-spin" />
		{:else}
			<SignOutIcon size={20} />
		{/if}
	</button>
</form>
