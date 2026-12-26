import test from 'node:test';
import assert from 'node:assert/strict';
import { parseXPosts, scanXSearch } from './x-search.mjs';

const now = Date.parse('2026-11-18T10:00:00Z');
const post = (name, code) => ({
  text: 'Claude guest pass https://t.co/example',
  url: `https://x.com/${name}/status/1234567890`,
  createdAt: '2026-11-18T09:59:30Z',
  entities: { urls: [`https://claude.ai/referral/${code}?s=ios`] },
});

test('X search accepts any author and reads expanded URLs', () => {
  const passes = parseXPosts([post('firstTimeSharer', 'freshCode1'), post('anotherUser', 'freshCode2')], now);
  assert.deepEqual(passes.map(pass => pass.code), ['freshCode1', 'freshCode2']);
  assert.equal(passes[0].source, 'https://x.com/firstTimeSharer/status/1234567890');
});

test('X search uses keywords without account restrictions and follows pagination', async () => {
  const calls = [];
  const request = async (url, options) => {
    if (url.endsWith('/usage')) return Response.json({ data: { freeGrant: { remaining: 100 } } });
    const body = JSON.parse(options.body);
    calls.push(body);
    return body.cursor ? Response.json({ data: [post('newUser', 'freshCode2')], meta: {} }) : Response.json({ data: [post('anyUser', 'freshCode1')], meta: { nextCursor: 'page-two' } });
  };
  const passes = await scanXSearch('test-key', now, request);
  assert.equal(passes.length, 2);
  assert.equal(calls[0].query, 'url:claude.ai/referral -filter:nativeretweets');
  assert.equal(calls[0].since, '2026-11-18T09:20:00.000Z');
  assert.equal(calls[0].fromUsers, undefined);
  assert.equal(calls[1].cursor, 'page-two');
});

test('X search refuses to use a paid balance after free credits run out', async () => {
  let calls = 0;
  const request = async () => {
    calls += 1;
    return Response.json({ data: { available: 50_000, freeGrant: { remaining: 0 } } });
  };
  await assert.rejects(scanXSearch('test-key', now, request), /free.*exhausted/i);
  assert.equal(calls, 1);
});

const busy = (seconds, status = 429) => new Response('{}', { status, headers: { 'retry-after': String(seconds) } });

async function scanWith(...responses) {
  const waits = [];
  const request = async url => url.endsWith('/usage')
    ? Response.json({ data: { freeGrant: { remaining: 100 } } })
    : responses.shift();
  const result = await scanXSearch('test-key', now, request, async ms => { waits.push(ms); }).catch(error => error);
  return { result, waits, unused: responses.length };
}

test('X search waits out a short busy spell and retries', async () => {
  const { result, waits } = await scanWith(busy(5), busy(10), Response.json({ data: [post('anyUser', 'freshCode1')], meta: {} }));
  assert.deepEqual(result.map(pass => pass.code), ['freshCode1']);
  assert.deepEqual(waits, [5_000, 10_000]);
});

test('X search gives up after two retries, a long wait, no stated wait, or another error', async () => {
  const exhausted = await scanWith(busy(5), busy(5), busy(5), busy(5));
  assert.equal(exhausted.result.status, 429);
  assert.equal(exhausted.unused, 1);
  for (const response of [busy(600), new Response('{}', { status: 429 }), busy(5, 503)]) {
    const { result, waits } = await scanWith(response);
    assert.ok(result instanceof Error);
    assert.deepEqual(waits, []);
  }
});

test('X search keeps earlier pages when a later page is refused', async () => {
  const { result } = await scanWith(Response.json({ data: [post('anyUser', 'freshCode1')], meta: { nextCursor: 'two' } }), busy(600));
  assert.deepEqual(result.map(pass => pass.code), ['freshCode1']);
});
