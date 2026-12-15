/**
 * Money, as the RGS counts it and as a player reads it.
 *
 * The RGS works in whole micro-units: 1 000 000 is 1.00 of the currency. This
 * module is the only place that turns those into text. Every currency Stake
 * Engine lists is here with its symbol, its decimals and the side the symbol
 * goes on; a code that is not here is shown after the amount, with two
 * decimals. `Intl.NumberFormat` is never given the code: it throws on anything
 * that is not three letters (USDT, TRUMP).
 */
export const UNIT = 1_000_000;

interface Meta {
  symbol: string;
  decimals: number;
  after?: boolean;
}
const before = (symbol: string, decimals = 2): Meta => ({ symbol, decimals });
const after = (symbol: string, decimals = 2): Meta => ({ symbol, decimals, after: true });

export const CURRENCIES: Record<string, Meta> = {
  USD: before('$'), CAD: before('CA$'), JPY: before('¥', 0), EUR: before('€'), RUB: before('₽'), CNY: before('CN¥'), PHP: before('₱'), INR: before('₹'),
  IDR: before('Rp', 0), KRW: before('₩', 0), BRL: before('R$'), MXN: before('MX$'), DKK: after('kr'), PLN: after('zł'), VND: after('₫', 0), TRY: before('₺'),
  CLP: after('CLP', 0), ARS: after('ARS'), PEN: before('S/'), NGN: before('₦'), SAR: after('SAR'), ILS: before('₪'), AED: after('AED'), TWD: before('NT$'),
  NOK: after('kr'), KWD: before('KD', 3), JOD: before('JD', 3), CRC: before('₡'), TND: after('TND', 3), SGD: before('SG$'), MYR: before('RM'), OMR: after('OMR', 3),
  QAR: after('QAR'), BHD: before('BD', 3), PKR: before('₨'), EGP: after('EGP'), NZD: before('NZ$'), BOB: before('Bs'), GHS: before('GH₵'), KES: before('KSh'),
  MAD: after('MAD'), BAM: before('KM'), ISK: after('kr', 0), TZS: before('TSh'), UGX: before('USh', 0), XOF: after('CFA', 0), AUD: before('A$'), BWP: before('P'),
  GEL: before('₾'), HNL: before('L'), JMD: before('J$'), KGS: after('KGS'), MZN: after('MZN'), PGK: before('K'), TMT: after('TMT'), TTD: before('TT$'),
  UAH: before('₴'), XCD: before('EC$'),
  APE: after('APE', 4), BCH: after('BCH', 6), BNB: after('BNB', 6), BTC: after('BTC', 6), BUSD: after('BUSD'), CRO: after('CRO', 4), DAI: after('DAI'),
  DOGE: after('DOGE', 4), EOS: after('EOS', 4), ETH: after('ETH', 6), LINK: after('LINK', 4), LTC: after('LTC', 6), POL: after('POL', 4), SAND: after('SAND', 4),
  SHIB: after('SHIB', 0), SOL: after('SOL', 6), TRUMP: after('TRUMP', 4), TRX: after('TRX', 4), UNI: after('UNI', 4), USDC: after('USDC'), USDT: after('USDT'), XRP: after('XRP', 4),
  // Social casinos: coins, never with a "$".
  XGC: after('GC'), XSC: after('SC'), XEC: after('SC'), XRC: after('SC'), WRW: after('SC'),
};

export const SOCIAL_CURRENCIES = new Set(['XGC', 'XSC', 'XEC', 'XRC', 'WRW']);

const metaOf = (currency: string): Meta => CURRENCIES[currency] ?? after(currency || '?');

/**
 * The amount as digits, e.g. "1,234.50". With `exact`, an amount that the
 * currency's own decimals cannot show (a win of 0.001 on a 0.01 bet) gets as
 * many more as it needs, up to the six the RGS carries, so it is never rounded
 * to 0.00 nor up to 0.01.
 */
export function digits(micro: number, decimals: number, exact = false): string {
  const negative = micro < 0;
  let value = Math.round(Math.abs(micro));
  let shown = Math.min(6, Math.max(0, decimals));
  if (exact) while (shown < 6 && value % 10 ** (6 - shown) !== 0) shown++;
  // Round half up at the last digit shown, in whole numbers: no floating point involved.
  const step = 10 ** (6 - shown);
  value = Math.floor((value + step / 2) / step);
  const whole = Math.floor(value / 10 ** shown);
  const fraction = shown ? `.${String(value % 10 ** shown).padStart(shown, '0')}` : '';
  return `${negative && value > 0 ? '-' : ''}${String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${fraction}`;
}

/** "$10.00", "¥10", "10.00 USDT", "10.00 SC". `exact` is for wins and bets; a balance does not need it. */
export function money(micro: number, currency: string, exact = false): string {
  const meta = metaOf(currency);
  const text = digits(micro, meta.decimals, exact);
  return meta.after ? `${text} ${meta.symbol}` : `${meta.symbol}${text}`;
}
