import { describe, expect, it } from 'vitest';
import { money, UNIT } from '../src/engine/money';

describe('money', () => {
  it('writes each currency as Stake Engine asks', () => {
    expect(money(10 * UNIT, 'USD')).toBe('$10.00');
    expect(money(1234.5 * UNIT, 'USD')).toBe('$1,234.50');
    expect(money(10 * UNIT, 'JPY')).toBe('¥10');
    expect(money(10 * UNIT, 'EUR')).toBe('€10.00');
  });

  it('puts a code after the amount when the currency has no symbol of its own', () => {
    expect(money(10 * UNIT, 'USDT')).toMatch(/^10\.00\sUSDT$/);
    expect(money(10 * UNIT, 'BTC')).toMatch(/\sBTC$/);
  });

  it('never shows a dollar sign for social coins', () => {
    for (const [code, name] of [['XSC', 'SC'], ['XGC', 'GC']]) {
      const text = money(10 * UNIT, code);
      expect(text).toContain(name);
      expect(text).not.toContain('$');
    }
  });

  it('writes an unknown currency with its code instead of failing', () => {
    expect(money(10 * UNIT, 'ZZZ')).toContain('ZZZ');
    expect(money(10 * UNIT, '')).toMatch(/10/);
  });

  it('does not round a small bet away', () => {
    expect(money(0.1 * UNIT, 'USD', true)).toBe('$0.10');
  });
});
