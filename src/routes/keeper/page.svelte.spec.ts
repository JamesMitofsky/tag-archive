import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { ComponentProps } from 'svelte';

// Rendered without a running app: stand in for what SvelteKit would provide.
vi.mock('$app/forms', () => ({ enhance: () => ({ destroy() {} }) }));

const { default: KeeperPage } = await import('./+page.svelte');
type Props = ComponentProps<typeof KeeperPage>;

const nothing = { artefacts: [], albums: [], walk: false };

function renderListener(given: typeof nothing | Record<string, unknown>) {
	return render(KeeperPage, {
		data: { user: null, listener: { email: 'friend@example.com', given } },
		form: null
	} as unknown as Props);
}

describe('/keeper for a listener', () => {
	it('is titled Far Away Friend', async () => {
		await renderListener(nothing);

		await expect
			.element(page.getByRole('heading', { level: 1 }))
			.toHaveTextContent('Far Away Friend');
		expect(document.title).toBe('Far Away Friend');
	});

	it('lists everything given to them, each opening on their own pages', async () => {
		await renderListener({
			artefacts: [
				{ id: 7, title: 'Hand-drawn map', date: '2023-07' },
				{ id: 9, title: 'Undated flyer', date: null }
			],
			albums: [{ id: 3, title: 'Garden Sessions', artist: 'The Band', date: '2022' }],
			walk: true
		});

		await expect
			.element(page.getByRole('link', { name: /Hand-drawn map\s*July 2023/ }))
			.toHaveAttribute('href', '/listening');
		await expect
			.element(page.getByRole('link', { name: 'Undated flyer' }))
			.toHaveAttribute('href', '/listening');
		await expect
			.element(page.getByRole('link', { name: /Garden Sessions\s*The Band · 2022/ }))
			.toHaveAttribute('href', '/listening/music/3');
		await expect
			.element(page.getByRole('link', { name: 'The garden meditation walk' }))
			.toHaveAttribute('href', '/listening/meditation-walk');
		expect(document.body.textContent).not.toMatch(/Your archive/);
	});

	it('says so when nothing has been given yet', async () => {
		await renderListener(nothing);

		await expect.element(page.getByText(/Nothing has been chosen for you yet/)).toBeVisible();
		expect(page.getByRole('link', { name: /listening/i }).query()).toBeNull();
	});
});
