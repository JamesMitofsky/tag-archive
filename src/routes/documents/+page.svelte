<!--
	Unlisted: a sky of floating documents, each a static page of links and
	images (see #lib/floatingDocuments). The same cloud as the archive's own
	pages (see CardCloud), so it floats, opens and searches exactly as / does;
	only the data and the card differ.
-->
<script lang="ts">
	import { DOCUMENTS, DOCUMENTS_TITLE, type FloatingDocument } from '#lib/floatingDocuments.ts';
	import { filterDocuments } from '#lib/search.ts';
	import CardCloud from '#lib/components/CardCloud.svelte';
	import DocumentCard from '#lib/components/DocumentCard.svelte';
</script>

<svelte:head>
	<title>{DOCUMENTS_TITLE}</title>
	<meta name="robots" content="noindex, nofollow, noarchive" />
</svelte:head>

<CardCloud
	load={async () => DOCUMENTS}
	filter={filterDocuments}
	ariaLabel="Search documents"
	placeholder="Search documents"
	card={page}
/>

{#snippet page(item: FloatingDocument, isOpen: boolean)}
	<DocumentCard {item} {isOpen} />
{/snippet}
