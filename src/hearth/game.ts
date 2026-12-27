/** The nine games have a common clock and input vocabulary. Time is always
 * counted in 60ths of a second. Drawing must never advance the game or RNG. */
export type Ink = CanvasRenderingContext2D;
export type Cue = 'pluck' | 'good' | 'miss' | 'great' | 'warn' | 'step';
export interface Hearth {
  random(): number;
  sound(cue: Cue): void;
  reduced: boolean;
  /** Draw a circular painted portrait at the given centre (diameter in board units). */
  portrait(c: Ink, typeId: number, x: number, y: number, size: number): void;
}
export interface Action {
  kind: 'down' | 'move' | 'up' | 'cancel' | 'press' | 'release';
  /** Board taps/drags use 0..600 coordinates and an empty key.
   * Buttons and keyboard use press/release with the control id as key. */
  x: number; y: number; key: string;
}
export interface Reading {
  score: number; // non-negative integer, higher is better
  stars: number; // 0..3
  detail: string; // short progress e.g. “Root 2 of 6”
  tip: string; // live hint or end-of-game advice, ideally <= 70 characters
  done: boolean;
  active?: string[]; // pressed, selected or armed button ids
  labels?: Record<string,string>; // a context-sensitive verb, e.g. pour or empty
  disabled?: string[];
  echo?: [number, number]; // centre of last action / moving piece for personal best ghost
}
export interface Run {
  input(event: Action): void;
  step(): void; // exactly one tick
  draw(c: Ink): void; // square 600 by 600. The scene is painted behind the canvas.
  read(): Reading;
}
export interface Game {
  /** One or two sentences shown before play, with optional extra tips in help. */
  goal: string;
  help: string[];
  /** Up to 4 short labels. 'codes' are KeyboardEvent.code values. */
  controls: { id: string; label: string; codes: string[] }[];
  create(hearth: Hearth): Run;
}
