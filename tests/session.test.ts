import { describe, expect, it } from 'vitest';
import { RgsError, type Authenticated, type Round } from '../src/engine/rgs';
import { Session, type SessionMode } from '../src/engine/session';

const UNIT = 1_000_000;
const MODES: SessionMode[] = [
  { name: 'base', kind: 'base', cost: 1 },
  { name: 'ante', kind: 'toggle', cost: 1.5 },
  { name: 'feature', kind: 'instant', cost: 100 },
];

/** A stand-in for the RGS that notes what it was asked. */
function setup(options: { balance?: number; payout?: number; open?: Round; jurisdiction?: Authenticated['config']['jurisdiction']; playError?: RgsError } = {}) {
  const asked: string[] = [];
  const notices: string[] = [];
  const fatals: string[] = [];
  let balance = options.balance ?? 1000 * UNIT;
  let open: Round | null = options.open ?? null;
  const rgs = {
    async authenticate(): Promise<Authenticated> {
      asked.push('authenticate');
      return {
        balance: { amount: balance, currency: 'USD' },
        config: {
          minBet: 0.1 * UNIT, maxBet: 100 * UNIT, stepBet: 0.1 * UNIT, defaultBetLevel: 2 * UNIT, betLevels: [0.1 * UNIT, 1 * UNIT, 2 * UNIT, 100 * UNIT],
          gameModes: [{ mode: 'BASE', costMultiplier: 1 }, { mode: 'ante', costMultiplier: 1.25 }, { mode: 'feature', costMultiplier: 100 }],
          jurisdiction: options.jurisdiction ?? {},
        },
        ...(open ? { round: open } : {}),
      } as Authenticated;
    },
    async play(amount: number, mode: string) {
      asked.push(`play ${amount / UNIT} ${mode}`);
      if (options.playError) throw options.playError;
      const cost = amount * (mode === 'feature' ? 100 : mode === 'ante' ? 1.25 : 1);
      balance -= cost;
      const payout = (options.payout ?? 0) * amount;
      open = payout > 0 ? { amount, payout, payoutMultiplier: options.payout!, active: true, mode, state: [] } : null;
      return { balance: { amount: balance, currency: 'USD' }, round: open ?? { amount, payout: 0, payoutMultiplier: 0, active: false, mode, state: [] } };
    },
    async endRound() {
      asked.push('end-round');
      balance += open?.payout ?? 0;
      open = null;
      return { balance: { amount: balance, currency: 'USD' } };
    },
    async balance() {
      asked.push('balance');
      return { balance: { amount: balance, currency: 'USD' } };
    },
  };
  const shown: { resumed: boolean; bet: number }[] = [];
  const session = new Session(
    rgs,
    MODES,
    {
      playRound: async (round, resumed) => void shown.push({ resumed, bet: round.amount }),
      changed: () => {},
      notice: (kind) => void notices.push(kind),
      fatal: (kind) => void fatals.push(kind),
    },
    () => 0,
    async () => {},
  );
  return { session, asked, notices, fatals, shown };
}

describe('session', () => {
  it('takes bet levels, the opening bet and the cost of each mode from authenticate', async () => {
    const { session } = setup();
    await session.open();
    expect(session.state.bet).toBe(2 * UNIT);
    expect(session.state.levels).toEqual([0.1 * UNIT, 1 * UNIT, 2 * UNIT, 100 * UNIT]);
    expect(session.modeOf('ante').cost).toBe(1.25);
    session.stepBet(1);
    session.stepBet(1);
    expect(session.state.bet).toBe(100 * UNIT);
    expect(session.canStep(1)).toBe(false);
  });

  it('ends a round that wins and takes the balance from the RGS', async () => {
    const { session, asked } = setup({ payout: 5 });
    await session.open();
    await session.spin();
    expect(asked).toEqual(['authenticate', 'play 2 base', 'end-round']);
    expect(session.state.win).toBe(10 * UNIT);
    expect(session.state.balance).toBe(1008 * UNIT);
    expect(session.state.phase).toBe('idle');
  });

  it('never ends a round that paid nothing', async () => {
    const { session, asked } = setup({ payout: 0 });
    await session.open();
    await session.spin();
    expect(asked).toEqual(['authenticate', 'play 2 base']);
    expect(session.state.win).toBe(0);
  });

  it('asks for no round the balance cannot cover, counting the cost of the mode', async () => {
    const { session, asked, notices } = setup({ balance: 150 * UNIT });
    await session.open();
    await session.spin('feature'); // 2 × 100 = 200 > 150
    expect(asked).toEqual(['authenticate']);
    expect(notices).toEqual(['insufficient']);
    await session.spin(); // the base bet is still affordable
    expect(asked).toContain('play 2 base');
  });

  it('finishes an unfinished round with its own bet, which stays selected', async () => {
    const open: Round = { amount: 1 * UNIT, payout: 3 * UNIT, payoutMultiplier: 3, active: true, mode: 'base', state: [] };
    const { session, asked, shown } = setup({ open });
    const auth = await session.open();
    expect(session.state.bet).toBe(1 * UNIT);
    await session.resume(auth!.round!);
    expect(shown).toEqual([{ resumed: true, bet: 1 * UNIT }]);
    expect(asked).toEqual(['authenticate', 'end-round']);
    expect(session.state.bet).toBe(1 * UNIT);
  });

  it('does not bet twice while a round is on screen', async () => {
    const { session, asked } = setup();
    await session.open();
    await Promise.all([session.spin(), session.spin(), session.spin()]);
    expect(asked.filter((call) => call.startsWith('play'))).toHaveLength(1);
  });

  it('plays an autoplay to its end and stops it when the balance runs out', async () => {
    const { session, asked, notices } = setup({ balance: 5 * UNIT });
    await session.open();
    session.startAutoplay(10);
    await new Promise((done) => setTimeout(done, 20));
    expect(asked.filter((call) => call.startsWith('play'))).toHaveLength(2); // 5 / 2
    expect(session.state.autoplay).toBe(0);
    expect(notices).toEqual(['insufficient']);
  });

  it('obeys the jurisdiction: no autoplay, no turbo, no bought feature where they are disabled', async () => {
    const { session, asked } = setup({ jurisdiction: { disabledAutoplay: true, disabledTurbo: true, disabledBuyFeature: true } });
    await session.open();
    session.startAutoplay(10);
    session.setTurbo(true);
    expect(session.state.autoplay).toBe(0);
    expect(session.state.turbo).toBe(false);
    expect(session.playable().map((mode) => mode.name)).toEqual(['base', 'ante']);
    expect(asked).toEqual(['authenticate']);
  });

  it('gives the bet back and tells the player when the RGS refuses a round', async () => {
    for (const [code, notice] of [['ERR_IPB', 'insufficient'], ['ERR_GLE', 'limit'], ['PAUSED', 'paused']] as const) {
      const { session, notices, fatals } = setup({ playError: new RgsError(code) });
      await session.open();
      await session.spin();
      expect(notices).toEqual([notice]);
      expect(fatals).toEqual([]);
      expect(session.state.balance).toBe(1000 * UNIT);
      expect(session.state.phase).toBe('idle');
    }
  });

  it('stops for good when the session is no longer valid', async () => {
    const { session, asked, fatals } = setup({ playError: new RgsError('ERR_VAL') });
    await session.open();
    await session.spin();
    await session.spin();
    expect(fatals).toEqual(['session']);
    expect(asked.filter((call) => call.startsWith('play'))).toHaveLength(1);
  });
});
