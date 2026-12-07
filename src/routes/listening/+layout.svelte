<!--
	A listener's pages (see #lib/listening): the root layout hides the public
	nav here, since its pages are closed to them, and this draws theirs in its
	place, a button for each kind of thing they were given. Each page's load
	hands over what that is (`access`).
-->
<script lang="ts">
	import { page } from '$app/state';
	import PublicNav from '#lib/components/PublicNav.svelte';
	import { listenerNavLinks, type ListenerAccess } from '#lib/listening.ts';

	let { children } = $props();

	const links = $derived(
		page.data.access ? listenerNavLinks(page.data.access as ListenerAccess) : []
	);
</script>

{#if links.length > 0}
	<PublicNav {links} />
{/if}

{@render children()}
