import { sourceName } from './bot-ui.mjs';

export function discordPasses(passes) {
  const title = passes.length === 1 ? '🎟 A fresh Claude Pro pass' : `🎟 ${passes.length} fresh Claude Pro passes`;
  const lines = passes.map(pass => `**${sourceName(pass.source)}** · <t:${Math.floor(Date.parse(pass.published) / 1000)}:R>\nOpen pass: <${pass.url}>\nSource: <${pass.source}>`);
  return `**${title}**\n\n${lines.join('\n\n')}\n\n7-day trial · Availability unverified`;
}

// Never throws: a Discord failure must not make the next run resend passes to Telegram.
export async function sendDiscord(content, request = fetch) {
  const url = process.env.DISCORD_WEBHOOK_URL?.trim();
  if (!url) return false;
  try {
    const response = await request(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, allowed_mentions: { parse: [] } }), signal: AbortSignal.timeout(15_000),
    });
    console.log(response.ok ? 'Discord message delivered' : `Discord delivery failed (HTTP ${response.status})`);
    return response.ok;
  } catch {
    // The exception can contain the secret webhook URL, so it is not logged.
    console.log('Discord delivery failed (request error)');
    return false;
  }
}
