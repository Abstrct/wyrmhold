/* Becoming a commander: join a guild (the guild's signer creates your player on chain from a
 * signed request), then claim a planet. Also how replicants are born — the same signup at
 * another HD index.
 *
 * Signup goes through the guild API (POST /api/auth/signup with a signature over
 * `GUILD{guildId}ADDRESS{address}NONCE{proxyNonce}`); the guild's transaction agent then
 * broadcasts MsgGuildMembershipJoinProxy. The new player id appears on chain a block or few later. */
import { wallet } from '../wallet/wallet';
import { txq } from '../wallet/queue';
import { lcd, num } from '../chain/lcd';
import { sleep } from '../core/util';
import { relayFetch, RELAY_BASE } from '../guild/relay';
import { guilds, guildApiBase } from '../guild/directory';

export { relaySession } from '../guild/relay';

export interface GuildEntry {
  id: string;
  chain: { owner: string; joinInfusionMinimum: string; entrySubstationId: string; primaryReactorId: string; endpoint: string };
  meta: { name?: string; tag?: string; description?: string; logo?: string; website?: string; webapp?: string } | null;
  services: { guild_api: string | null; grass: string | null; matrix: string | null } | null;
  error: string | null;
}

/** The guild directory (one cache for the whole client: src/guild/directory.ts). */
export function relayGuilds(): Promise<GuildEntry[]> {
  return guilds() as unknown as Promise<GuildEntry[]>;
}

/** A call to a guild's own API: through the relay when there is one, else straight to the address
 * its guild.json names (which works only if that host sends CORS). */
export async function guildApi<T = unknown>(guildId: string, path: string, init: RequestInit = {}): Promise<{ status: number; success: boolean; data: T; errors: Record<string, string> }> {
  const rest = path.replace(/^\//, '');
  const headers = { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers || {}) };
  let r: Response;
  if (RELAY_BASE !== null) r = await relayFetch(`/__relay/guild/${guildId}/api/${rest}`, { ...init, headers });
  else {
    const base = await guildApiBase(guildId);
    if (!base) throw new Error('This coven’s hall can’t be reached from here. Choose another coven.');
    try { r = await fetch(base + rest, { ...init, headers, credentials: 'omit', referrerPolicy: 'no-referrer' }); }
    catch { throw new Error('This coven’s hall did not answer. Try again in a moment, or choose another coven.'); }
  }
  let j: { success?: boolean; data?: T; errors?: Record<string, string> } = {};
  try { j = await r.json(); } catch { /* not json */ }
  return { status: r.status, success: !!j.success, data: j.data as T, errors: (j.errors && typeof j.errors === 'object' && !Array.isArray(j.errors) ? j.errors : {}) };
}

/** Sign up account `index` with guild `guildId` under `username`; resolves with the new player id. */
export async function joinGuild(index: number, guildId: string, username: string, onStep: (s: string) => void = () => {}): Promise<string> {
  const acct = wallet.account(index);
  if (!acct) throw new Error('No such account');
  onStep('Reading the ledger');
  const known = await lcd.address(acct.address).catch(() => null);
  if (known?.playerId && known.playerId !== '1-0') { wallet.setAccount(index, { playerId: known.playerId }); return known.playerId; }
  // A fresh address has proxyNonce 0; the chain checks the nonce it holds.
  const message = `GUILD${guildId}ADDRESS${acct.address}NONCE0`;
  const sig = wallet.signMessage(index, message);
  onStep('Sending your sealed request to the coven');
  const r = await guildApi(guildId, 'auth/signup', {
    method: 'POST',
    body: JSON.stringify({ primary_address: sig.address, signature: sig.signature, pubkey: sig.pubkey, guild_id: guildId, username }),
  });
  if (!(r.status === 202 || r.success || /exist/i.test(Object.values(r.errors).join(' ')))) {
    throw new Error('The coven refused you: ' + (Object.values(r.errors).join('; ') || `HTTP ${r.status}`));
  }
  onStep('Waiting for the coven’s scribe to write you into the ledger');
  for (let i = 0; i < 40; i++) {
    await sleep(i < 5 ? 3000 : 6000);
    const a = await lcd.address(acct.address).catch(() => null);
    if (a?.playerId && a.playerId !== '1-0') {
      wallet.setAccount(index, { playerId: a.playerId });
      onStep(`You are ${a.playerId}`);
      return a.playerId;
    }
  }
  throw new Error('The coven took your oath, but no warden appeared in 4 minutes. It may yet — look again soon.');
}

/** Only the first isle can be claimed without discussing what would be lost.
 * A resumed oath or a retry can arrive long after an isle was granted. */
export async function explore(index: number, playerId: string, current: () => boolean = () => true) {
  const row = await lcd.player(playerId).catch(() => null);
  if (!current()) return null;
  if (row?.Player?.id !== playerId || typeof row.Player.planetId !== 'string') {
    throw new Error('The ledger did not say whether you already have an isle. Try again in a moment.');
  }
  if (row.Player.planetId) return null;
  if (!wallet.unlocked || wallet.account(index)?.playerId !== playerId) {
    throw new Error('Return to your soulstone and unseal it before seeking your isle.');
  }
  if (txq.active.some(j => j.playerId === playerId && j.msgs.some(m => m.typeUrl.endsWith('MsgPlanetExplore')))) return null;
  return txq.enqueue({ typeUrl: '/structs.structs.MsgPlanetExplore', value: { playerId } }, { account: index, playerId, label: 'Find your first isle', source: 'you' });
}

/** Whether the player's current planet still has ore to take. */
export async function planetSpent(planetId: string): Promise<boolean> {
  if (!planetId) return true;
  // A read failure is "don't know", never "spent": exploring on a hiccup abandons a planet.
  const p = await lcd.planet(planetId).catch(() => undefined);
  if (p === undefined) return false;
  return !p || p.Planet.status === 'complete' || num(p.gridAttributes?.ore) <= 0;
}
