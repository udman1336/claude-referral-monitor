import { setTimeout as sleep } from 'node:timers/promises';
import { extractPasses, MAX_PASS_AGE_MS } from './parsers.mjs';

export function parseXPosts(posts, now = Date.now()) {
  return posts.flatMap(post => {
    // Treat post text as text. It must not become executable or synthetic HTML.
    const text = [post.text, ...(post.entities?.urls || [])].join('\n');
    const markup = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return extractPasses(markup, post.url, new Date(post.createdAt), now);
  });
}

export async function scanXSearch(apiKey, now = Date.now(), request = fetch, wait = sleep) {
  if (!apiKey) throw new Error('X keyword search needs the WEIR_API_KEY secret');
  const headers = { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' };
  async function api(path, body) {
    const response = await request(`https://api.weirapp.io/v1/${path}`, {
      method: body ? 'POST' : 'GET',
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) {
      const error = new Error(`X search provider returned HTTP ${response.status}`);
      error.status = response.status;
      error.freeQuotaExhausted = response.status === 402;
      const retryAfter = response.headers.get('retry-after');
      if (retryAfter) error.retryAt = /^\d+$/.test(retryAfter) ? now + Number(retryAfter) * 1000 : Date.parse(retryAfter);
      throw error;
    }
    return response.json();
  }

  // The provider turns free accounts away while X is busy, uncharged, and says when to retry.
  // Two short waits per scan stay well inside the five-minute job limit.
  let retries = 2;
  async function search(body) {
    try {
      return await api('x/search', body);
    } catch (error) {
      const delay = error.retryAt - now;
      if (error.status !== 429 || retries === 0 || !(delay <= 60_000)) throw error;
      retries -= 1;
      await wait(delay);
      return search(body);
    }
  }

  const usage = await api('usage');
  let freeRemaining = usage.data?.freeGrant?.remaining;
  if (!Number.isInteger(freeRemaining) || freeRemaining < 2) {
    const error = new Error('Free X search allowance is exhausted');
    error.freeQuotaExhausted = true;
    throw error;
  }

  const since = new Date(now - MAX_PASS_AGE_MS).toISOString();
  const until = new Date(now).toISOString();
  let cursor;
  const passes = [];
  for (let page = 0; page < 5; page += 1) {
    if (freeRemaining < 2) break;
    const searchBody = {
      query: 'url:claude.ai/referral -filter:nativeretweets',
      since,
      until,
      sort: 'latest',
      limit: 20,
      ...(cursor ? { cursor } : {}),
    };
    let data;
    try {
      data = await search(searchBody);
    } catch (error) {
      if (page > 0 && (error.budgetPaused || error.status === 429)) break;
      throw error;
    }
    if (!Array.isArray(data.data)) throw new Error('X search response is missing posts');
    passes.push(...parseXPosts(data.data, now));
    freeRemaining -= 1 + data.data.length;
    cursor = data.meta?.nextCursor;
    if (!cursor) break;
  }
  return passes;
}
