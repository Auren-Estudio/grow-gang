/**
 * The game, as the engine takes it. Its numbers come from math.json, which `npm run math` writes next to the
 * books, so the rules shown to the player are the rules the rounds were made with.
 *
 * The maths is Sinkin' Rich's (math/rules.js); only the names and the look change.
 */
import type { Game, Mode, RulesSection } from '../engine';
import { createBoard, type Event } from './board';
import { addFronds } from './fronds';
import { dressKeys } from './keys';
import { dressFigures } from './font';
import { addHaze } from './haze';
import { dressLoading } from './loading';
import { addIntro } from './intro';
import { addGrowLight } from './growlight';
import { addAmbience } from './ambience';
import { addLamp } from './lamp';
import { addLights } from './lights';
import { addNeons } from './neons';
import { addPlants } from './plants';
import { startParallax } from './parallax';
import math from './math.json';
import { TEXTS, type Key } from './texts';
import './theme.css';

const LABELS: Record<string, Pick<Mode<Key>, 'kind' | 'label' | 'description' | 'art'>> = {
  base: { kind: 'base', label: 'modeBase', description: 'modeBaseText' },
  ante: { kind: 'toggle', label: 'modeAnte', description: 'modeAnteText' },
  super_ante: { kind: 'toggle', label: 'modeSuperAnte', description: 'modeSuperAnteText' },
  // The shop's pictures: stand-ins (the bonus sack and the smoke cloud) until art of their own is drawn.
  grow_room: { kind: 'instant', label: 'modeGrowRoom', description: 'modeGrowRoomText', art: 'ui/shop/grow_room.webp' },
  hotbox: { kind: 'instant', label: 'modeHotbox', description: 'modeHotboxText', art: 'ui/shop/hotbox.webp' },
};

const lowHigh = (values: number[]) => ({ low: Math.min(...values), high: Math.max(...values) });
const costOf = (name: string) => math.modes.find((mode) => mode.name === name)?.cost ?? 0;

export const game: Game<Event, Key> = {
  title: 'Grow Gang',
  // The controls sit where Sinkin' Rich has them: bonus and balance bottom left, win in the middle, spin and bet bottom right.
  layout: 'corners',
  loading: dressLoading,
  modes: math.modes.map((mode) => ({ ...mode, ...LABELS[mode.name] })),
  texts: TEXTS,
  async create(stage, tools) {
    // The bar comes after the board: the keys are dressed as soon as it appears.
    dressKeys();
    // And balance, win and bet are written in the game's lettering.
    dressFigures();
    addFronds(tools.host.parentElement);
    addLamp(tools.host);
    addGrowLight(tools.host?.parentElement ?? null);
    addHaze(tools.host);
    addNeons(tools.host);
    addLights(tools.host);
    addPlants(tools.host);
    // The room's faint sound: the neons' hum and a crackle when a light flickers (after the lights it follows).
    addAmbience(tools.sound, tools.host);
    startParallax(tools.host.parentElement);
    // The start screen lies over it all until the player taps; a round that starts by itself (one resumed after a
    // reload) takes it away.
    const intro = addIntro(tools.host.parentElement, tools);
    const view = await createBoard(stage!, tools);
    const play = view.play.bind(view);
    view.play = (round, show) => (intro.close(true), play(round, show));
    return view;
  },
  rules({ t }): RulesSection[] {
    const pays = math.pays as Record<string, number[]>;
    const [a, b, c] = math.payFrom;
    const tiers = [`${a}–${b - 1}`, `${b}–${c - 1}`, `${c}+`];
    const { grow_room: growRoom, hotbox } = math.bonuses;
    return [
      { title: t('rulesWins'), blocks: [{ text: t('rulesWinsText', { min: math.minWin }) }, { text: t('rulesCascade') }] },
      {
        title: t('rulesSymbols'),
        blocks: [
          { text: t('rulesSymbolsText') },
          { table: { head: [t('colSymbol'), ...tiers], rows: Object.entries(pays).map(([symbol, values]) => [t(symbol as Key), ...values.map((n) => t('prize', { n }))]) } },
        ],
      },
      { title: t('rulesSeedling'), blocks: [{ text: t('rulesSeedlingText', { ...lowHigh(math.pan.prizes), layers: math.pan.layers }) }] },
      { title: t('rulesSmoke'), blocks: [{ text: t('rulesSmokeText', lowHigh(math.bubble.values)) }] },
      {
        title: t('rulesFeatures'),
        blocks: [
          { text: t('rulesFeaturesText') },
          {
            list: [
              t('rulesShatter', { low: math.features.shatter[0], high: math.features.shatter[1] }),
              t('rulesJet', { low: math.features.jet[0], high: math.features.jet[1] }),
              t('rulesGloves'),
            ],
          },
        ],
      },
      { title: t('rulesWild'), blocks: [{ text: t('rulesWildText') }] },
      { title: t('rulesFertilizer'), blocks: [{ text: t('rulesFertilizerText', { p4: math.scatter.pays['4'], p5: math.scatter.pays['5'], p6: math.scatter.pays['6'] }) }] },
      { title: t('rulesGrowRoom'), blocks: [{ text: t('rulesGrowRoomText', { spins: growRoom.spins, ...lowHigh(growRoom.values) }) }] },
      { title: t('rulesHotbox'), blocks: [{ text: t('rulesHotboxText', { spins: hotbox.spins, seedLow: Math.min(...hotbox.seed), seedHigh: Math.max(...hotbox.seed) }) }, { text: t('rulesMore', growRoom.retrigger) }] },
      { title: t('rulesModes'), blocks: [{ text: t('rulesModesText', { ante: costOf('ante'), super: costOf('super_ante') }) }] },
      { title: t('rulesMax'), blocks: [{ text: t('rulesMaxText', { max: math.maxWin.toLocaleString('en') }) }] },
    ];
  },
};
