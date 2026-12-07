<script lang="ts">
	import MeditationWalkPlayer from '#lib/components/MeditationWalkPlayer.svelte';
	import { WALK_TITLE } from '#lib/meditationWalk.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head>
	<title>{WALK_TITLE} · Listening · TAG Archive</title>
</svelte:head>

<MeditationWalkPlayer tracks={data.tracks} />
