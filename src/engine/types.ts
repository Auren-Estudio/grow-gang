/**
 * What a game is, to the engine. A new game writes these and nothing else:
 * the engine brings the session with the RGS, the bets, the bar of controls,
 * the confirmations, the rules screen, the replay and the fitting to every
 * screen, already the way Stake Engine's review asks for them.
 */
import type { Container } from 'pixi.js';
import type { Sound } from './audio';
import type { Texts } from './words';

/**
 * A bet mode. `name` is the one in the maths (index.json) and the one sent to
 * the RGS; players only ever see `label`.
 *  - 'base'    the normal spin;
 *  - 'toggle'  stays on until switched off (an ante: every spin costs more);
 *  - 'instant' one round bought on the spot (a feature), then back to where it was.
 * Any mode costing more than twice the bet is confirmed first, with its price.
 */
export interface Mode<Key extends string = string> {
  name: string;
  kind: 'base' | 'toggle' | 'instant';
  /** Multiple of the base bet. The RGS's own figure replaces it once the session is open. */
  cost: number;
  /** Return to player, in per cent, and the most it can pay, in multiples of the bet: both from the maths. */
  rtp: number;
  maxWin: number;
  label: Key;
  /** What the mode does, for the confirmation and for the rules. */
  description: Key;
  /** A picture for its card in the bonus shop (corners layout), relative to the page. */
  art?: string;
}

/** The part of the window the game draws in: everything but the bar of controls. */
export interface Area {
  width: number;
  height: number;
  /** 'tall' on a phone held upright. */
  orientation: 'wide' | 'tall';
  /** A very small window (Stake's mini-player): keep to what matters. */
  small: boolean;
  /** Pixels at the left the controls stand on (the mode buttons of the bar, the left corner); 0 when there are none. `fit` keeps clear of them. */
  left: number;
  /** The same at the right (the right corner of the `corners` layout). */
  right: number;
  /** The same at the bottom. */
  bottom: number;
}

/** What a game is handed to show a round with. */
export interface Show {
  /** The base bet of the round, in micro-units, and the currency, for amounts drawn on the board. */
  bet: number;
  money(micro: number): string;
  /**
   * Tells the player what the round has won so far, in multiples of the base bet. A round with several wins calls
   * it after each one, so the amount climbs to the final payout instead of jumping to it.
   */
  win(multiplier: number): void;
  /** Waits; shorter in turbo, and no time at all once the player skips. */
  wait(ms: number): Promise<void>;
  /** Runs `step` with 0 → 1 over `ms` (shorter in turbo). */
  tween(ms: number, step: (t: number) => void, ease?: (t: number) => number): Promise<void>;
  /** True in turbo: animations must be shorter, never unreadable. */
  turbo: boolean;
  sound: Sound;
  /** A line over the board ("FREE SPINS 3 / 8"); '' removes it. */
  caption(text: string): void;
  /** The free spins left of a bonus, written on the spin key in place of its arrow (before an autoplay's own count); null takes them away. */
  spins(left: number | null): void;
  /** Notes how far the round has been watched (32 bytes at most): after a disconnection, `resumeFrom` brings it back. */
  checkpoint(value: string): void;
  /** The last checkpoint of a round being resumed after a reload, if it had one. */
  resumeFrom?: string;
  /** A round being watched again, not played. */
  replay: boolean;
  /** Played by the autoplay: nothing may wait for the player. */
  autoplay: boolean;
  /** True once the player has asked to skip what is left of the round. */
  skipped(): boolean;
  /** Called when the player skips (pressing spin during the round): end at once whatever is waiting for a touch. */
  onSkip(listener: () => void): void;
}

/** What a game that draws its own controls is told on every change. */
export interface ControlsState {
  phase: 'idle' | 'playing';
  /** Already written in the session's currency. */
  balance: string;
  /** What the next spin costs. */
  bet: string;
  win: string;
  /** Spins left of the autoplay; 0 when there is none. */
  autoplay: number;
  /** Free spins left of the bonus being played; null when there is none. */
  freeSpins: number | null;
  turbo: boolean;
  muted: boolean;
  canRaise: boolean;
  canLower: boolean;
}

/**
 * For a game that draws its own controls (`ownControls`): every action of the bar, with the rules of the review
 * already in it. The game only draws the buttons and calls these.
 *
 * So that `npm run review` can find them, each control carries `data-ui`: spin (with data-busy="true" during a
 * round), balance, bet and win (their text in `data-value`), bet-up, bet-down, rules, sound and autoplay (with
 * aria-pressed), turbo. Controls that sit in a panel of the game add bet-open and bet-close, and whatever a round
 * waits for the player to press carries data-ui="continue".
 */
export interface Controls {
  state(): ControlsState;
  money(micro: number, exact?: boolean): string;
  /** The spin button: bets, or during a round skips it, or stops the autoplay. */
  spin(): void;
  stepBet(by: 1 | -1): void;
  /** Opens the rules. */
  rules(): void;
  /** Asks to confirm an autoplay, or stops the one running. */
  autoplay(): void;
  setTurbo(on: boolean): void;
  setMuted(muted: boolean): void;
  /** What the jurisdiction lets the game offer. */
  allowed: { autoplay: boolean; turbo: boolean; superTurbo: boolean };
}

export interface PlayedRound<Event> {
  mode: string;
  events: Event[];
  /** In multiples of the base bet. */
  payoutMultiplier: number;
}

export interface GameView<Event> {
  /** The stage changed size or was turned: lay the game out again. Also called once at the start. */
  resize(area: Area): void;
  /** Shows a round from its events. It ends when the player has seen everything. */
  play(round: PlayedRound<Event>, show: Show): Promise<void>;
  /** For a game with its own controls: something they show has changed. */
  update?(state: ControlsState): void;
}

export type RulesBlock =
  | { text: string }
  | { list: string[] }
  | { table: { head: string[]; rows: string[][] } };
export interface RulesSection {
  title: string;
  blocks: RulesBlock[];
}

export interface GameTools<Key extends string> {
  /** The game's own texts, in the language and wording of the session. */
  t(key: Key, values?: Record<string, string | number>): string;
  sound: Sound;
  social: boolean;
  /** Where the game is shown: for a game drawn in HTML. */
  host: HTMLElement;
  /** Only for a game with `ownControls`, and not in a replay. */
  controls: Controls | null;
  replay: boolean;
}

export interface Game<Event = unknown, Key extends string = string> {
  /** The name of the game, as on its tile. */
  title: string;
  /** The base mode first. */
  modes: Mode<Key>[];
  texts: Texts<Key>;
  /**
   * The game's part of the rules: how wins are formed, what every symbol pays, what the special symbols and the
   * features do, how free spins are won and won again. The engine adds the cost, RTP and maximum win of every
   * mode, the guide to the controls and the general disclaimer.
   */
  rules(tools: GameTools<Key>): RulesSection[];
  /**
   * Dresses the loading screen, on screen from the first moment until `create` has finished: `box` is empty, and
   * its `--p` goes from 0 to 1 as the art comes in. Nothing should be loaded for it but a few small pictures. The
   * session is not open yet, so only the engine's own words are known: the game's title and «Loading…».
   */
  loading?(box: HTMLElement, words: { title: string; loading: string }): void;
  /** Builds the game inside `stage`. Load its art here: the loading screen waits for it. */
  create(stage: Container | null, tools: GameTools<Key>): Promise<GameView<Event>> | GameView<Event>;
  /**
   * Where the engine puts its controls. 'bar' (the default): a bar along the bottom. 'corners': over the scene, in
   * the bottom corners: a bonus key with the modes and the balance on the left, the win in the middle, spin with
   * menu, autoplay and turbo and the bet on the right; upright, all of it in a block under the scene.
   */
  layout?: 'bar' | 'corners';
  /** The game draws its own controls with `tools.controls`: the engine's bar is not shown. */
  ownControls?: boolean;
  /** false for a game drawn in plain HTML: no canvas is made and `create` gets no stage. */
  canvas?: boolean;
}
