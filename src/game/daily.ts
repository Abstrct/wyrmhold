/* The daily work of the Root Delver and the Dawn Cauldron (ledger v0.24.0).
 *
 * Each proves one step a day, and only once woken for it that day: three days running lift a sheaf of
 * wildroot, six brew one into alpha. A step done puts it to rest until the day turns (midnight UTC, by the
 * ledger's own clock); a day missed sends it back to the first. This module says where one stands, for
 * every screen to tell alike. */
import type { DailyRig, OwnedStruct, PlayerState } from './empire';
import type { StructType } from '../data/catalogue';
import { num } from '../chain/lcd';
import { live } from '../chain/live';
import { fmtMana } from '../lore';

export type RigKind = 'mine' | 'refine';
export const rigKind = (t: StructType | undefined): RigKind | null =>
  !t ? null : t.planetaryMining && t.planetaryMining !== 'noPlanetaryMining' ? 'mine' : t.planetaryRefinery && t.planetaryRefinery !== 'noPlanetaryRefinery' ? 'refine' : null;

export interface RigDay {
  kind: RigKind;
  /** working: woken, its chant is sung · done: rests until the day turns · idle: may be woken now ·
   * barred: nothing for it to work on · unknown: the ledger did not say. */
  state: 'working' | 'done' | 'idle' | 'barred' | 'unknown';
  /** The day this is, of how many in a run. */
  day: number; of: number;
  /** Where it stands, in a sentence or two. */
  line: string;
  /** Idle, but the hold has not the spare mana it drinks while it works. */
  short?: boolean;
}

/** "7 PM", in the warden's own time. */
export function dayTurns(deadline: number): string {
  const d = new Date(deadline);
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: d.getMinutes() ? '2-digit' : undefined }).replace(/\u202f/g, ' ');
}

/** Where a Delver or Cauldron stands today, or null for anything else (or one still being summoned). */
export function rigDay(p: PlayerState, s: OwnedStruct): RigDay | null {
  const kind = rigKind(s.type);
  if (!kind || !s.built || s.destroyed) return null;
  const d = p.daily, dig = kind === 'mine';
  const checking = (line: string): RigDay => ({ kind, state: 'unknown', day: 0, of: 0, line });
  if (!d || p.restored) return checking('Read today’s work from the ledger before changing this hallow.');
  if (live.now() >= d.deadline) return checking('The day has turned. Check today’s work before waking this hallow.');
  const r: DailyRig = d[kind], at = dayTurns(d.deadline), own = r.structId === s.id;
  if ((r.doneToday && r.job) || s.locationId !== p.planetId)
    return checking('The ledger has not confirmed today’s work for this hallow.');
  const yields = dig ? 'a sheaf of wildroot comes up' : 'a sheaf becomes alpha';
  if (own && s.online && r.job) return { kind, state: 'working', day: r.job.step, of: r.of,
    line: `Day ${r.job.step} of ${r.of}. ${r.job.step === r.of ? `When today’s chant lands, ${yields}.` : `Today’s chant must land before the day turns at ${at}.`}` };
  if (r.doneToday) return { kind, state: 'done', day: r.kept || r.of, of: r.of,
    line: r.kept ? `Day ${r.kept} of ${r.of} is done. Wake it again once the day turns at ${at}, or the run starts over.` : `Its run is done${dig ? ': a sheaf came up' : ': a sheaf became alpha'}. A new one can begin once the day turns at ${at}.` };
  if (s.online || (own && r.job) || (dig && p.planet?.gridAttributes?.ore == null && p.planet?.Planet.status !== 'complete'))
    return checking('The ledger has not confirmed today’s work for this hallow.');
  const day = own ? r.next : 1;
  if (dig ? num(p.planet?.gridAttributes?.ore) <= 0 : p.ore <= 0) return { kind, state: 'barred', day, of: r.of,
    line: dig ? 'No wildroot is left in the ground for it to dig.' : 'It has no wildroot to brew. It works on a sheaf in your stores.' };
  // the ledger books its whole drink the moment it wakes, and refuses if that much is not spare
  const spare = p.capacity + p.connectionCapacity - p.load - p.structsLoad, drink = BigInt(s.type!.passiveDraw);
  if (spare < drink) return { kind, state: 'idle', day, of: r.of, short: true,
    line: `It waits for day ${day} of ${r.of}, but drinks ${fmtMana(drink)} mana while it works and you have ${fmtMana(spare > 0n ? spare : 0n)} spare. Let something slumber, or raise your flow.` };
  return { kind, state: 'idle', day, of: r.of,
    line: day > 1 ? `Wake it for day ${day} of ${r.of} before the day turns at ${at}, or the run starts over.` : `Wake it to begin. It works one step a day: ${r.of} days running, and ${yields}.` };
}

/** Its state in a word or two, as the roster says it. */
export const RIG_WORD: Record<RigKind, Record<RigDay['state'], string>> = {
  mine: { working: 'Delving', done: 'Done for today', idle: 'Waits to be woken', barred: 'Nothing to dig', unknown: 'Checking' },
  refine: { working: 'Brewing', done: 'Done for today', idle: 'Waits to be woken', barred: 'Nothing to brew', unknown: 'Checking' },
};
