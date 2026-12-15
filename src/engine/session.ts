/**
 * A player's session: the balance, the bet, the mode and the life of a round.
 * It has no screen of its own, so the rules of the review that are about
 * behaviour live here, in one place, and are tested there (tests/session.test.ts):
 *
 *  - bet levels, their limits and the opening bet come from /wallet/authenticate, never from the code;
 *  - a round left unfinished is resumed with its own bet, and that bet stays selected afterwards;
 *  - no /wallet/play leaves when the balance does not cover the bet times the mode's cost;
 *  - /wallet/end-round is sent for a round that is still open (a win) and never for one that paid nothing;
 *  - autoplay only starts from startAutoplay(), which the bar calls after the player confirms.
 */
import { RgsError, type Authenticated, type Jurisdiction, type Rgs, type Round } from './rgs';

export interface SessionMode {
  name: string;
  kind: 'base' | 'toggle' | 'instant';
  cost: number;
}

export type Speed = 0 | 1 | 2 | 3;
export type Notice = 'insufficient' | 'limit' | 'paused' | 'busy';
export type Fatal = 'connection' | 'session' | 'server';

export interface SessionState {
  phase: 'idle' | 'playing';
  balance: number;
  currency: string;
  levels: number[];
  /** The base bet, in micro-units. */
  bet: number;
  /** The mode the next spin is played in. */
  mode: string;
  /** What the round on screen has won so far, in micro-units. */
  win: number;
  /** Spins left of an autoplay; 0 when there is none. */
  autoplay: number;
  turbo: boolean;
  /** How fast rounds are shown: 0 normal, 1 turbo, 2 super turbo, 3 hacked (instant). `turbo` is speed > 0. */
  speed: Speed;
}

export interface SessionHooks<Event> {
  /** Shows a round; `win` reports the amount won so far. Resolves when the player has seen it all. */
  playRound(round: Round<Event>, resumed: boolean): Promise<void>;
  changed(state: SessionState): void;
  notice(kind: Notice): void;
  /** Nothing more can be done without reloading. */
  fatal(kind: Fatal): void;
}

const fatalOf = (error: unknown): Fatal => (error instanceof RgsError ? (error.code === 'NETWORK' ? 'connection' : error.code === 'ERR_VAL' ? 'session' : 'server') : 'server');

export class Session<Event = unknown> {
  readonly state: SessionState = { phase: 'idle', balance: 0, currency: '', levels: [], bet: 0, mode: '', win: 0, autoplay: 0, turbo: false, speed: 0 };
  jurisdiction: Jurisdiction = {};
  private modes: SessionMode[];
  private dead = false;

  constructor(
    private readonly rgs: Pick<Rgs<Event>, 'authenticate' | 'play' | 'endRound' | 'balance'>,
    modes: SessionMode[],
    private readonly hooks: SessionHooks<Event>,
    private readonly now: () => number = () => performance.now(),
    private readonly delay: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
  ) {
    this.modes = modes.map((mode) => ({ ...mode }));
    this.state.mode = modes[0].name;
  }

  private set(patch: Partial<SessionState>) {
    Object.assign(this.state, patch);
    this.hooks.changed(this.state);
  }

  /** Opens the session. Returns what the RGS said, or null when it could not be opened (fatal() has been told). */
  async open(): Promise<Authenticated<Event> | null> {
    let auth: Authenticated<Event>;
    try {
      auth = await this.rgs.authenticate();
      if (!auth?.balance || !auth.config) throw new RgsError('ERR_GEN');
    } catch (error) {
      this.die(fatalOf(error));
      return null;
    }
    const { config } = auth;
    this.jurisdiction = config.jurisdiction ?? {};
    // The cost of each mode is the RGS's to say; a mode it does not offer cannot be played.
    if (config.gameModes?.length) {
      const offered = new Map(config.gameModes.map((mode) => [mode.mode.toLowerCase(), mode.costMultiplier]));
      this.modes = this.modes.filter((mode) => offered.has(mode.name.toLowerCase())).map((mode) => ({ ...mode, cost: offered.get(mode.name.toLowerCase())! }));
      if (!this.modes.length) this.modes = [{ name: this.state.mode, kind: 'base', cost: 1 }];
    }
    if (this.jurisdiction.disabledBuyFeature) this.modes = this.modes.filter((mode) => mode.kind !== 'instant');
    const levels = (config.betLevels?.length ? config.betLevels : [config.defaultBetLevel]).filter((level) => level >= config.minBet && level <= config.maxBet).sort((a, b) => a - b);
    const open = auth.round?.active ? auth.round : null;
    this.set({
      balance: auth.balance.amount,
      currency: auth.balance.currency,
      levels: levels.length ? levels : [config.defaultBetLevel],
      // A round left open is finished with its own bet, which then stays selected.
      bet: open ? open.amount : levels.includes(config.defaultBetLevel) ? config.defaultBetLevel : (levels[0] ?? config.defaultBetLevel),
      mode: this.modes[0].name,
    });
    return auth;
  }

  /** Finishes the round the player left open, if authenticate brought one. */
  async resume(round: Round<Event>) {
    if (!round.active || this.state.phase !== 'idle') return;
    this.set({ phase: 'playing', win: 0 });
    await this.hooks.playRound(round, true);
    await this.settle(round);
  }

  playable(): SessionMode[] {
    return this.modes;
  }
  modeOf(name: string = this.state.mode): SessionMode {
    return this.modes.find((mode) => mode.name === name) ?? this.modes[0];
  }
  /** What a spin in `mode` takes from the balance. */
  cost(mode: string = this.state.mode): number {
    return Math.round(this.state.bet * this.modeOf(mode).cost);
  }

  /** One level up or down; it stops at both ends. */
  stepBet(by: 1 | -1) {
    const { levels, bet } = this.state;
    if (this.state.phase !== 'idle' || this.state.autoplay) return;
    // A resumed bet may not be one of the levels: go to the nearest one on that side.
    const at = levels.indexOf(bet);
    const next = at >= 0 ? levels[at + by] : by > 0 ? levels.find((level) => level > bet) : [...levels].reverse().find((level) => level < bet);
    if (next !== undefined) this.set({ bet: next });
  }
  /** Straight to one of the levels (the bet list of the corners layout). */
  setBet(level: number) {
    if (this.state.phase !== 'idle' || this.state.autoplay || !this.state.levels.includes(level)) return;
    this.set({ bet: level });
  }
  canStep(by: 1 | -1): boolean {
    const { levels, bet } = this.state;
    return by > 0 ? levels.some((level) => level > bet) : levels.some((level) => level < bet);
  }

  setTurbo(on: boolean) {
    this.setSpeed(on ? 1 : 0);
  }
  /** The fastest speed the jurisdiction allows: none without turbo, plain turbo without super turbo. */
  get topSpeed(): Speed {
    return this.jurisdiction.disabledTurbo ? 0 : this.jurisdiction.disabledSuperTurbo ? 1 : 3;
  }
  setSpeed(speed: number) {
    const next = Math.max(0, Math.min(this.topSpeed, Math.floor(speed))) as Speed;
    this.set({ speed: next, turbo: next > 0 });
  }
  /** Switches a 'toggle' mode on, or back to the base mode. */
  setMode(name: string) {
    if (this.state.phase !== 'idle' || this.state.autoplay) return;
    this.set({ mode: this.modeOf(name).kind === 'instant' ? this.modes[0].name : this.modeOf(name).name });
  }

  /** Only ever called once the player has confirmed the autoplay in its panel. */
  startAutoplay(spins: number) {
    if (this.jurisdiction.disabledAutoplay || this.state.phase !== 'idle' || spins < 1) return;
    this.set({ autoplay: Math.floor(spins) });
    void this.spin();
  }
  stopAutoplay() {
    if (this.state.autoplay) this.set({ autoplay: 0 });
  }

  /** Places a bet in the current mode, or in `mode` for one round (a feature bought on the spot). */
  async spin(mode: string = this.state.mode): Promise<void> {
    if (this.dead || this.state.phase !== 'idle') return;
    const played = this.modeOf(mode);
    const cost = this.cost(played.name);
    if (cost > this.state.balance) {
      // The request must not leave: the RGS's own refusal would be too late for the review.
      this.set({ autoplay: 0 });
      this.hooks.notice('insufficient');
      return;
    }
    const before = this.state.balance;
    this.set({ phase: 'playing', win: 0, balance: before - cost });
    const started = this.now();
    let round: Round<Event>;
    try {
      const answer = await this.rgs.play(this.state.bet, played.name);
      round = answer.round;
      this.set({ balance: answer.balance.amount });
    } catch (error) {
      this.set({ phase: 'idle', balance: before, autoplay: 0 });
      const code = error instanceof RgsError ? error.code : 'ERR_GEN';
      if (code === 'ERR_IPB') {
        this.hooks.notice('insufficient');
        void this.refreshBalance();
      } else if (code === 'ERR_GLE') this.hooks.notice('limit');
      else if (code === 'PAUSED') this.hooks.notice('paused');
      else if (code === 'ERR_ACT') this.hooks.notice('busy');
      else this.die(fatalOf(error));
      return;
    }
    await this.hooks.playRound(round, false);
    // Some jurisdictions set how long a round must last at least.
    const short = (this.jurisdiction.minimumRoundDuration ?? 0) - (this.now() - started);
    if (short > 0) await this.delay(short);
    await this.settle(round);
    if (this.dead) return;
    if (this.state.autoplay > 0) {
      this.set({ autoplay: this.state.autoplay - 1 });
      if (this.state.autoplay > 0) void this.spin();
    }
  }

  /** Shows the final win and closes the round: end-round for a win, nothing for a round that paid nothing. */
  private async settle(round: Round<Event>) {
    this.set({ win: round.payout ?? Math.round(round.amount * round.payoutMultiplier) });
    if (round.active) {
      try {
        const { balance } = await this.rgs.endRound();
        this.set({ balance: balance.amount });
      } catch (error) {
        // The win is safe on the server: reloading finishes the round.
        this.die(fatalOf(error));
        return;
      }
    }
    this.set({ phase: 'idle' });
  }

  /** Reports the amount won so far in the round on screen, in multiples of its bet. */
  showWin(bet: number, multiplier: number) {
    this.set({ win: Math.round(bet * multiplier) });
  }

  private async refreshBalance() {
    try {
      const { balance } = await this.rgs.balance();
      this.set({ balance: balance.amount });
    } catch {
      // the next answer from the RGS will bring it
    }
  }

  private die(kind: Fatal) {
    this.dead = true;
    this.set({ autoplay: 0 });
    this.hooks.fatal(kind);
  }
}
