import { describe, expect, it } from 'vitest';
import { ENGINE_TEXTS } from '../src/engine/texts';
import { makeWords, restricted, type Texts } from '../src/engine/words';
import { TEXTS } from '../src/game/texts';

const SETS: [string, Texts<string>][] = [['engine', ENGINE_TEXTS as Texts<string>], ['game', TEXTS as Texts<string>]];

describe('texts', () => {
  it.each(SETS)('%s: nothing a social casino shows uses a restricted word', (_, texts) => {
    const say = makeWords(texts, { lang: 'en', social: true });
    const found = Object.keys(texts.en).flatMap((key) => restricted(say(key)).map((word) => `${key}: "${word}"`));
    expect(found).toEqual([]);
  });

  it.each(SETS)('%s: a social text only replaces a text that exists, and keeps its {values}', (_, texts) => {
    const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [lang, set] of Object.entries(texts)) {
      if (lang === 'en' || !set) continue;
      for (const [key, text] of Object.entries(set)) {
        expect(texts.en[key], `${lang}.${key} has no English text`).toBeTypeOf('string');
        expect(names(text as string), `${lang}.${key}`).toEqual(names(texts.en[key]));
      }
    }
  });

  it('falls back to English for a language the game does not have', () => {
    const say = makeWords(ENGINE_TEXTS as Texts<string>, { lang: 'zz', social: false });
    expect(say('balance')).toBe(ENGINE_TEXTS.en.balance);
  });

  it('finds restricted words as whole words only', () => {
    expect(restricted('Place your bets')).toContain('bets');
    expect(restricted('Buy bonus for $10')).toEqual(expect.arrayContaining(['buy', 'buy bonus']));
    expect(restricted('Alphabet soup, a better day')).toEqual([]);
  });
});
