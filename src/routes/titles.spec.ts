import { describe, it, expect } from 'vitest';

// Every page and the error page must set a document title. The root layout sets
// none, so a page without its own <title> leaves the tab showing the bare URL.
const pages = import.meta.glob(['./**/+page.svelte', './**/+error.svelte'], {
	query: '?raw',
	import: 'default',
	eager: true
}) as Record<string, string>;

describe('route titles', () => {
	it('finds the route files', () => {
		expect(Object.keys(pages).length).toBeGreaterThan(10);
	});

	for (const [path, source] of Object.entries(pages)) {
		it(`${path} sets a <title> in <svelte:head>`, () => {
			const head = source.match(/<svelte:head>([\s\S]*?)<\/svelte:head>/)?.[1] ?? '';
			expect(head).toMatch(/<title>[\s\S]*?\S[\s\S]*?<\/title\s*>/);
		});
	}
});
