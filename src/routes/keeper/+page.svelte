<script lang="ts">
	import CalendarBlankIcon from 'phosphor-svelte/lib/CalendarBlankIcon';
	import ArchiveIcon from 'phosphor-svelte/lib/ArchiveIcon';
	import ImagesIcon from 'phosphor-svelte/lib/ImagesIcon';
	import StackIcon from 'phosphor-svelte/lib/StackIcon';
	import CaretRightIcon from 'phosphor-svelte/lib/CaretRightIcon';
	import GearSixIcon from 'phosphor-svelte/lib/GearSixIcon';
	import CassetteTapeIcon from 'phosphor-svelte/lib/CassetteTapeIcon';
	import SignInPage from '#lib/components/SignInPage.svelte';
	import SignOutButton from '#lib/components/SignOutButton.svelte';
	import { KEEPER_DOOR } from '#lib/signInDoors.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	// A gazer never sees this page signed in: the load sends them to their own
	// door (#lib/signInDoors), so signed in here means a keeper.
	const signedIn = $derived(!!data.user);
	// Admin settings are the only settings, so every other keeper signs out from the hub.
	const isAdmin = $derived(data.user?.role === 'admin');

	// The archive views, surfaced as hub cards for signed-in keepers.
	const hubLinks = [
		{
			href: '/keeper/artefacts',
			icon: ArchiveIcon,
			label: 'Artefacts',
			blurb: 'Digitized copies of physical things, often linked to an event.'
		},
		{
			href: '/keeper/images',
			icon: ImagesIcon,
			label: 'Images',
			blurb: 'Photographs uploaded together, often from an event.'
		},
		{
			href: '/keeper/music',
			icon: CassetteTapeIcon,
			label: 'Music',
			blurb: 'Recorded music, uploaded track by track.'
		},
		{
			href: '/keeper/events',
			icon: CalendarBlankIcon,
			label: 'Events',
			blurb: 'Dated experiences in the garden, sometimes linked to a series.'
		},
		{
			href: '/keeper/series',
			icon: StackIcon,
			label: 'Series',
			blurb: 'Banners under which some events exist.'
		}
	];
</script>

<svelte:head>
	<title>{KEEPER_DOOR.name}</title>
	<!-- Unlisted: open to everyone (see #lib/access/gate) but linked from nowhere. -->
	<meta name="robots" content="noindex" />
</svelte:head>

<SignInPage
	question="Are you a {KEEPER_DOOR.name}?"
	hubTitle={KEEPER_DOOR.name}
	{signedIn}
	{form}
	placeholder="keeper@cube.local"
>
	{#snippet headerAction()}
		{#if isAdmin}
			<a
				href="/keeper/settings"
				aria-label="Admin"
				title="Admin"
				class="rounded-full border border-white/40 bg-white/25 p-2.5 text-gray-700 shadow-sm backdrop-blur-md transition hover:bg-white/40 hover:text-gray-900"
			>
				<GearSixIcon size={20} />
			</a>
		{:else if signedIn}
			<SignOutButton />
		{/if}
	{/snippet}

	{#snippet hub()}
		<!-- Hub: the archive views live on their own sub-routes. -->
		<nav class="mt-6 space-y-3">
			{#each hubLinks as link (link.href)}
				<a
					href={link.href}
					class="flex items-center gap-3 rounded-lg border border-white/40 bg-white/25 p-4 text-gray-800 shadow-sm backdrop-blur-md transition hover:bg-white/40"
				>
					<link.icon size={24} class="shrink-0 text-gray-700" />
					<span class="min-w-0 flex-1">
						<span class="block font-medium text-gray-900">{link.label}</span>
						<span class="block text-sm text-gray-600">{link.blurb}</span>
					</span>
					<CaretRightIcon size={18} class="shrink-0 text-gray-400" />
				</a>
			{/each}
		</nav>
	{/snippet}
</SignInPage>
