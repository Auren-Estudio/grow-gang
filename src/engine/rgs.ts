/**
 * The only door to Stake Engine's RGS. Every request goes to the host the
 * page was launched with (see launch.ts), as a JSON POST with the sessionID.
 *
 *   authenticate   once, on load: balance, bet levels, modes, and a round left unfinished
 *   play           debits the bet and returns the round (its events in `state`)
 *   endRound       settles a round that is still open, which is any round with a win
 *   event          notes how far the player has watched, for resuming after a disconnection
 *   replay         a finished round, to be watched: no session, no wallet call
 *
 * Nothing about a round is ever written to the console.
 */
export type RgsCode = 'ERR_VAL' | 'ERR_IPB' | 'ERR_GLE' | 'ERR_ACT' | 'ERR_GEN' | 'PAUSED' | 'NETWORK' | 'NOT_FOUND';

export class RgsError extends Error {
  constructor(
    readonly code: RgsCode,
    readonly status = 0,
    message: string = code,
  ) {
    super(message);
  }
}

export interface Balance {
  amount: number;
  currency: string;
}
export interface Round<Event = unknown> {
  betID?: number | string;
  /** The base bet, in micro-units. */
  amount: number;
  payout?: number;
  /** In multiples of the base bet: 2 is 2x. */
  payoutMultiplier: number;
  /** A win waiting for end-round. A round that paid nothing is already closed. */
  active: boolean;
  mode: string;
  state: Event[];
  /** The last value saved with `event`, if any. */
  event?: string;
}
export interface Jurisdiction {
  socialCasino?: boolean;
  disabledFullscreen?: boolean;
  disabledTurbo?: boolean;
  disabledSuperTurbo?: boolean;
  disabledAutoplay?: boolean;
  disabledSlamstop?: boolean;
  disabledSpacebar?: boolean;
  disabledBuyFeature?: boolean;
  displayNetPosition?: boolean;
  displayRTP?: boolean;
  displaySessionTimer?: boolean;
  /** Milliseconds a round must last at least. */
  minimumRoundDuration?: number;
}
export interface Authenticated<Event = unknown> {
  balance: Balance;
  config: {
    minBet: number;
    maxBet: number;
    stepBet: number;
    defaultBetLevel: number;
    betLevels: number[];
    gameModes?: { mode: string; costMultiplier: number; maxBet?: number }[];
    jurisdiction?: Jurisdiction;
  };
  round?: Round<Event>;
}
export interface Replayed<Event = unknown> {
  payoutMultiplier: number;
  costMultiplier: number;
  state?: Event[];
}

const TIMEOUT = 20_000;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function request<T>(url: string, init: RequestInit): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT);
    let response: Response;
    try {
      response = await fetch(url, { ...init, signal: abort.signal });
    } catch {
      throw new RgsError('NETWORK');
    } finally {
      clearTimeout(timer);
    }
    if (response.ok) {
      try {
        return (await response.json()) as T;
      } catch {
        throw new RgsError('ERR_GEN', response.status);
      }
    }
    // "Slow down": the draw could not be taken yet. Worth another go, a little later.
    if (response.status === 429 && attempt < 3) {
      await wait(400 * (attempt + 1));
      continue;
    }
    const body = (await response.json().catch(() => null)) as { error?: string; message?: string } | null;
    const known = (['ERR_VAL', 'ERR_IPB', 'ERR_GLE', 'ERR_ACT', 'ERR_GEN'] as string[]).includes(body?.error ?? '');
    const code: RgsCode = known ? (body!.error as RgsCode) : response.status === 423 ? 'PAUSED' : response.status === 404 ? 'NOT_FOUND' : response.status === 429 ? 'ERR_ACT' : 'ERR_GEN';
    throw new RgsError(code, response.status, body?.message ?? code);
  }
}

export class Rgs<Event = unknown> {
  constructor(
    private readonly base: string,
    private readonly sessionID: string,
  ) {}

  private post<T>(path: string, body: Record<string, unknown> = {}) {
    // Without a host there is nowhere to ask: the same failure as a host that does not answer.
    if (!this.base) return Promise.reject(new RgsError('NETWORK'));
    return request<T>(`${this.base}${path}`, { method: 'POST', body: JSON.stringify({ sessionID: this.sessionID, ...body }) });
  }

  authenticate = () => this.post<Authenticated<Event>>('/wallet/authenticate');
  balance = () => this.post<{ balance: Balance }>('/wallet/balance');
  play = (amount: number, mode: string) => this.post<{ balance: Balance; round: Round<Event> }>('/wallet/play', { amount, mode });
  endRound = () => this.post<{ balance: Balance }>('/wallet/end-round');
  event = (event: string) => this.post<{ event: string }>('/bet/event', { event });
}

/** A finished round to watch again. It needs no session and makes no wallet call. */
export function fetchReplay<Event = unknown>(base: string, at: { game: string; version: string; mode: string; event: string }) {
  if (!base) return Promise.reject(new RgsError('NETWORK'));
  const path = [at.game, at.version, at.mode, at.event].map(encodeURIComponent).join('/');
  return request<Replayed<Event>>(`${base}/bet/replay/${path}`, { method: 'GET' });
}
