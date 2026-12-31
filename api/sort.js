/* Sends one part of an imported file to Claude, which sorts its text into the board's fields. Nothing is stored. */
import Anthropic from '@anthropic-ai/sdk';
import { signedIn, json, ownSite } from '../lib/auth.js';
export async function POST(req) {
  if (!ownSite(req)) return json({ error: 'origin' }, 403);
  if (!signedIn(req)) return json({ error: 'session_expired' }, 401);
  if (!process.env.ANTHROPIC_API_KEY) return json({ error: 'sampling_disabled' }, 503);
  const { prompt, images = [] } = await req.json().catch(() => ({}));
  if (typeof prompt !== 'string' || !prompt || prompt.length > 60000 || !Array.isArray(images) || images.length > 4 || images.some(i => typeof i !== 'string')) return json({ error: 'invalid_request' }, 400);
  const content = [...images.map(data => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })), { type: 'text', text: prompt }];
  try {
    const msg = await new Anthropic().beta.messages.stream({
      model: 'claude-opus-5-6', max_tokens: 64000, output_config: { effort: 'medium' },
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      messages: [{ role: 'user', content }],
    }, { signal: req.signal }).finalMessage();
    if (msg.stop_reason === 'refusal') return json({ error: 'refused' }, 422);
    if (msg.stop_reason === 'max_tokens') return json({ error: 'invalid_json' }, 422);
    return json({ text: msg.content.filter(b => b.type === 'text').map(b => b.text).join('') });
  } catch (e) {
    console.error('sort', e?.status, e?.name);
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return json({ error: 'sampling_disabled' }, 502);
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'rate_limited' }, 429);
    return json({ error: 'upstream_error' }, 502);
  }
}
