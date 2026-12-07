<!--
	The garden meditation in the shared album player: the public walk page
	(src/routes/meditation-walk) and a listener's (src/routes/listening) both
	draw it, the listener's with each chapter's file signed for them.
-->
<script lang="ts">
	import AlbumPlayer, { type PlayerTrack } from '#lib/components/AlbumPlayer.svelte';
	import { WALK_STORAGE_KEY, WALK_TITLE } from '#lib/meditationWalk.ts';

	let { tracks }: { tracks: PlayerTrack[] } = $props();
</script>

<main class="mx-auto flex min-h-screen w-full max-w-md flex-col px-4 pt-chrome pb-16 md:pt-24">
	<!-- The key is the one the walk saved the listener's place under before the
	     player was shared, so nobody loses their place. -->
	<AlbumPlayer
		title={WALK_TITLE}
		{tracks}
		storageKey={WALK_STORAGE_KEY}
		unit="chapter"
		interludeLabel="Sound bath"
	/>
</main>
