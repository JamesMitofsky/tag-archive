<script lang="ts">
	import AlbumDetail from '#lib/components/AlbumDetail.svelte';
	import BackButton from '#lib/components/BackButton.svelte';
	import { listenerPaths } from '#lib/listening.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head>
	<title>{data.album.title} · Listening · TAG Archive</title>
</svelte:head>

<main
	class="mx-auto flex min-h-screen w-full max-w-md flex-col gap-6 px-4 pt-chrome pb-16 md:pt-24"
>
	<BackButton href={listenerPaths.albums} />
	<AlbumDetail album={data.album} />
</main>
