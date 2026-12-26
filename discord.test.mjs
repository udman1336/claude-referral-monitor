import test from 'node:test';
import assert from 'node:assert/strict';
import { discordPasses, sendDiscord } from './discord.mjs';

function restoreEnv(t) {
  const original = { ...process.env };
  t.after(() => { process.env = original; });
}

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
  restoreEnv(t);
  delete process.env.DISCORD_BOT_TOKEN;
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

test('Discord alerts copy the global name and avatar, and still send when the lookup fails', async t => {
  restoreEnv(t);
  t.mock.method(console, 'log', () => {});
  process.env.DISCORD_WEBHOOK_URL = 'https://discord.test/secret';
  process.env.DISCORD_BOT_TOKEN = 'token';
  const send = async lookup => {
    let body;
    const sent = await sendDiscord('hello', async (url, options) => {
      if (options.method !== 'POST') return lookup();
      body = JSON.parse(options.body);
      return { ok: true };
    });
    assert.equal(sent, true);
    return body;
  };
  const user = data => () => ({ ok: true, json: async () => ({ username: 'handle', ...data }) });

  const copied = await send(user({ global_name: 'Shown Name', avatar: 'abc' }));
  assert.equal(copied.username, 'Shown Name');
  assert.equal(copied.avatar_url, 'https://cdn.discordapp.com/avatars/1455600089719504950/abc.png?size=256');
  const plain = { content: 'hello', allowed_mentions: { parse: [] } };
  assert.deepEqual(await send(user({ global_name: null, avatar: null })), plain);
  assert.deepEqual(await send(user({ global_name: 'My Discord', avatar: null })), plain);
  assert.deepEqual(await send(() => ({ ok: false, status: 401 })), plain);
  assert.deepEqual(await send(() => { throw new Error('offline'); }), plain);
});
