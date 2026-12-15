/**
 * Every text a player reads goes through here, so that two rules of the
 * review hold by construction:
 *
 *  - English is always there. Another `lang` uses its own texts where the game
 *    has them and English for the rest; an unknown code is English. A text is
 *    asked for by a key the compiler knows, so a key can never reach the screen.
 *  - In a social casino (Stake.us: `social=true`) the game speaks without the
 *    words US rules forbid: the `social` set replaces the English text of every
 *    key it names. `restricted()` finds what must not be there, and the tests
 *    and `npm run review` run it over every text.
 */
export type Texts<Key extends string> = { en: Record<Key, string>; social?: Partial<Record<Key, string>> } & Record<string, Partial<Record<Key, string>> | undefined>;

export interface Speech {
  lang: string;
  social: boolean;
}

/** `{name}` in a text is filled in from `values`. */
export function makeWords<Key extends string>(texts: Texts<Key>, speech: Speech) {
  // A social casino is English only.
  const own = speech.social ? texts.social : speech.lang === 'en' ? undefined : texts[speech.lang];
  return (key: Key, values: Record<string, string | number> = {}): string => {
    const text = own?.[key] ?? texts.en[key];
    return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
  };
}

/**
 * Words that must not be seen in a social casino, from Stake Engine's
 * jurisdiction requirements, with a few that contain them ("paytable",
 * "payout", "payline": "pay" is restricted). Matched as whole words.
 */
export const RESTRICTED = [
  'at the cost of', 'be awarded to player\'s accounts', 'bet', 'bets', 'betting', 'bonus buy', 'bought', 'buy', 'buy bonus', 'cash', 'cost of', 'credit', 'credits',
  'currency', 'deposit', 'fund', 'funds', 'gamble', 'gambling', 'money', 'paid', 'paid out', 'pay', 'pay out', 'payer', 'pays', 'pays out', 'place your bets',
  'purchase', 'rebet', 'stake', 'total bet', 'wager', 'wagers', 'withdraw', 'win feature', 'paytable', 'pay table', 'payout', 'payouts', 'payline', 'paylines',
];

/** The restricted words found in a text, each once, as written in the list. */
export function restricted(text: string): string[] {
  const plain = text.toLowerCase().replace(/[’`]/g, "'");
  return RESTRICTED.filter((word) => new RegExp(`(^|[^a-z])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`).test(plain));
}
