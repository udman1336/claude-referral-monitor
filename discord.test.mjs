import test from 'node:test';
import assert from 'node:assert/strict';
import { discordPasses, sendDiscord } from './discord.mjs';

test('Discord alerts link every pass and fit the 2000 character limit', () => {
  const passes = Array.from({ length: 5 }, (_, index) => ({
    url: `https://claude.ai/referral/passCode${index}`,
    source: `https://www.reddit.com/r/ClaudeAI/comments/${'a'.repeat(120)}/${index}`,
    published: '2026-11-18T10:00:00Z',
  }));
  const content = discordPasses(passes);
  for (const pass of passes) assert.ok(content.includes(`<${pass.url}>`) && content.includes(`<${pass.source}>`));
  assert.ok(content.length <= 2000);
});

test('Discord is optional, and its failures neither throw nor log the webhook URL', async t => {
  const original = process.env.DISCORD_WEBHOOK_URL;
  t.after(() => { if (original === undefined) delete process.env.DISCORD_WEBHOOK_URL; else process.env.DISCORD_WEBHOOK_URL = original; });
  const log = t.mock.method(console, 'log', () => {});
  delete process.env.DISCORD_WEBHOOK_URL;
  assert.equal(await sendDiscord('x', () => assert.fail('must not send')), false);

  process.env.DISCORD_WEBHOOK_URL = 'https://discord.test/secret';
  let body;
  assert.equal(await sendDiscord('hello', async (url, options) => { body = JSON.parse(options.body); return { ok: true }; }), true);
  assert.deepEqual(body, { content: 'hello', allowed_mentions: { parse: [] } });
  assert.equal(await sendDiscord('x', async () => ({ ok: false, status: 404 })), false);
  assert.equal(await sendDiscord('x', async url => { throw new Error(url); }), false);
  assert.ok(!JSON.stringify(log.mock.calls.map(call => call.arguments)).includes('secret'));
});
