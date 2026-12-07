<!--
	One album's player and what is known about it: what `/albums/[id]` and a
	listener's (`/listening/albums/[id]`) both draw once they hold the album.
-->
<script lang="ts">
	import AlbumPlayer from '#lib/components/AlbumPlayer.svelte';
	import type { PublicAlbum } from '#lib/albums/types.ts';
	import { formatDate } from '#lib/formatDate.ts';

	let { album }: { album: PublicAlbum } = $props();

	const playerTracks = $derived(
		album.tracks.map((t, i) => ({
			key: t.id,
			number: i + 1,
			title: t.title,
			url: t.url,
			duration: t.duration
		}))
	);
	const details = $derived(
		[album.event, album.date && formatDate(album.date)].filter(Boolean).join(' · ')
	);
</script>

{#key album.id}
	<AlbumPlayer
		title={album.title}
		artist={album.artist}
		tracks={playerTracks}
		storageKey="album:{album.id}:position"
	/>
{/key}

{#if details || album.description}
	<section
		aria-label="About this album"
		class="rounded-2xl bg-white/30 px-6 py-4 text-gray-900 shadow-lg ring-1 ring-white/50 backdrop-blur-md"
	>
		{#if details}
			<p class="text-xs text-gray-600">{details}</p>
		{/if}
		{#if album.description}
			<p class="mt-2 text-sm leading-relaxed break-words whitespace-pre-line text-gray-800">
				{album.description}
			</p>
		{/if}
	</section>
{/if}
