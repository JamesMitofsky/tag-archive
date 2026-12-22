<script lang="ts">
	import ArchiveIcon from 'phosphor-svelte/lib/ArchiveIcon';
	import CaretRightIcon from 'phosphor-svelte/lib/CaretRightIcon';
	import HeadphonesIcon from 'phosphor-svelte/lib/HeadphonesIcon';
	import CassetteTapeIcon from 'phosphor-svelte/lib/CassetteTapeIcon';
	import SignInPage from '#lib/components/SignInPage.svelte';
	import SignOutButton from '#lib/components/SignOutButton.svelte';
	import { listenerPaths } from '#lib/listening.ts';
	import { formatDate } from '#lib/formatDate.ts';
	import { GAZER_DOOR } from '#lib/signInDoors.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	// A keeper never sees this page signed in: the load sends them to their own
	// door, so signed in here means a gazer.
	const signedIn = $derived(!!data.listener);
	// A gazer's hub keeps the name it had at the keeper door: Far Away Friend.
	const HUB_TITLE = 'Far Away Friend';
</script>

{#snippet givenRow(href: string, Icon: typeof ArchiveIcon, title: string, detail: string | null)}
	<a
		{href}
		class="flex items-center gap-3 rounded-lg border border-white/40 bg-white/25 p-4 text-gray-800 shadow-sm backdrop-blur-md transition hover:bg-white/40"
	>
		<Icon size={24} class="shrink-0 text-gray-700" />
		<span class="min-w-0 flex-1">
			<span class="block font-medium text-gray-900">{title}</span>
			{#if detail}
				<span class="block text-sm text-gray-600">{detail}</span>
			{/if}
		</span>
		<CaretRightIcon size={18} class="shrink-0 text-gray-400" />
	</a>
{/snippet}

<svelte:head>
	<title>{data.listener ? HUB_TITLE : GAZER_DOOR.name}</title>
	<!-- Unlisted: open to everyone (see #lib/access/gate) but linked from nowhere. -->
	<meta name="robots" content="noindex" />
</svelte:head>

<SignInPage
	question="Are you a {GAZER_DOOR.name}?"
	hubTitle={HUB_TITLE}
	{signedIn}
	{form}
	placeholder="gazer@cube.local"
>
	{#snippet headerAction()}
		{#if signedIn}
			<SignOutButton />
		{/if}
	{/snippet}

	{#snippet hub()}
		<!-- A gazer has no keeper tools: the hub lists what was chosen for them,
		     each row opening it on their own pages (#lib/listening). -->
		{#if data.listener}
			{@const given = data.listener.given}
			{#if given.artefacts.length === 0 && given.albums.length === 0 && !given.walk}
				<p class="mt-6 text-gray-700">
					Nothing has been chosen for you yet. When something is, you’ll find it here.
				</p>
			{:else}
				<div class="mt-6 space-y-8">
					{#if given.artefacts.length > 0}
						<section>
							<h2 class="mb-3 text-sm font-medium tracking-wide text-gray-700 uppercase">
								Artefacts
							</h2>
							<ul class="space-y-3">
								{#each given.artefacts as item (item.id)}
									<li>
										{@render givenRow(
											listenerPaths.artefacts,
											ArchiveIcon,
											item.title,
											item.date ? formatDate(item.date) : null
										)}
									</li>
								{/each}
							</ul>
						</section>
					{/if}
					{#if given.albums.length > 0}
						<section>
							<h2 class="mb-3 text-sm font-medium tracking-wide text-gray-700 uppercase">Music</h2>
							<ul class="space-y-3">
								{#each given.albums as item (item.id)}
									<li>
										{@render givenRow(
											`${listenerPaths.music}/${item.id}`,
											CassetteTapeIcon,
											item.title,
											[item.artist, item.date && formatDate(item.date)]
												.filter(Boolean)
												.join(' · ') || null
										)}
									</li>
								{/each}
							</ul>
						</section>
					{/if}
					{#if given.walk}
						<section>
							<h2 class="mb-3 text-sm font-medium tracking-wide text-gray-700 uppercase">
								Meditation walk
							</h2>
							{@render givenRow(
								listenerPaths.walk,
								HeadphonesIcon,
								'The garden meditation walk',
								null
							)}
						</section>
					{/if}
				</div>
			{/if}
		{/if}
	{/snippet}
</SignInPage>
