import { sourceName } from './bot-ui.mjs';

const profileUserId = '1455600089719504950';

export function discordPasses(passes) {
  const title = passes.length === 1 ? '🎟 A fresh Claude Pro pass' : `🎟 ${passes.length} fresh Claude Pro passes`;
  const lines = passes.map(pass => `**${sourceName(pass.source)}** · <t:${Math.floor(Date.parse(pass.published) / 1000)}:R>\nOpen pass: <${pass.url}>\nSource: <${pass.source}>`);
  return `**${title}**\n\n${lines.join('\n\n')}\n\n7-day trial · Availability unverified`;
}

// Discord only allows user lookups with a bot token. Without one, or on any failure,
// alerts use the name and avatar set on the webhook itself.
async function profile(request) {
  const token = process.env.DISCORD_BOT_TOKEN?.trim();
  if (!token) return {};
  try {
    const response = await request(`https://discord.com/api/v10/users/${profileUserId}`, {
      headers: { Authorization: `Bot ${token}`, 'User-Agent': 'DiscordBot (https://discord.com, 1.0)' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      console.log(`Discord profile lookup failed (HTTP ${response.status})`);
      return {};
    }
    const user = await response.json();
    return {
      // Discord rejects webhook messages whose name contains these words.
      ...(user.global_name && !/discord|clyde/i.test(user.global_name) && { username: user.global_name }),
      ...(user.avatar && { avatar_url: `https://cdn.discordapp.com/avatars/${profileUserId}/${user.avatar}.png?size=256` }),
    };
  } catch {
    console.log('Discord profile lookup failed (request error)');
    return {};
  }
}

// Never throws: a Discord failure must not make the next run resend passes to Telegram.
export async function sendDiscord(content, request = fetch) {
  const url = process.env.DISCORD_WEBHOOK_URL?.trim();
  if (!url) return false;
  const identity = await profile(request);
  try {
    const response = await request(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...identity, content, allowed_mentions: { parse: [] } }), signal: AbortSignal.timeout(15_000),
    });
    console.log(response.ok ? 'Discord message delivered' : `Discord delivery failed (HTTP ${response.status})`);
    return response.ok;
  } catch {
    // The exception can contain the secret webhook URL, so it is not logged.
    console.log('Discord delivery failed (request error)');
    return false;
  }
}
