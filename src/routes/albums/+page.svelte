<script lang="ts">
	import type { PublicAlbum } from '#lib/albums/types.ts';
	import { loadAlbums } from '#lib/dataset.ts';
	import { filterAlbums } from '#lib/search.ts';
	import AlbumCard from '#lib/components/AlbumCard.svelte';
	import CardCloud from '#lib/components/CardCloud.svelte';
	import Drawing from '#lib/components/Drawing.svelte';
</script>

<CardCloud
	load={loadAlbums}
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
	<AlbumCard {item} {isOpen} href="/albums/{item.id}" />
{/snippet}
