/**
 * Starts a game: `startGame(game)` is all a game's main.ts does.
 *
 * In order: read how the page was launched; if it is a replay, show that one
 * round and nothing else; otherwise open the session with the RGS, build the
 * game and its bar, and finish any round the player had left open.
 */
import './style.css';
import { Sound } from './audio';
import { createHud, createReplayBar, createShell, type HudMode } from './hud';
import { readLaunch, type Launch } from './launch';
import { SOCIAL_CURRENCIES, UNIT, money } from './money';
import { Rgs, fetchReplay, type Round } from './rgs';
import { buildRules } from './rules';
import { Session, type Fatal, type Notice } from './session';
import { createPlainStage, ease } from './layout';
import { ENGINE_TEXTS } from './texts';
import type { Controls, GameTools, Game, GameView, Show } from './types';
import { makeWords } from './words';

/** The canvas is only loaded by a game that draws on one. */
async function stageFor(game: { canvas?: boolean }, host: HTMLElement, device: Launch['device']) {
  if (game.canvas === false) return createPlainStage(host);
  return (await import('./stage')).createStage(host, device);
}

/**
 * How much of their time animations take at each speed: normal, turbo (quicker, still readable), super turbo, and
 * hacked, where a round is shown at once: the final board and its win, no waits (it counts as skipped from the start).
 */
const PACE = [1, 0.4, 0.18, 0];

/** The clock of a round: waits and tweens that turbo shortens and a skip ends at once. */
function pacing() {
  const state = { turbo: false, pace: 1, skipped: false, onSkip: new Set<() => void>() };
  const frame = () => new Promise<number>((done) => requestAnimationFrame(done));
  const tween: Show['tween'] = async (ms, step, curve = ease.inOut) => {
    const length = ms * state.pace;
    const start = performance.now();
    for (;;) {
      const t = state.skipped || length <= 0 ? 1 : Math.min(1, (performance.now() - start) / length);
      step(curve(t));
      if (t >= 1) return;
      await frame();
    }
  };
  /** Ends what is left of the round at once. */
  const skip = () => {
    if (state.skipped) return;
    state.skipped = true;
    for (const listener of [...state.onSkip]) listener();
  };
  const begin = (speed: number) => {
    state.turbo = speed > 0;
    state.pace = PACE[speed] ?? 1;
    state.skipped = state.pace === 0;
    state.onSkip.clear();
  };
  return { state, tween, skip, begin, wait: (ms: number) => tween(ms, () => {}, ease.linear) };
}

const fatalText: Record<Fatal, 'errConnection' | 'errSession' | 'errServer'> = { connection: 'errConnection', session: 'errSession', server: 'errServer' };

export async function startGame<Event, Key extends string>(game: Game<Event, Key>) {
  const launch = readLaunch();
  const root = document.getElementById('game')!;
  document.title = game.title;
  // Before the session opens, the link is all there is to tell a social casino by.
  const early = makeWords(ENGINE_TEXTS, { lang: launch.lang, social: launch.social || SOCIAL_CURRENCIES.has(launch.currency) });
  const shell = createShell(root, game.title, early('loading'));
  if (game.loading) {
    shell.loader.replaceChildren();
    game.loading(shell.loader, { title: game.title, loading: early('loading') });
  }
  const sound = new Sound();
  if (launch.replay) return replay(game, launch, launch.replay, shell, sound);

  const clock = pacing();
  let view: GameView<Event> | null = null;
  let hud: ReturnType<typeof createHud> | null = null;
  let t = early;

  const rgs = new Rgs<Event>(launch.rgs, launch.sessionID);
  const session: Session<Event> = new Session<Event>(
    rgs,
    game.modes.map(({ name, kind, cost }) => ({ name, kind, cost })),
    {
      changed: (state) => hud?.update(state),
      notice: (kind: Notice) => shell.notice(t(kind)),
      fatal: (kind: Fatal) => shell.fatal(t(fatalText[kind]), t('reload')),
      async playRound(round: Round<Event>, resumed: boolean) {
        clock.begin(session.state.speed);
        const show: Show = {
          bet: round.amount,
          money: (micro) => money(micro, session.state.currency, true),
          win: (multiplier) => session.showWin(round.amount, multiplier),
          wait: clock.wait,
          tween: clock.tween,
          turbo: clock.state.turbo,
          sound,
          caption: shell.caption,
          spins: (left) => hud?.spins(left),
          checkpoint: (value) => void rgs.event(value).catch(() => {}),
          resumeFrom: resumed ? round.event : undefined,
          replay: false,
          autoplay: session.state.autoplay > 0,
          skipped: () => clock.state.skipped,
          onSkip: (listener) => void clock.state.onSkip.add(listener),
        };
        try {
          await view?.play({ mode: round.mode, events: round.state ?? [], payoutMultiplier: round.payoutMultiplier }, show);
        } catch {
          // A fault while showing a round must not keep its win from being settled.
        }
        shell.caption('');
        hud?.spins(null);
      },
    },
  );

  const auth = await session.open();
  if (!auth) return;
  const social = launch.social || !!auth.config.jurisdiction?.socialCasino || SOCIAL_CURRENCIES.has(auth.balance.currency);
  const speech = { lang: launch.lang, social };
  t = makeWords(ENGINE_TEXTS, speech);
  const say = makeWords(game.texts, speech);
  // A game with its own controls gets them before the bar exists: they answer once it does.
  const own = game.ownControls === true;
  const bar = (): Controls => hud!.controls;
  const controls: Controls | null = own
    ? {
        state: () => bar().state(),
        money: (micro, exact) => money(micro, session.state.currency, exact),
        spin: () => bar().spin(),
        stepBet: (by) => bar().stepBet(by),
        rules: () => bar().rules(),
        autoplay: () => bar().autoplay(),
        setTurbo: (on) => bar().setTurbo(on),
        setMuted: (muted) => bar().setMuted(muted),
        allowed: { autoplay: !session.jurisdiction.disabledAutoplay, turbo: !session.jurisdiction.disabledTurbo, superTurbo: !session.jurisdiction.disabledTurbo && !session.jurisdiction.disabledSuperTurbo },
      }
    : null;
  if (own) root.dataset.controls = 'own';
  else root.dataset.layout = game.layout ?? 'bar';
  const tools: GameTools<Key> = { t: say, sound, social, host: shell.stage, controls, replay: false };

  const stage = await stageFor(game, shell.stage, launch.device);
  view = await game.create(stage.root, tools);
  stage.onResize((area) => view!.resize(area));
  view.resize(stage.area());

  // Only the modes the RGS offers, with the cost it gives them.
  const modes = session.playable().map((mode) => {
    const own = game.modes.find((m) => m.name === mode.name)!;
    return { ...own, cost: mode.cost, label: say(own.label), description: say(own.description) };
  });
  const has = { autoplay: !session.jurisdiction.disabledAutoplay, turbo: !session.jurisdiction.disabledTurbo, corners: game.layout === 'corners' && !own };
  hud = createHud({
    shell,
    session: session as Session<unknown>,
    sound,
    t,
    money: (micro, exact) => money(micro, session.state.currency, exact),
    modes: modes as HudMode[],
    rules: () => buildRules(game.rules(tools), modes, t, has),
    skip: () => {
      if (!session.jurisdiction.disabledSlamstop) clock.skip();
    },
    own: own ? (state) => view?.update?.(state) : undefined,
    superTurbo: !session.jurisdiction.disabledSuperTurbo,
    layout: game.layout,
  });
  stage.refresh();
  shell.loaded();
  if (auth.round?.active) await session.resume(auth.round);
}

/** One finished round, to watch: no session, no wallet call, no bet controls and no way into real play. */
async function replay<Event, Key extends string>(game: Game<Event, Key>, launch: Launch, at: NonNullable<Launch['replay']>, shell: ReturnType<typeof createShell>, sound: Sound) {
  const currency = launch.currency || 'USD';
  const speech = { lang: launch.lang, social: launch.social || SOCIAL_CURRENCIES.has(currency) };
  const t = makeWords(ENGINE_TEXTS, speech);
  const say = makeWords(game.texts, speech);
  let data;
  try {
    data = await fetchReplay<Event>(launch.rgs, at);
  } catch {
    return shell.fatal(t('replayError'), t('reload'));
  }
  // A link with no amount, or a broken one, still shows a bet: one unit of the currency.
  const bet = at.amount ?? UNIT;
  const cost = data.costMultiplier || 1;
  const mode = game.modes.find((m) => m.name.toLowerCase() === at.mode.toLowerCase());
  const amount = (micro: number) => money(micro, currency, true);

  const stage = await stageFor(game, shell.stage, launch.device);
  const view = await game.create(stage.root, { t: say, sound, social: speech.social, host: shell.stage, controls: null, replay: true });
  stage.onResize((area) => view.resize(area));
  view.resize(stage.area());

  const bar = createReplayBar(shell, t, sound, { mode: mode ? say(mode.label) : at.mode, bet: amount(bet), cost: cost !== 1 ? amount(Math.round(bet * cost)) : null, times: cost });
  const clock = pacing();
  const final = amount(Math.round(bet * data.payoutMultiplier));
  bar.setWin(amount(0));
  let watched = false;
  bar.play.addEventListener('click', async () => {
    bar.setPlaying(true, watched);
    bar.setWin(amount(0));
    clock.begin(0);
    const show: Show = {
      bet,
      money: amount,
      win: (multiplier) => bar.setWin(amount(Math.round(bet * multiplier))),
      wait: clock.wait,
      tween: clock.tween,
      turbo: false,
      sound,
      caption: shell.caption,
      spins: () => {},
      checkpoint: () => {},
      replay: true,
      autoplay: false,
      skipped: () => clock.state.skipped,
      onSkip: (listener) => void clock.state.onSkip.add(listener),
    };
    try {
      await view.play({ mode: at.mode, events: data.state ?? [], payoutMultiplier: data.payoutMultiplier }, show);
    } catch {
      // the result below is the round's, whatever happened on the way
    }
    shell.caption('');
    bar.setWin(final);
    watched = true;
    bar.setPlaying(false, watched);
  });
  shell.loaded();
}

export type { Area, Controls, ControlsState, Game, GameTools, GameView, Mode, PlayedRound, RulesSection, Show } from './types';
export { ease, fit } from './layout';
