<!--
	One album as a card of the cloud, closed or open: what `/music` and a
	listener's (`/gazing/music`) both draw. An album is a sheet of
	paper like an artefact: its title, who and when, and its tracklist where an
	artefact has its first page. Opened, it becomes a cassette and plays right
	there (see CassettePlayer).
-->
<script lang="ts">
	import type { PublicAlbum } from '#lib/albums/types.ts';
	import { formatTotal, totalDuration, trackCount } from '#lib/albums/format.ts';
	import { formatDate } from '#lib/formatDate.ts';
	import CardSheet from '#lib/components/CardSheet.svelte';
	import CassettePlayer from '#lib/components/CassettePlayer.svelte';

	let { item, isOpen }: { item: PublicAlbum; isOpen: boolean } = $props();

	/** Track titles a closed card has room for. */
	const CLOSED_TRACKS = 4;

	const particulars = $derived.by(() => {
		const total = totalDuration(item.tracks.map((t) => t.duration));
		return [trackCount(item.tracks.length), total != null ? formatTotal(total) : null]
			.filter(Boolean)
			.join(' · ');
	});
</script>

<CardSheet
	title={item.title}
	meta={[item.artist, item.event, item.date && formatDate(item.date), particulars]}
	description={item.description}
	lines={isOpen ? 6 : 2}
>
	{#snippet media()}
		<div
			class="my-2 flex min-h-0 flex-1 flex-col text-[clamp(0.5625rem,5.42cqi,0.7rem)] text-gray-700"
		>
			{#if isOpen}
				<!-- Mounted only while open (the cloud draws the open card afresh), so
				     opening an album is what readies it and closing it stops the music. -->
				{#key item.id}
					<CassettePlayer album={item} />
				{/key}
			{:else}
				<ol class="min-h-0 flex-1 space-y-0.5 overflow-hidden">
					{#each item.tracks.slice(0, CLOSED_TRACKS) as t, i (t.id)}
						<li class="flex gap-1.5">
							<span class="w-[2.5ch] shrink-0 text-right text-gray-400 tabular-nums">{i + 1}</span>
							<span class="min-w-0 flex-1 truncate">{t.title}</span>
						</li>
					{/each}
				</ol>
				{#if item.tracks.length > CLOSED_TRACKS}
					<p class="mt-0.5 shrink-0 text-gray-400">
						+{item.tracks.length - CLOSED_TRACKS} more
					</p>
				{/if}
			{/if}
		</div>
	{/snippet}
</CardSheet>
