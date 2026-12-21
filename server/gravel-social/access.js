// The dashboard's sign-in check. Cloudflare Access stands in front of the dashboard, emails a one-time
// code to approved people, and attaches a signed token to each request it lets through. We check that
// token again here, so the dashboard stays closed if Access is ever removed or misconfigured.
// With no team domain or audience set, nobody gets in. Adapted from SurgeryVolume's ops/traffic-page.
const KEY_TTL_MS = 60 * 60 * 1000;
let cache = { team: '', at: 0, keys: [] };

const bytes = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4)), (ch) => ch.charCodeAt(0));
const json = (text) => JSON.parse(new TextDecoder().decode(bytes(text)));

async function signingKeys(c, team, fresh) {
  if (!fresh && cache.team === team && c.now() - cache.at < KEY_TTL_MS && cache.keys.length) return cache.keys;
  const r = await c.fetch(`https://${team}/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error(`Access keys returned ${r.status}`);
  cache = { team, at: c.now(), keys: (await r.json()).keys || [] };
  return cache.keys;
}

// Returns the signed-in email address, or '' to refuse.
export async function signedInEmail(c, request) {
  // Local testing only: this name is set on Forest's computer and works only on that computer.
  if (c.env.DEV_ADMIN_EMAIL && ['localhost', '127.0.0.1'].includes(new URL(request.url).hostname)) return c.env.DEV_ADMIN_EMAIL;

  const team = String(c.env.ACCESS_TEAM_DOMAIN || '').trim().toLowerCase();
  const aud = String(c.env.ACCESS_AUD || '').trim();
  const parts = (request.headers.get('Cf-Access-Jwt-Assertion') || '').split('.');
  if (!aud || !/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) || parts.length !== 3) return '';
  try {
    const header = json(parts[0]);
    const claims = json(parts[1]);
    if (header.alg !== 'RS256') return '';
    const find = (keys) => keys.find((k) => k.kid === header.kid);
    const jwk = find(await signingKeys(c, team)) || find(await signingKeys(c, team, true));
    if (!jwk) return '';
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, bytes(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`))) return '';
    const nowS = c.now() / 1000;
    if (![claims.aud].flat().includes(aud) || claims.iss !== `https://${team}`) return '';
    if (!(claims.exp > nowS) || (claims.nbf && claims.nbf > nowS + 60)) return '';
    return String(claims.email || '').toLowerCase();
  } catch {
    return '';
  }
}
