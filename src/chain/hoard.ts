/* A warden's alpha since ledger v0.22.0.
 *
 * The ledger keeps a player's alpha in a vault of its own (`/structs/vault/{playerId}`), an account
 * apart from every soulstone address. Brewed alpha lands there; summonings, feeding and tithes spend
 * from there. (Not to be confused with this client's own vault, where the soulstone's phrase sleeps.)
 * A soulstone address can still hold alpha: whatever was sent to it, or what stayed when the vaults
 * came. That is "retained" alpha, and the warden's key can move it.
 *
 * A spend draws on the vault first. Only the shortfall is collected from the soulstone's address,
 * by a send into the vault in the same rite as the spend, so the two land or fail together: never
 * a separate sweep. Tithes made before the vaults came rest at the soulstone's address; new ones
 * rest at the vault. Unbinding takes from the vault's tithe first, then the old one.
 *
 * Everything here is read from the node right before a rite is sealed (the queue calls `prepare`
 * at every signing). The empire's copy and the Guild API only paint the page. */
import { lcd } from './lcd';
import type { Msg } from '../wallet/encode';

const M = (name: string, value: Record<string, unknown>): Msg => ({ typeUrl: `/structs.structs.${name}`, value });
const ualpha = (n: bigint) => ({ denom: 'ualpha', amount: n.toString() });

/** What a rite will spend, kept as intent so its messages are built from the ledger at sealing time. */
export type Spend =
  | { kind: 'tithe'; validator: string; amount: string }
  | { kind: 'unbind'; validator: string; amount: string }
  | { kind: 'feed'; structId: string; amount: string }
  /** `to` is a warden (their vault receives it) or a literal address (it receives it there). */
  | { kind: 'send'; to: string; amount: string };

/** A refusal no retry can fix: the warden hasn't that much. */
export class NotEnough extends Error {}

const vaults = new Map<string, Promise<string>>();

/** The address of a warden's vault. It never changes, so it is asked once. */
export function vaultOf(playerId: string): Promise<string> {
  let v = vaults.get(playerId);
  if (!v) {
    v = lcd.vault(playerId).then((r) => {
      if (r.ownerId !== playerId || !/^structs1[02-9ac-hj-np-z]{38,58}$/.test(r.address)) throw new Error('The ledger named no vault for this warden');
      return r.address;
    });
    v.catch(() => vaults.delete(playerId));
    vaults.set(playerId, v);
  }
  return v;
}

/** The vault's spendable alpha and the soulstone address's own, read together. */
export async function purse(playerId: string, address: string) {
  const vault = await vaultOf(playerId);
  const [inVault, retained] = await Promise.all([lcd.spendable(vault), vault === address ? Promise.resolve(0n) : lcd.spendable(address)]);
  return { vault, inVault, retained };
}

/** The send that brings `need` into the vault: nothing when it holds enough already, else exactly the
 * shortfall from the soulstone's address. */
function topUp(address: string, p: Awaited<ReturnType<typeof purse>>, need: bigint): Msg[] {
  if (p.inVault >= need) return [];
  const short = need - p.inVault;
  if (p.retained < short) throw new NotEnough('Not enough alpha for that');
  return [M('MsgPlayerSend', { creator: address, from_address: address, to_address: p.vault, amount: [ualpha(short)] })];
}

/** The spend's own message, as it reads before the ledger is asked (what the queue shows and keeps). */
export function headline(playerId: string, address: string, s: Spend): Msg {
  const n = BigInt(s.amount);
  switch (s.kind) {
    // An empty delegator with the warden as owner selects the warden's vault.
    case 'tithe': return M('MsgReactorInfuse', { creator: address, ownerId: playerId, validator_address: s.validator, amount: ualpha(n) });
    case 'unbind': return M('MsgReactorDefuse', { creator: address, ownerId: playerId, validator_address: s.validator, amount: ualpha(n) });
    case 'feed': return M('MsgStructGeneratorInfuse', { creator: address, structId: s.structId, infuseAmount: `${n}ualpha` });
    case 'send': return /^1-\d+$/.test(s.to)
      ? M('MsgVaultSend', { creator: address, ownerId: playerId, recipientOwnerId: s.to, amount: [ualpha(n)] })
      : M('MsgPlayerSend', { creator: address, from_address: address, to_address: s.to, amount: [ualpha(n)] });
  }
}

/** The whole rite for a spend, from what the ledger holds now. One atomic group, or a refusal. */
export async function prepare(playerId: string, address: string, s: Spend): Promise<Msg[]> {
  const need = BigInt(s.amount);
  if (need <= 0n) throw new NotEnough('Nothing to give');
  if (s.kind === 'unbind') return unbind(playerId, address, s.validator, need);
  const p = await purse(playerId, address);
  if (s.kind === 'send' && !/^1-\d+$/.test(s.to)) {
    // To an address: from the vault when it can pay, straight from the soulstone's when the vault is empty.
    if (p.inVault === 0n && p.retained >= need) return [headline(playerId, address, s)];
    return [...topUp(address, p, need), M('MsgPlayerSend', { creator: address, from_address: p.vault, to_address: s.to, amount: [ualpha(need)] })];
  }
  return [...topUp(address, p, need), headline(playerId, address, s)];
}

/** Unbind `need` from one wellspring: the vault's tithe first, then the soulstone address's. A tithe
 * with every unbonding slot in use can't give more until one finishes. */
async function unbind(playerId: string, address: string, validator: string, need: bigint): Promise<Msg[]> {
  const [vault, params] = await Promise.all([vaultOf(playerId), lcd.stakingParams()]);
  const legs: Msg[] = [];
  let left = need;
  for (const at of vault === address ? [vault] : [vault, address]) {
    if (!left) break;
    const [staked, running] = await Promise.all([lcd.delegation(validator, at), lcd.unbondings(validator, at)]);
    if (!staked || running >= params.max_entries) continue;
    const take = staked < left ? staked : left;
    legs.push(M('MsgReactorDefuse', at === vault
      ? { creator: address, ownerId: playerId, validator_address: validator, amount: ualpha(take) }
      : { creator: address, delegator_address: at, validator_address: validator, amount: ualpha(take) }));
    left -= take;
  }
  if (left) throw new NotEnough('Not that much is tithed there that can be unbound now');
  return legs;
}
