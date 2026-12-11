<!--
	The page both sign-in doors are drawn on, Cloud Keeper and Cloud Gazer (see
	#lib/signInDoors): a title that follows the visitor, the sign-in form while
	they are signed out, and the door's hub once they are in. The two views share
	one grid cell, so a confirmed code cross-flies from the form to the hub the
	way a route change would (the pathname is the same, so the layout's keyed
	transition does not run). Each page keeps its own <svelte:head>.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { fly } from 'svelte/transition';
	import Confetti from '#lib/components/Confetti.svelte';
	import { PLANE_PATH, INK } from '#lib/components/PaperPlaneFlight.svelte';
	import SignInForm, { signInStep, type SignInFormResult } from '#lib/components/SignInForm.svelte';

	let {
		question,
		hubTitle,
		signedIn,
		form,
		placeholder,
		headerAction,
		hub
	}: {
		/** The title while signed out, which the form's "I am" answers. */
		question: string;
		/** The title once signed in. */
		hubTitle: string;
		signedIn: boolean;
		form: SignInFormResult;
		/** The email field's example address. */
		placeholder: string;
		/** The control beside the title: the admin cog, or signing out. */
		headerAction?: Snippet;
		/** What a signed-in visitor sees. */
		hub: Snippet;
	} = $props();

	// The title follows where the visitor is: signed out it asks, on the code
	// step it says what to do next, and signed in it names the hub.
	const pageTitle = $derived(
		signedIn ? hubTitle : signInStep(form) === 'otp' ? 'Check your email' : question
	);

	// A confirmed code brings a shower of petals down from the top of the
	// screen. It is drawn over the whole page rather than inside the form, so it
	// outlives the form: the hub flies in and the petals keep falling over it
	// until CONFETTI_MS.
	let showConfetti = $state(false);
	const CONFETTI_MS = 4000;

	function celebrate() {
		showConfetti = true;
		setTimeout(() => (showConfetti = false), CONFETTI_MS);
	}
</script>

<main class="relative min-h-dvh overflow-x-hidden px-4 py-8 sm:py-12">
	<div class="relative z-10 mx-auto w-full max-w-2xl">
		<!-- On the code step the title's own sentence follows it, so it sits closer. -->
		<header
			class="flex items-start justify-between gap-4 {pageTitle === 'Check your email'
				? 'mb-2'
				: 'mb-8'}"
		>
			<!-- Grid-stacked and keyed like the views below, so the title cross-flies
			     with the step it names instead of snapping. -->
			<div class="title-swap">
				{#key pageTitle}
					<h1
						class="title flex items-center gap-2.5 text-2xl font-semibold tracking-tight text-gray-900"
						in:fly={{ x: 20, duration: 250 }}
						out:fly={{ x: -20, duration: 250 }}
					>
						{pageTitle}
						{#if pageTitle === 'Check your email'}
							<!-- The plane that left the send button, come in to land. -->
							<svg
								xmlns="http://www.w3.org/2000/svg"
								viewBox="-10 -10 20 20"
								fill="none"
								stroke={INK}
								stroke-width="1.5"
								stroke-linecap="round"
								stroke-linejoin="round"
								aria-hidden="true"
								class="landing h-6 w-6 shrink-0"
								style="mix-blend-mode: multiply;"
							>
								<path d={PLANE_PATH} />
							</svg>
						{/if}
					</h1>
				{/key}
			</div>
			{@render headerAction?.()}
		</header>

		<!-- Grid-stack the signed-out/signed-in views so they cross-fly on the OTP
		     success swap, matching the route transitions (same pathname = no layout key). -->
		<div class="view-swap">
			{#key signedIn}
				<div class="view" in:fly={{ x: 20, duration: 250 }} out:fly={{ x: -20, duration: 250 }}>
					{#if signedIn}
						{@render hub()}
					{:else}
						<SignInForm {form} {placeholder} oncelebrate={celebrate} />
					{/if}
				</div>
			{/key}
		</div>
	</div>
	{#if showConfetti}
		<Confetti duration={CONFETTI_MS} />
	{/if}
</main>

<style>
	/* Signed-out and signed-in views share a cell so the post-OTP swap
	   cross-flies like a route change instead of snapping. */
	.view-swap,
	.title-swap {
		display: grid;
	}
	.view,
	.title {
		grid-area: 1 / 1;
	}
	/* The plane beside the "Check your email" title glides down from the upper left, where
	   the one from the send button flew off, and settles nose-down like a landed
	   dart. It waits out the step's own fly-in first. */
	.landing {
		transform: rotate(12deg);
	}
	@media (prefers-reduced-motion: no-preference) {
		.landing {
			animation: land 650ms cubic-bezier(0.2, 0.7, 0.3, 1) 200ms backwards;
		}
	}
	@keyframes land {
		from {
			opacity: 0;
			transform: translate(-56px, -34px) rotate(32deg);
		}
		60% {
			opacity: 1;
		}
		to {
			transform: rotate(12deg);
		}
	}
</style>
