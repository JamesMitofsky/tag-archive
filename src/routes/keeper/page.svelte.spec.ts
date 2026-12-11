import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { ComponentProps } from 'svelte';

// Rendered without a running app: stand in for what SvelteKit would provide.
vi.mock('$app/forms', () => ({ enhance: () => ({ destroy() {} }) }));

const { default: KeeperPage } = await import('./+page.svelte');
type Props = ComponentProps<typeof KeeperPage>;

const renderFor = (user: { email: string; role: string } | null) =>
	render(KeeperPage, { data: { user }, form: null } as unknown as Props);

describe('/keeper', () => {
	it('asks a signed-out visitor whether they are a Cloud Keeper', async () => {
		await renderFor(null);

		await expect
			.element(page.getByRole('heading', { level: 1 }))
			.toHaveTextContent('Are you a Cloud Keeper?');
		await expect.element(page.getByRole('button', { name: /I am/ })).toBeVisible();
		expect(document.title).toBe('Cloud Keeper');
	});

	it('gives an admin the cog to settings, and a contributor a way to sign out', async () => {
		const { unmount } = await renderFor({ email: 'a@test', role: 'admin' });
		await expect
			.element(page.getByRole('link', { name: 'Admin' }))
			.toHaveAttribute('href', '/keeper/settings');
		await expect
			.element(page.getByRole('link', { name: /Artefacts/ }))
			.toHaveAttribute('href', '/keeper/artefacts');
		unmount();

		await renderFor({ email: 'c@test', role: 'contributor' });
		await expect.element(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
		expect(page.getByRole('link', { name: 'Admin' }).query()).toBeNull();
	});
});
