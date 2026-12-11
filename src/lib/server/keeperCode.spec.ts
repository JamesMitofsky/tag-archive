import { beforeAll, describe, expect, it, vi } from 'vitest';

await vi.hoisted(async () => {
	const { useTestDatabaseUrl } = await import('#lib/server/db/testing.ts');
	useTestDatabaseUrl();
});
vi.mock('$app/env/private', async () => (await import('#lib/testing/env.ts')).privateEnv());

const { migrateTestDatabase } = await import('#lib/server/db/testing.ts');
const { db } = await import('#lib/server/db/index.ts');
const { user } = await import('#lib/server/db/auth.schema.ts');
const { keeperCode } = await import('#lib/server/db/schema.ts');
const { getKeeperCode, renderKeeperCode, saveKeeperCode } = await import('./keeperCode.ts');

beforeAll(async () => {
	await migrateTestDatabase();
	await db.insert(user).values([
		{ id: 'a', name: 'Ada', email: 'a@test', role: 'admin' },
		{ id: 'b', name: 'Bo', email: 'b@test', role: 'admin' }
	]);
});

describe('renderKeeperCode', () => {
	it('renders Markdown: headings, quotes, nested lists and emphasis', () => {
		const html = renderKeeperCode(
			'# Title\n> A note.\n## Rules\n1. First\n\n* Outer\n  * Inner\n    * Innermost\n\nNot _quite_.'
		);
		expect(html).toContain('<h1>Title</h1>');
		expect(html).toContain('<blockquote>\n<p>A note.</p>\n</blockquote>');
		expect(html).toContain('<ol>\n<li>First</li>');
		expect(html).toMatch(/<li>Outer<ul>\s*<li>Inner<ul>\s*<li>Innermost<\/li>/);
		expect(html).toContain('<em>quite</em>');
	});

	it('shows raw HTML as text, so a tag-like heading reads as written', () => {
		expect(renderKeeperCode('## <Some Heading/>')).toBe('<h2>&lt;Some Heading/&gt;</h2>\n');
		const html = renderKeeperCode('<script>alert(1)</script>\n\nA <b onclick="x()">b</b>.');
		expect(html).not.toMatch(/<script|<b /);
		expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
		expect(html).toContain('&lt;b onclick=&quot;x()&quot;&gt;');
	});

	it('keeps a link or image only when its address is safe', () => {
		const html = renderKeeperCode(
			'[web](https://example.org) [here](/keeper) [mail](mailto:a@b.c) [bad](javascript:alert(1)) [far](//evil.test) ![pic](javascript:x)'
		);
		expect(html).toContain('<a href="https://example.org">web</a>');
		expect(html).toContain('<a href="/keeper">here</a>');
		expect(html).toContain('<a href="mailto:a@b.c">mail</a>');
		expect(html).not.toMatch(/javascript:|evil\.test|<img/);
		expect(html).toContain(' bad ');
		expect(html).toContain(' far ');
		expect(html).toContain(' pic');
	});
});

describe('the stored code', () => {
	it('is empty until first written', async () => {
		expect(await getKeeperCode()).toBeNull();
	});

	it('saves, renders, and records who wrote it', async () => {
		await saveKeeperCode('# First\r\nline\r\n', 'a');
		expect(await getKeeperCode()).toMatchObject({
			markdown: '# First\nline\n',
			html: '<h1>First</h1>\n<p>line</p>\n',
			updatedBy: 'Ada',
			updatedAt: expect.any(Date)
		});
	});

	it('replaces the one row on a later save', async () => {
		await saveKeeperCode('Second', 'b');
		expect(await getKeeperCode()).toMatchObject({ markdown: 'Second', updatedBy: 'Bo' });
		expect(await db.select().from(keeperCode)).toEqual([
			expect.objectContaining({ id: 1, createdBy: 'a', updatedBy: 'b' })
		]);
	});

	it('holds the table to a single row', async () => {
		await expect(db.insert(keeperCode).values({ id: 2, markdown: 'x' })).rejects.toThrow();
	});
});
