/* How long a bell (a block) lasts. The ledger's pace changes: it was about six seconds, and since
 * late 2026 the public testnet strikes every 1.6 s. The live feed sets it from the bells it hears, and
 * every wait told to a warden is worked out from it. */

let seconds = 1.6;
export const bellSeconds = () => seconds;
export function setBellSeconds(s: number) { if (s > 0.05 && s < 60) seconds = s; }
/** How many bells strike in `s` seconds. */
export const bellsIn = (s: number) => s / seconds;
