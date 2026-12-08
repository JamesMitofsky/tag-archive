<!--
	One of the floating documents (#lib/floatingDocuments) as a card of the
	cloud: a sheet of paper with a title, then its links and images in order.

	Closed, it is a picture of the page. Its links are drawn as links but are
	plain text, since the whole card is one button that opens it, and a link
	inside a button is neither valid nor clickable on its own. The bottom fades
	out rather than cutting off mid-line, so a long document reads as continuing.

	Open, the links are real and the page scrolls. Type is sized against the
	sheet's own width (`cqi`), as on CardSheet, and hits CardSheet's sizes at
	the 192px desktop card, so a closed document sits among the archive's pages
	as one of them. Unlike CardSheet it keeps growing past that, to a size meant
	for reading and tapping once the page is open.
-->
<script lang="ts">
	import { isExternal, type FloatingDocument } from '#lib/floatingDocuments.ts';
	import OptimizedImage from '#lib/components/OptimizedImage.svelte';

	let { item, isOpen }: { item: FloatingDocument; isOpen: boolean } = $props();

	const linkClass =
		'text-sky-800 underline decoration-sky-800/30 underline-offset-2 [overflow-wrap:anywhere]';
</script>

<!-- No padding on the container itself: `cqi` resolves against its content
     box, so padding here would shrink the unit the padding is computed from
     (see CardSheet). -->
<div class="@container h-full w-full">
	<div
		class="flex h-full flex-col overflow-hidden rounded-sm bg-white/95 p-[clamp(0.5rem,8.33cqi,1.5rem)] text-gray-900 shadow-xl ring-1 ring-black/5"
	>
		<div class="border-b border-gray-200 pb-2">
			<h2 class="line-clamp-2 text-[clamp(0.75rem,7.29cqi,1.25rem)] leading-tight font-medium">
				{item.title}
			</h2>
		</div>

		<div
			class="body mt-2 min-h-0 flex-1"
			class:closed={!isOpen}
			class:overflow-y-auto={isOpen}
			class:overscroll-contain={isOpen}
			class:overflow-hidden={!isOpen}
		>
			<ul class="flex flex-col gap-[clamp(0.375rem,3.125cqi,0.75rem)]">
				{#each item.entries as entry, i (i)}
					<li class="text-[clamp(0.625rem,6.25cqi,1rem)] leading-snug">
						{#if entry.kind === 'image'}
							<OptimizedImage
								src={entry.src}
								alt={entry.alt}
								width={entry.width}
								height={entry.height}
								sizes={isOpen ? '(max-width: 640px) 90vw, 576px' : '192px'}
								class="h-auto w-full rounded-sm"
							/>
						{:else if !isOpen}
							<span class={linkClass}>{entry.label}</span>
						{:else if isExternal(entry.href)}
							<a href={entry.href} target="_blank" rel="noopener noreferrer" class={linkClass}>
								{entry.label}<span aria-hidden="true">&nbsp;↗</span>
							</a>
						{:else}
							<a href={entry.href} class={linkClass}>{entry.label}</a>
						{/if}
					</li>
				{/each}
			</ul>
		</div>
	</div>
</div>

<style>
	/* A closed page that runs past the bottom of its sheet fades out there,
	   rather than cutting a line or an image in half. */
	.body.closed {
		mask-image: linear-gradient(to bottom, black 75%, transparent);
	}
</style>
