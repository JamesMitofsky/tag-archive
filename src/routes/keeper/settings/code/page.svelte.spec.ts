import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { ComponentProps } from 'svelte';

// Rendered without a running app: stand in for what SvelteKit would provide.
vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/keeper/settings/code') }
}));

const { default: CodePage } = await import('./+page.svelte');
type Props = ComponentProps<typeof CodePage>;

const code = {
	preamble: 'What an admin promises.',
	articles: [
		{ title: 'First promise', body: 'Kept first.' },
		{ title: 'Second promise', body: 'Kept second.' }
	]
};

describe('/keeper/settings/code', () => {
	it('is titled The Cloud Keeper’s Code and backs out to Admin', async () => {
		render(CodePage, { data: { code } } as unknown as Props);

		await expect
			.element(page.getByRole('heading', { level: 1 }))
			.toHaveTextContent('The Cloud Keeper’s Code');
		expect(document.title).toBe('The Cloud Keeper’s Code');
		await expect
			.element(page.getByRole('link', { name: 'Back to Admin' }))
			.toHaveAttribute('href', '/keeper/settings');
	});

	it('shows the preamble and each article in order', async () => {
		render(CodePage, { data: { code } } as unknown as Props);

		await expect.element(page.getByText('What an admin promises.')).toBeVisible();
		const items = page.getByRole('listitem');
		await expect.element(items.nth(0)).toHaveTextContent('1 First promise Kept first.');
		await expect.element(items.nth(1)).toHaveTextContent('2 Second promise Kept second.');
		expect(items.elements()).toHaveLength(2);
	});
});
