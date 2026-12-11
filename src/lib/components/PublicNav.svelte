<script lang="ts" module>
	export type NavLink = {
		href: string;
		/** The link's accessible name. */
		label: string;
		/** The hand-drawn button. */
		src: string;
		/** The button's words, set in type if the drawing can't be shown (see Drawing). */
		text: string;
	};
</script>

<script lang="ts">
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import { afterNavigate } from '$app/navigation';
	import Drawing from '#lib/components/Drawing.svelte';

	/** The public archive's sections, unless a page names others (a listener's, see #lib/listening). */
	const ARCHIVE_LINKS: NavLink[] = [
		{ href: '/', label: 'Artefacts', src: '/drawing/icons/artefacts.webp', text: 'Artefacts' },
		{ href: '/events', label: 'Events', src: '/drawing/icons/events.webp', text: 'Events' },
		{ href: '/images', label: 'Images', src: '/drawing/icons/images.webp', text: 'Images' },
		{ href: '/music', label: 'Music', src: '/drawing/icons/music.webp', text: 'Music' }
		// Sign-in lives at /keeper and /gazer, both deliberately unlinked (see
		// #lib/signInDoors): keepers keep the door link (#lib/access/door.server),
		// and a gazer is sent theirs when an admin makes the account.
	];

	let { links = ARCHIVE_LINKS }: { links?: NavLink[] } = $props();

	/**
	 * The typeset stand-in for a nav icon that can't be shown: its words in an
	 * inked box at the icons' shared `h-10`, so the link still reads as a button.
	 */
	const textClass = 'rounded-md border border-current px-2.5 text-xl';

	let open = $state(false);

	// The menu stays mounted across route transitions, so close it once the
	// navigation it triggered has landed.
	afterNavigate(() => (open = false));
</script>

<!-- Handwritten nav pinned to the top-right; collapses to a menu on small screens. -->
<nav
	data-cloud-block
	class="load-fade fixed top-3 right-6 z-40 hidden items-center gap-6 md:flex"
	style="--fade-delay: 120ms"
>
	{#each links as link (link.href)}
		<a
			href={link.href}
			aria-label={link.label}
			class="transition-opacity duration-100 hover:opacity-70"
		>
			<Drawing src={link.src} alt={link.label} text={link.text} {textClass} class="h-10 w-auto" />
		</a>
	{/each}
</nav>

<!-- Mobile only, so `absolute` (document-anchored) rather than `fixed`: the
     button scrolls away with the page alongside the home mark, and the panel,
     portalled to <body>, opens under the button wherever the page is scrolled. -->
<DialogPrimitive.Root bind:open>
	<DialogPrimitive.Trigger
		aria-label="Menu"
		style="--fade-delay: 120ms"
		class="load-fade absolute top-4 right-5 z-40 touch-manipulation p-2 transition-opacity duration-100 data-[state=open]:opacity-40 md:hidden"
	>
		<Drawing src="/drawing/icons/hamburger.svg" alt="" class="w-9" />
	</DialogPrimitive.Trigger>

	<DialogPrimitive.Portal>
		<!-- Invisible: the menu sits directly on the paper, so the overlay exists only
		     to catch the tap that dismisses it. -->
		<DialogPrimitive.Overlay class="fixed inset-0 z-50 touch-manipulation md:hidden" />
		<DialogPrimitive.Content
			class="absolute top-14 right-5 z-50 flex touch-manipulation flex-col items-end gap-5 rounded-2xl bg-glass/60 px-5 py-4 shadow-lg ring-1 ring-white/40 backdrop-blur-md duration-100 outline-none md:hidden data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
		>
			<DialogPrimitive.Title class="sr-only">Menu</DialogPrimitive.Title>
			{#each links as link (link.href)}
				<a
					href={link.href}
					aria-label={link.label}
					onclick={() => (open = false)}
					class="touch-manipulation transition-opacity duration-100 hover:opacity-70"
				>
					<!-- One shared height across every item; the assets are cropped tight to
					     the ink, so equal box height means equal drawn height. -->
					<Drawing
						src={link.src}
						alt={link.label}
						text={link.text}
						{textClass}
						class="h-10 w-auto"
					/>
				</a>
			{/each}
		</DialogPrimitive.Content>
	</DialogPrimitive.Portal>
</DialogPrimitive.Root>
