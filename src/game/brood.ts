/* The Borrowed Brood. Each tale opens partway through a battle. A choice
 * costs one turn, including the enemy's answers. A replay rebuilds the
 * position from the opening and the chosen indices, never a saved army. */
import type { OwnedStruct, PlayerState } from './empire';
import { typeOf, type Ambit, type StructType } from '../data/catalogue';
import { beastName } from '../lore';
import { forecast, reach, type Blow, type Forecast, type Shot } from './war';

export interface BroodChallenge {
  id: string;
  title: string;
  lesson: string;
  limit: number;
}

export interface BroodChoice {
  a: OwnedStruct;
  t: OwnedStruct;
  f: Forecast;
  label: string;
}

export interface Brood {
  challenge: BroodChallenge;
  ours: OwnedStruct[];
  theirs: OwnedStruct[];
  choices: BroodChoice[];
  path: number[];
  last: Blow | null;
  line: string;
  status: 'play' | 'won' | 'lost';
  stars: number;
}

type Fighter = [type: number, realm: Ambit, hearts?: number];
type Position = BroodChallenge & {
  opening: string;
  // Wyrm first. The other defenders guard it, even from another realm.
  ours: Fighter[];
  theirs: Fighter[];
  // An ordered hand of blows. Keep this order stable for shared replays.
  moves: (standing: (type: number) => boolean) => [striker: number, mark: number][];
};

const positions: Position[] = [
  {
    id: 'siren', title: 'The Siren’s Toll', limit: 3,
    opening: 'A Siren guards their Wyrm. In the Deeps her song strikes twice as hard.',
    lesson: 'Hit a guard directly to avoid drawing two answers.',
    ours: [[1, 'water'], [6, 'air']],
    theirs: [[1, 'water', 4], [12, 'water', 2]],
    moves: () => [[1, 1], [6, 1], [1, 12]],
  },
  {
    id: 'stone', title: 'The Hollow Crown', limit: 3,
    opening: 'A Stone Troll bars the way. A Moth Galleon watches from Starfall.',
    lesson: 'The Behemoth pierces stone-skin. A Treant’s boulder draws no reply.',
    ours: [[1, 'land'], [2, 'space'], [8, 'land']],
    theirs: [[1, 'land', 4], [9, 'land', 2], [4, 'space']],
    moves: standing => [[8, 1], [2, standing(9) ? 9 : 1], [1, 1]],
  },
  {
    id: 'gale', title: 'The Drowned Sky', limit: 3,
    opening: 'The Gryphon shields their Wyrm. A Drowned Wight hunts your Kraken from below.',
    lesson: 'Only a guard in the mark’s realm can block. Any guard in reach can strike back.',
    ours: [[1, 'air', 3], [11, 'water'], [5, 'air']],
    theirs: [[1, 'air', 2], [7, 'air', 2], [13, 'water', 2]],
    moves: standing => [[11, 13], [standing(7) && standing(13) ? 5 : 1, 1], [11, 1]],
  },
];

export const BROODS: BroodChallenge[] = positions.map(({ id, title, lesson, limit }) => ({ id, title, lesson, limit }));

// A live retune can change the catalogue in place. Keep the rules we
// entered with so the same choice always means the same blow on replay.
const rules = new Map<number, StructType>();
for (const p of positions) for (const [id] of [...p.ours, ...p.theirs]) {
  if (!rules.has(id)) rules.set(id, Object.freeze({ ...typeOf(id) }));
}

function muster(side: string, fighters: Fighter[]): OwnedStruct[] {
  return fighters.map(([typeId, ambit, hearts], slot) => {
    const type = rules.get(typeId)!;
    return {
      id: side + '-' + typeId, typeId, type, ambit, health: hearts ?? type.maxHealth, slot,
      built: true, online: true, hidden: false, destroyed: false, defenders: [], materialized: true, locked: false,
      status: 7, locationId: side, locationType: 'fleet', blockStartBuild: 0, blockStartOreMine: 0,
      blockStartOreRefine: 0, protectedStructIndex: 0, ore: 0,
    };
  });
}

const name = (id: number) => id === 1 ? 'Wyrm' : beastName(id);
const hearts = (n: number) => n === 1 ? '1 heart' : n + ' hearts';

function hand(p: Position, ours: OwnedStruct[], theirs: OwnedStruct[]): BroodChoice[] {
  // The forecast only needs the defending roster for these fleet marks.
  const owner = { structs: new Map(theirs.map(s => [s.id, s])) } as PlayerState;
  const choices: BroodChoice[] = [];
  const enemy = (type: number) => theirs.find(s => s.typeId === type && !s.destroyed);
  for (const [from, to] of p.moves(type => !!enemy(type))) {
    const a = ours.find(s => s.typeId === from && !s.destroyed), t = enemy(to);
    if (!a || !t) continue;
    const weapon = reach(a, t).weapon;
    const f = weapon && forecast(a, t, weapon, owner);
    // Every taught blow is certain. Never turn a chance into a promise if
    // the catalogue changes, or let the replay roll a second set of dice.
    if (!f || f.land !== 1 || f.dmg.min !== f.dmg.max) continue;
    choices.push({ a, t, f, label: name(from) + ' → ' + name(to) });
  }
  return choices;
}

function offer(p: Position, b: Brood) {
  b.choices = b.status === 'play' ? hand(p, b.ours, b.theirs) : [];
  if (b.status === 'play' && !b.choices.length) {
    b.status = 'lost';
    b.line = 'No certain blow remains. Try another battle.';
  }
}

function hurt(s: OwnedStruct, damage: number) {
  s.health = Math.max(0, s.health - damage);
  if (!s.health) {
    s.destroyed = true;
    s.online = false;
    s.status = 35;
  }
}

/** Reuse the battle's blow format for the staged strike, counter and fall. */
function strike({ a, t, f }: BroodChoice, key: string): Blow {
  const counters: Shot['counters'] = [];
  for (const { by, dmg, why } of f.back) {
    if (why !== 'guard' || !dmg || a.destroyed) continue;
    counters.push({ by: by.id, type: by.typeId, dmg });
    hurt(a, dmg);
  }
  const guard = a.destroyed ? undefined : f.guard;
  const damage = a.destroyed ? 0 : f.dmg.min;
  if (damage) hurt(f.hitsOn, damage);
  const back = a.destroyed || t.destroyed ? 0 : f.back.find(b => b.why === 'mark')?.dmg ?? 0;
  if (back) hurt(a, back);
  return {
    key, attackerId: a.id, attackerType: a.typeId, attackerOwner: a.locationId, guided: f.arm.guided,
    attackerFelled: a.destroyed, attackerHpAfter: a.health, attackerMax: a.type!.maxHealth, cannon: 0,
    shots: [{
      targetId: t.id, targetType: t.typeId, targetOwner: t.locationId, targetHpAfter: t.health,
      targetMax: t.type!.maxHealth, targetFelled: t.destroyed, evaded: false, hits: damage ? f.arm.shots : 0,
      blockerId: guard?.id, blockerType: guard?.typeId, blockerHpAfter: guard?.health, blockerFelled: !!guard?.destroyed,
      damage, stone: f.stone, cracked: f.cracks, counters, back,
    }],
  };
}

function retell(b: Blow) {
  const sh = b.shots[0], foe = name(sh.blockerType ?? sh.targetType);
  const answer = sh.counters.reduce((sum, c) => sum + c.dmg, sh.back);
  if (b.attackerFelled && !sh.hits) return 'Their guard fells your ' + name(b.attackerType) + ' before it can strike.';
  const impact = sh.blockerId
    ? `The ${foe} intercepts${sh.blockerFelled ? ' and falls' : ' and loses ' + hearts(sh.damage)}.`
    : sh.cracked ? 'The Behemoth cracks stone-skin and fells the Troll.'
    : sh.targetFelled ? `Their ${foe} falls.` : `Their ${foe} loses ${hearts(sh.damage)}.`;
  if (b.attackerFelled) return `${impact} Your ${name(b.attackerType)} falls to the reply.`;
  if (answer) return `${impact} Your ${name(b.attackerType)} takes ${hearts(answer)} in return.`;
  return impact + (sh.targetType === 1 && sh.targetFelled ? ' The sky is yours!' : ' Nothing strikes back.');
}

/** A path names zero-based choices in the hand at each step. A malformed
 * or outdated link always starts a fresh puzzle. No received hit points,
 * orders, scores or actor identities are trusted. */
export function brood(id?: string, path: readonly number[] = []): Brood {
  const p = positions.find(pos => pos.id === id) ?? positions[0];
  const challenge = BROODS[positions.indexOf(p)];
  const ours = muster('ours', p.ours), theirs = muster('theirs', p.theirs);
  theirs[0].defenders = theirs.slice(1).map(s => s.id);
  const battle: Brood = {
    challenge, ours, theirs, choices: [], path: [],
    last: null, line: p.opening, status: 'play', stars: 0,
  };
  offer(p, battle);
  if (!Array.isArray(path) || path.length > p.limit || (id !== undefined && id !== p.id)) return battle;
  let wounded = false;
  for (const i of path) {
    if (!Number.isInteger(i) || !battle.choices[i]) return brood(p.id);
    const move = battle.choices[i];
    battle.path.push(i);
    const before = move.a.health;
    battle.last = strike(move, p.id + '-' + battle.path.join(''));
    if (move.a.health < before) wounded = true;
    battle.line = retell(battle.last);
    theirs[0].defenders = theirs[0].defenders.filter(guard => theirs.some(s => s.id === guard && !s.destroyed));
    if (ours[0].destroyed) battle.status = 'lost';
    else if (theirs[0].destroyed) {
      battle.status = 'won';
      battle.stars = ours.some(s => s.destroyed) ? 1 : wounded ? 2 : 3;
    } else if (battle.path.length === p.limit) {
      battle.status = 'lost';
      battle.line = `Out of blows. Their Wyrm still has ${hearts(theirs[0].health)}.`;
    }
    offer(p, battle);
  }
  return battle;
}
