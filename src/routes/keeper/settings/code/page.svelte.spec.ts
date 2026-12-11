import { page, userEvent } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { ComponentProps } from 'svelte';
// The blockquote check is about CSS, so the app's own stylesheet has to be on
// the page for it to mean anything.
import '../../../layout.css';

// Rendered without a running app: stand in for what SvelteKit would provide.
vi.mock('$app/forms', () => ({ enhance: () => ({ destroy() {} }) }));
vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/keeper/settings/code') }
}));
vi.mock('$app/navigation', () => ({ beforeNavigate: () => {}, goto: async () => {} }));

const { default: CodePage } = await import('./+page.svelte');
type Props = ComponentProps<typeof CodePage>;

const code = {
	markdown: '# Heading\n> A quoted note.\n1. One',
	html: '<h1>Heading</h1><blockquote><p>A quoted note.</p></blockquote><ol><li>One</li></ol>',
	updatedAt: new Date('2026-12-11T18:00:00Z'),
	updatedBy: 'Ada'
};

function renderPage(data: Record<string, unknown>, form: unknown = null) {
	return render(CodePage, { data: { maxLength: 100_000, ...data }, form } as unknown as Props);
}

describe('/keeper/settings/code', () => {
	it('is titled The Cloud Keeper’s Code and backs out to Admin', async () => {
		renderPage({ code });

		expect(document.title).toBe('The Cloud Keeper’s Code');
		await expect
			.element(page.getByRole('link', { name: 'Back to Admin' }))
			.toHaveAttribute('href', '/keeper/settings');
	});

	it('shows the code as the load rendered it, and who last edited it', async () => {
		renderPage({ code });

		await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Heading');
		await expect.element(page.getByRole('listitem')).toHaveTextContent('One');
		await expect
			.element(page.getByText(/^Last edited/))
			.toHaveTextContent('Last edited December 11, 2026 by Ada');
	});

	it('adds no quotation marks around a blockquote', async () => {
		renderPage({ code });

		const quoted = page.getByText('A quoted note.').element();
		// The typography styles took: a blockquote gets its rule down the side.
		expect(getComputedStyle(quoted.closest('blockquote')!).borderLeftWidth).not.toBe('0px');
		for (const pseudo of ['::before', '::after']) {
			expect(['none', 'normal']).toContain(getComputedStyle(quoted, pseudo).content);
		}
	});

	it('opens the Markdown for editing, and closes it again', async () => {
		renderPage({ code });

		await userEvent.click(page.getByRole('button', { name: 'Edit' }));
		const editor = page.getByLabelText('The Cloud Keeper’s Code');
		await expect.element(editor).toHaveValue(code.markdown);
		await expect.element(page.getByRole('button', { name: 'Save' })).toBeVisible();

		await userEvent.click(page.getByRole('button', { name: 'Cancel' }));
		await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Heading');
	});

	it('asks for the code to be written when there is none', async () => {
		renderPage({ code: null });

		await userEvent.click(page.getByRole('button', { name: 'Write the code' }));
		await expect.element(page.getByLabelText('The Cloud Keeper’s Code')).toHaveValue('');
	});

	it('reopens a refused save on the text that was sent', async () => {
		renderPage({ code }, { markdown: 'Too much', error: 'Keep it under 100,000 characters' });

		await expect.element(page.getByLabelText('The Cloud Keeper’s Code')).toHaveValue('Too much');
		await expect.element(page.getByText('Keep it under 100,000 characters')).toBeVisible();
	});
});
