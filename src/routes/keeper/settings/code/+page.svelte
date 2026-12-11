<script lang="ts">
	import BackButton from '#lib/components/BackButton.svelte';
	import type { PageData } from './$types';

	// The code's text comes from the load, never from this file: see
	// #lib/server/keeperCode for why.
	let { data }: { data: PageData } = $props();
</script>

<svelte:head>
	<title>The Cloud Keeper’s Code</title>
</svelte:head>

<main class="relative min-h-dvh overflow-x-hidden px-4 py-8 sm:py-12">
	<div class="relative z-10 mx-auto w-full max-w-2xl">
		<header class="mb-8">
			<h1 class="text-2xl font-semibold tracking-tight text-[#14120f]">The Cloud Keeper’s Code</h1>
			<BackButton class="mt-2" />
		</header>

		<article class="rounded-sm bg-white/95 p-6 text-gray-900 shadow-xl ring-1 ring-black/5 sm:p-8">
			<p class="leading-relaxed text-gray-700">{data.code.preamble}</p>

			<ol class="mt-6 divide-y divide-gray-200 border-t border-gray-200">
				{#each data.code.articles as article, i (article.title)}
					<li class="flex gap-4 py-4">
						<span class="w-5 shrink-0 text-right text-sm font-semibold text-gray-400 tabular-nums">
							{i + 1}
						</span>
						<div class="min-w-0">
							<h2 class="text-sm font-semibold text-gray-900">{article.title}</h2>
							<p class="mt-1 text-sm leading-relaxed text-gray-700">{article.body}</p>
						</div>
					</li>
				{/each}
			</ol>
		</article>
	</div>
</main>
