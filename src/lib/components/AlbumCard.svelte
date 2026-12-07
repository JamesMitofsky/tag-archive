<!--
	One album as a card of the cloud, closed or open: what `/albums` and a
	listener's albums (`/listening/albums`) both draw. An album is a sheet of
	paper like an artefact: its title, who and when, and its tracklist where an
	artefact has its first page. Opened, it lists every track and leads on to
	the player at `href`.
-->
<script lang="ts">
	import type { PublicAlbum } from '#lib/albums/types.ts';
	import { formatClock, formatTotal, totalDuration, trackCount } from '#lib/albums/format.ts';
	import { formatDate } from '#lib/formatDate.ts';
	import CardSheet from '#lib/components/CardSheet.svelte';
	import PlayIcon from 'phosphor-svelte/lib/PlayIcon';

	let { item, isOpen, href }: { item: PublicAlbum; isOpen: boolean; href: string } = $props();

	/** Track titles a closed card has room for; opened, it lists them all. */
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
				<!-- Only while open: a closed card is itself a button. -->
				<a
					{href}
					class="mb-2 inline-flex shrink-0 items-center gap-1.5 self-start rounded-full bg-gray-900 px-3 py-1.5 text-sm font-medium text-white shadow-sm transition hover:bg-gray-700"
				>
					<PlayIcon size={14} weight="fill" /> Listen
				</a>
			{/if}
			<ol class="min-h-0 flex-1 space-y-0.5 {isOpen ? 'overflow-y-auto' : 'overflow-hidden'}">
				{#each isOpen ? item.tracks : item.tracks.slice(0, CLOSED_TRACKS) as t, i (t.id)}
					<li class="flex gap-1.5">
						<span class="w-[2.5ch] shrink-0 text-right text-gray-400 tabular-nums">{i + 1}</span>
						<span class="min-w-0 flex-1 truncate">{t.title}</span>
						{#if isOpen && t.duration != null}
							<span class="shrink-0 text-gray-400 tabular-nums">{formatClock(t.duration)}</span>
						{/if}
					</li>
				{/each}
			</ol>
			{#if !isOpen && item.tracks.length > CLOSED_TRACKS}
				<p class="mt-0.5 shrink-0 text-gray-400">
					+{item.tracks.length - CLOSED_TRACKS} more
				</p>
			{/if}
		</div>
	{/snippet}
</CardSheet>
