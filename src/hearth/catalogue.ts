import { STATUS_FLAGS as flags } from '../chain/status.ts';

/** Titles and unlocks stay small enough to use on the Hold and on a link card.
 * A game is loaded only when its own page opens. */
export const games = [
  { slug:'amber', title:'The Amber Thread', type:14, art:0, gold:'#ffd482', artName:'The oldest root', pitch:'Part the roots and carry a sunbeam down to the sleeping amber.' },
  { slug:'moon', title:'Moonwake', type:17, art:1, gold:'#c1ceff', artName:'The little moon', pitch:'Draw the moon’s veil across a volley of seeking blows.' },
  { slug:'carry', title:'The Long Carry', type:9, art:2, gold:'#cde79d', artName:'The wildroot road', pitch:'Heave a cart of wildroot through falling fire. Dare you take three bundles?' },
  { slug:'simmer', title:'The Third Simmer', type:15, art:3, gold:'#ffbd9d', artName:'Three hungry hearths', pitch:'Brew the draughts of three impatient hearths before the pots boil over.' },
  { slug:'storm', title:'Stormcall', type:19, art:4, gold:'#aee1ff', artName:'Seven squalls', pitch:'Call lightning from the Spire to turn back seven waves of raiders.' },
  { slug:'tide', title:'The Answering Tide', type:12, art:5, gold:'#84eed2', artName:'A song of salt', pitch:'Sing back the mirror of each wave until the bay falls still.' },
  { slug:'weave', title:'The Loose Weave', type:21, art:6, gold:'#ddbcff', artName:'Knots of light', pitch:'Lead a wisp among the ruins and mend five broken leylines.' },
  { slug:'dust', title:'Dust of Ages', type:18, art:7, gold:'#fae2ab', artName:'The buried sky', pitch:'Guide a golden beetle through the sleeping vault and uncover a hidden mural.' },
  { slug:'flame', title:'The False Flame', type:16, art:8, gold:'#ffae87', artName:'A keeper’s vigil', pitch:'One flame in the ward has learned to lie. Find the impostors before dawn.' },
] as const;
export type Tale = typeof games[number];

export const gameOf = (type: number) => games.find(g => g.type === type);
export const hearthPath = (tale: Tale) => '/hearth/' + tale.slug;

export interface Home {
  playerId: string;
  restored?: boolean;
  structs: ReadonlyMap<string, {typeId:number; status:number}>;
}
const required=flags.materialized | flags.built;
const absent=flags.destroyed | flags.stored | flags.shippedOut;
export const present = (s:{status:number}) => (s.status & required)===required && !(s.status & absent);
export function earned(home: Home | null, warden: string, type: number) {
  return !!warden && !!home && home.playerId===warden && !home.restored &&
    Array.from(home.structs.values()).some(s=>s.typeId===type && present(s));
}

// Kept in memory only. A trip back never opens the summoning dialog.
let trail: {warden:string; id:string} | undefined;
export function rememberCard(warden: string, id: string) { trail={warden,id}; }
export function returnCard(warden?: string) {
  const previous=trail;
  trail=undefined;
  return previous && previous.warden===warden ? previous.id : undefined;
}
