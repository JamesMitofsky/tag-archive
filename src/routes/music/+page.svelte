<script lang="ts">
	import type { PublicAlbum } from '#lib/albums/types.ts';
	import { loadAlbums } from '#lib/dataset.ts';
	import { filterAlbums } from '#lib/search.ts';
	import AlbumCard from '#lib/components/AlbumCard.svelte';
	import CardCloud from '#lib/components/CardCloud.svelte';
	import Drawing from '#lib/components/Drawing.svelte';
</script>

<svelte:head>
	<title>Music</title>
</svelte:head>

<CardCloud
	load={loadAlbums}
	filter={filterAlbums}
	dateOf={(item) => item.date}
	ariaLabel="Search music"
	card={sheet}
	{placeholderMark}
/>

{#snippet placeholderMark()}
	<Drawing
		src="/drawing/text/music.webp"
		alt=""
		aria-hidden="true"
		width="398"
		height="149"
		class="h-5 w-auto"
	/>
{/snippet}

{#snippet sheet(item: PublicAlbum, isOpen: boolean)}
	<AlbumCard {item} {isOpen} href="/music/{item.id}" />
{/snippet}
