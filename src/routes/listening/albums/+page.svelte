<script lang="ts">
	import type { PublicAlbum } from '#lib/albums/types.ts';
	import { listenerPaths } from '#lib/listening.ts';
	import { filterAlbums } from '#lib/search.ts';
	import AlbumCard from '#lib/components/AlbumCard.svelte';
	import CardCloud from '#lib/components/CardCloud.svelte';
	import Drawing from '#lib/components/Drawing.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// The cloud loads its own list; here it is already in the page's data.
	const load = async () => data.albums;
</script>

<svelte:head>
	<title>Albums · Listening · TAG Archive</title>
</svelte:head>

<CardCloud
	{load}
	filter={filterAlbums}
	dateOf={(item) => item.date}
	ariaLabel="Search albums"
	card={sheet}
	{placeholderMark}
/>

{#snippet placeholderMark()}
	<!-- Typeset until its drawing is added at this path (see Drawing). -->
	<Drawing
		src="/drawing/text/albums.webp"
		alt=""
		aria-hidden="true"
		text="Albums"
		textClass="text-xl text-gray-600"
		class="h-7 w-auto"
	/>
{/snippet}

{#snippet sheet(item: PublicAlbum, isOpen: boolean)}
	<AlbumCard {item} {isOpen} href="{listenerPaths.albums}/{item.id}" />
{/snippet}
