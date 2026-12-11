<script lang="ts">
	import './layout.css';
	// The latin subset is what nearly every page renders in; preloading it starts
	// the download alongside the CSS instead of after it, shortening the swap.
	import nunitoLatin from '@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2?url';
	import { flushSync } from 'svelte';
	import { fade } from 'svelte/transition';
	import { page } from '$app/state';
	import { onNavigate } from '$app/navigation';
	import { morph, morphNameForPair, reducedMotion } from '#lib/transitions.svelte.ts';
	import Sky from '#lib/components/Sky.svelte';
	import SkyUnderlay from '#lib/components/SkyUnderlay.svelte';
	import Drawing from '#lib/components/Drawing.svelte';
	import PublicNav from '#lib/components/PublicNav.svelte';
	import TapToast from '#lib/components/TapToast.svelte';
	import Presence from '#lib/access/Presence.svelte';
	import {
		GAZER_PATH,
		INSTALLATION_PATH,
		isUnder,
		KEEPER_PATH,
		LISTENER_PATH,
		LOCKED_PATH
	} from '#lib/access/paths.ts';

	let { children } = $props();

	// The installation's projector and iPad pages are the whole screen: no home
	// mark, nav or toasts over them.
	const installation = $derived(isUnder(page.url.pathname, INSTALLATION_PATH));

	// A listener's pages are all their pass opens (see #lib/access/gate), so from
	// there the mark leads back to them rather than to an archive they can't open.
	const onListenerPage = $derived(isUnder(page.url.pathname, LISTENER_PATH));

	// Shared-element morph for keeper list ↔ item navigations. Setting morph.name
	// makes the matching card (shell + title/meta/tags) reactively carry its
	// view-transition-name; flushSync applies that to the OUTGOING page synchronously
	// before startViewTransition snapshots it, while the INCOMING page renders with
	// the same names — so the browser pairs them in both directions (this is what
	// makes the back button reverse the morph). The detail hero carries the names
	// statically. Out-of-scope navigations (and unsupporting browsers) fall through
	// to the keyed fade below.
	onNavigate((nav) => {
		if (!document.startViewTransition || reducedMotion()) return;
		const name = morphNameForPair(nav.from?.url.pathname, nav.to?.url.pathname);
		if (!name) return;

		morph.name = name;
		morph.active = true; // stands the keyed fade down so the two don't fight
		flushSync(); // paint the name onto the outgoing card before it is snapshotted
		return new Promise<void>((resolve) => {
			const transition = document.startViewTransition(async () => {
				resolve();
				await nav.complete;
			});
			transition.finished.finally(() => {
				morph.active = false;
				morph.name = null;
			});
		});
	});
</script>

<svelte:head>
	<link rel="preload" href={nunitoLatin} as="font" type="font/woff2" crossorigin="anonymous" />
</svelte:head>

<!-- Persistent sky: mounted once here, outside the keyed transition, so clouds
     drift continuously across navigation and fill the slide gap behind pages. -->
<Sky />

<!-- Handwritten mark linking home. On mobile it is `absolute`, anchored to the
     top of the document rather than the viewport, so it scrolls away with the
     page like any in-flow header; pages reserve its band with `pt-chrome`. From
     md up the page rarely scrolls and the mark stays pinned. -->
{#if !installation}
	<a
		href={onListenerPage ? LISTENER_PATH : '/'}
		aria-label="Home"
		data-cloud-block
		style="--fade-delay: 120ms"
		class="load-fade absolute top-3 left-3 z-40 touch-manipulation p-2 transition-opacity duration-100 hover:opacity-70 md:fixed"
	>
		<Drawing src="/drawing/text/tag-archive.webp" alt="Home" class="w-44 max-w-[32vw]" />
	</a>
{/if}

<!-- No nav on the locked page: every link would lead straight back to it. Nor
     on the gazer sign-in page, for the same reason, or a gazer's pages, whose
     pass opens none of the pages it names: they draw their own
     (src/routes/listening/+layout.svelte). -->
{#if !page.url.pathname.startsWith(KEEPER_PATH) && !isUnder(page.url.pathname, GAZER_PATH) && page.url.pathname !== LOCKED_PATH && !installation && !onListenerPage}
	<PublicNav />
{/if}

{#if !installation}
	<TapToast />
{/if}

<!-- Keeps the pass alive while the site is on screen. Not on the locked page,
     where there is no pass to keep. -->
{#if page.url.pathname !== LOCKED_PATH}
	<Presence />
{/if}

<div class="route-wrap">
	<SkyUnderlay />
	{#key page.url.pathname}
		<div
			class="route"
			in:fade={{ duration: morph.active ? 0 : 250 }}
			out:fade={{ duration: morph.active ? 0 : 250 }}
		>
			{@render children()}
		</div>
	{/key}
</div>

<style>
	.route-wrap {
		display: grid;
		/* Containing block for SkyUnderlay, so it spans the whole page. No
		   z-index: it must not become a stacking context, or the underlay could
		   no longer sit beneath Sky's paper. */
		position: relative;
	}
	.route {
		grid-area: 1 / 1;
		/* Stacking context above Sky's fixed layers (clouds at -z-5, paper at
		   -z-10) so page content always paints over the clouds. */
		position: relative;
		z-index: 1;
	}
</style>
