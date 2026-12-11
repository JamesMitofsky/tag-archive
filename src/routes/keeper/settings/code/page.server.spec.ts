import { beforeAll, describe, expect, it, vi } from 'vitest';

await vi.hoisted(async () => {
	const { useTestDatabaseUrl } = await import('#lib/server/db/testing.ts');
	useTestDatabaseUrl();
});
vi.mock('$app/env/private', async () => (await import('#lib/testing/env.ts')).privateEnv());

const { migrateTestDatabase } = await import('#lib/server/db/testing.ts');
const { db } = await import('#lib/server/db/index.ts');
const { user } = await import('#lib/server/db/auth.schema.ts');
const { getKeeperCode, MAX_KEEPER_CODE_LENGTH } = await import('#lib/server/keeperCode.ts');
const { actions, load } = await import('./+page.server');

beforeAll(async () => {
	await migrateTestDatabase();
	await db.insert(user).values({ id: 'a', name: 'Ada', email: 'a@test', role: 'admin' });
});

const admin = { user: { id: 'a', email: 'a@test', role: 'admin' } };
const contributor = { user: { id: 'c', email: 'c@test', role: 'contributor' } };
// hooks.server.ts never puts a listener on `locals.user` (see #lib/roles).
const listener = { listener: { id: 'l', email: 'l@test', role: 'listener' } };

async function attempt(run: () => unknown) {
	try {
		return { result: await run() };
	} catch (thrown) {
		return { thrown };
	}
}

function save(markdown: string | null, locals: object = admin) {
	const body = new FormData();
	if (markdown !== null) body.set('markdown', markdown);
	const request = new Request('https://archive.test/keeper/settings/code', {
		method: 'POST',
		body
	});
	return attempt(() => actions.save({ request, locals } as never));
}

const bounced = { thrown: expect.objectContaining({ status: 303, location: '/keeper' }) };

describe('/keeper/settings/code', () => {
	it('sends everyone but an admin back to the hub, on the load and on save', async () => {
		for (const locals of [contributor, listener, {}]) {
			expect(await attempt(() => load({ locals } as never))).toEqual(bounced);
			expect(await save('# Sneaky', locals)).toEqual(bounced);
		}
		expect(await getKeeperCode()).toBeNull();
	});

	it('offers an admin an empty page before the code is written', async () => {
		expect(await attempt(() => load({ locals: admin } as never))).toEqual({
			result: { code: null, maxLength: MAX_KEEPER_CODE_LENGTH }
		});
	});

	it('saves an admin’s code and shows it rendered', async () => {
		expect(await save('# Title\r\n\r\nBody')).toEqual({ result: { saved: true } });
		expect(await attempt(() => load({ locals: admin } as never))).toMatchObject({
			result: {
				code: {
					markdown: '# Title\n\nBody',
					html: '<h1>Title</h1>\n<p>Body</p>\n',
					updatedBy: 'Ada'
				}
			}
		});
	});

	it('refuses a missing or overlong code, handing back what was sent', async () => {
		expect(await save(null)).toMatchObject({ result: { status: 400 } });
		const long = 'x'.repeat(MAX_KEEPER_CODE_LENGTH + 1);
		expect(await save(long)).toMatchObject({
			result: { status: 400, data: { markdown: long, error: expect.any(String) } }
		});
		expect(await getKeeperCode()).toMatchObject({ markdown: '# Title\n\nBody' });
	});
});
