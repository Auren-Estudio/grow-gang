/**
 * The rules screen. The game writes what is its own (how wins form, what each
 * symbol pays, its features); the rest is added here from the same figures
 * the maths was published with, so it cannot be forgotten nor disagree:
 *
 *  - every mode with what it does and what it costs;
 *  - the RTP and the maximum win of every mode;
 *  - a guide to every control of the bar;
 *  - the general disclaimer.
 */
import { controlsGuide, type HudMode } from './hud';
import type { EngineKey } from './texts';
import type { Mode, RulesSection } from './types';

type T = (key: EngineKey, values?: Record<string, string | number>) => string;

const figure = (value: number) => String(Number(value.toFixed(2))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export function buildRules(own: RulesSection[], modes: (Mode & { label: string; description: string })[], t: T, has: { autoplay: boolean; turbo: boolean; corners?: boolean }): RulesSection[] {
  const hud: HudMode[] = modes.map(({ name, kind, label, description }) => ({ name, kind, label, description }));
  return [
    ...own,
    {
      title: t('rulesModes'),
      blocks: [{ list: modes.map((mode) => (mode.kind === 'base' ? t('rulesBase', { label: mode.label }) : t('rulesMode', { label: mode.label, description: mode.description, times: figure(mode.cost) }))) }],
    },
    {
      title: t('rulesReturn'),
      blocks: [
        { text: t('rulesReturnText') },
        { table: { head: [t('colMode'), t('colRtp'), t('colMax')], rows: modes.map((mode) => [mode.label, `${mode.rtp.toFixed(2)}%`, t('timesBet', { times: figure(mode.maxWin) })]) } },
      ],
    },
    { title: t('rulesControls'), blocks: [{ list: controlsGuide(t, hud, has) }] },
    { title: t('rulesGeneral'), blocks: [{ text: t('disclaimer') }] },
  ];
}
