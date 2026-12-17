/**
 * The game's texts. `social` replaces what a social casino may not say (see src/engine/words.ts): every text that
 * names the bet or a purchase has a version there.
 *
 * Names of the bonuses and features are provisional, like the game's own name.
 */
import type { Texts } from '../engine/words';

const en = {
  // Bet modes.
  modeBase: 'Base game',
  modeBaseText: 'The standard spin.',
  modeAnte: 'Ante',
  modeAnteText: 'More fertilizer drops land: a bonus comes about twice as often.',
  modeSuperAnte: 'Super Ante',
  modeSuperAnteText: 'Every bonus is Hotbox, and 4 fertilizer drops are enough to start it.',
  modeGrowRoom: 'Grow Room',
  modeGrowRoomText: 'Start Grow Room straight away: 10 free spins with a multiplier that only goes up.',
  modeHotbox: 'Hotbox',
  modeHotboxText: 'Start Hotbox straight away: 10 free spins where the smoke clouds stay, grow and join.',

  // Symbols (their names in the rules).
  golden_bud: 'Golden Bud', purple_bud: 'Purple Bud', jar: 'Curing Jar', grinder: 'Grinder', watering_can: 'Watering Can',
  papers: 'Rolling Papers', lighter: 'Lighter', leaf: 'Leaf', filter: 'Joint',
  seedling: 'Seedling', smoke: 'Smoke Cloud', fertilizer: 'Fertilizer Drop', wild: 'Wild',

  // On the board.
  times: '×{n}',
  prize: '{n}×',
  bonusGrowRoom: 'GROW ROOM',
  bonusHotbox: 'HOTBOX',
  bonusSpins: '{n} FREE SPINS',
  multiplier: 'MULTIPLIER',

  // The start screen (intro.ts).
  introGames: '2 bonuses',
  introFeatures: 'Features',
  introSmoke: 'Smoke clouds',
  introSeedling: 'Seedlings',
  introMax: 'Max win',
  introMaxText: 'Win up to {max}× your bet.',
  introGo: 'Tap to continue',

  // Rules.
  rulesWins: 'How to win',
  rulesWinsText: 'The board has 6 columns of 5 symbols. {min} or more of the same symbol anywhere on the board win, with no lines. Wilds join every combination.',
  rulesCascade: 'Winning symbols are removed, the rest fall down and new symbols drop in from the top. This repeats for as long as something wins. Every win of a spin is added together.',
  rulesSymbols: 'What the symbols win',
  rulesSymbolsText: 'For a number of the same symbol anywhere on the board, as multiples of the bet:',
  colSymbol: 'Symbol',
  rulesSeedling: 'Seedling',
  rulesSeedlingText: 'The seedling stays where it lands while everything else falls. It shows a prize from {low}× to {high}× the bet. Every winning combination next to it (above, below or to a side) makes it grow one stage, once per cascade. After {layers} stages it is harvested and wins its prize. A seedling not harvested by the end of the spin is lost.',
  rulesSmoke: 'Smoke Clouds',
  rulesSmokeText: 'A smoke cloud carries a multiplier from ×{low} to ×{high}. If the spin wins, the smoke clouds on the board at the end add their values together and multiply the whole win of the spin by that sum.',
  rulesFeatures: 'Random features',
  rulesFeaturesText: 'Sometimes, after the symbols land, one of these happens:',
  rulesShatter: 'Knocked Over: a pot tips over and turns {low} to {high} symbols into wilds.',
  rulesJet: 'Fan Blast: the fan blows down one column and turns {low} to {high} of its symbols into smoke clouds. It only comes in a spin that wins.',
  rulesGloves: 'Full Power: the grow lights go to full power and every seedling on the board is harvested at once and wins its prize.',
  rulesWild: 'Wild',
  rulesWildText: 'Wilds only come from Knocked Over. A wild joins every combination of the normal symbols, but not seedlings, smoke clouds or fertilizer drops.',
  rulesFertilizer: 'Fertilizer Drops',
  rulesFertilizerText: 'Fertilizer drops on the board when the spin is over win {p4}× the bet for 4, {p5}× for 5 and {p6}× for 6 or more. 4 drops start Grow Room and 5 or more start Hotbox.',
  rulesGrowRoom: 'Grow Room',
  rulesGrowRoomText: '{spins} free spins. Bongs land instead of smoke clouds. The big bong holds a multiplier that starts at ×1 and never goes down. Every bong that lands adds its value to it (+{low} to +{high}), and counts in the wins of that same free spin. Every win is multiplied by it.',
  rulesHotbox: 'Hotbox',
  rulesHotboxText: '{spins} free spins. Smoke clouds stay where they land for the whole bonus. Every win is multiplied by the sum of the smoke clouds on the board. After every cascade that wins, each cloud grows by 1. At the end of every free spin, clouds that touch join into one worth both. The first free spin starts with {seedLow} or {seedHigh} clouds already on the board.',
  rulesMore: 'In either bonus, {count} or more fertilizer drops give {spins} more free spins.',
  rulesModes: 'Ante and Super Ante',
  rulesModesText: 'Ante costs {ante}× the bet: more fertilizer drops land, so a bonus comes about twice as often. Super Ante costs {super}× the bet: every bonus is Hotbox, and 4 drops are enough to start it.',
  rulesMax: 'Maximum win',
  rulesMaxText: 'A round wins at most {max}× the bet. When a round reaches it, the round ends at once.',
};

export type Key = keyof typeof en;

export const TEXTS: Texts<Key> = {
  en,
  social: {
    introMaxText: 'Win up to {max}× your play amount.',
    rulesSymbolsText: 'For a number of the same symbol anywhere on the board, as multiples of the play amount:',
    rulesSeedlingText: 'The seedling stays where it lands while everything else falls. It shows a prize from {low}× to {high}× the play amount. Every winning combination next to it (above, below or to a side) makes it grow one stage, once per cascade. After {layers} stages it is harvested and wins its prize. A seedling not harvested by the end of the spin is lost.',
    rulesFertilizerText: 'Fertilizer drops on the board when the spin is over win {p4}× the play amount for 4, {p5}× for 5 and {p6}× for 6 or more. 4 drops start Grow Room and 5 or more start Hotbox.',
    rulesModesText: 'Ante costs {ante}× the play amount: more fertilizer drops land, so a bonus comes about twice as often. Super Ante costs {super}× the play amount: every bonus is Hotbox, and 4 drops are enough to start it.',
    rulesMaxText: 'A round wins at most {max}× the play amount. When a round reaches it, the round ends at once.',
  },
};
