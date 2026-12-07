<!--
	Unlisted audio player for the garden meditation: its chapters, served as
	static files (see #lib/meditationWalk), through the same player every album
	in the archive uses (see AlbumPlayer).
-->
<script lang="ts">
	import MeditationWalkPlayer from '#lib/components/MeditationWalkPlayer.svelte';
	import { playerTracks, WALK_TITLE } from '#lib/meditationWalk.ts';
</script>

<svelte:head>
	<title>{WALK_TITLE}</title>
	<meta name="robots" content="noindex, nofollow, noarchive" />
</svelte:head>

<MeditationWalkPlayer tracks={playerTracks} />
