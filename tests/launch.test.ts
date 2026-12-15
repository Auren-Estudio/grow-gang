import { describe, expect, it } from 'vitest';
import { readLaunch, rgsBase } from '../src/engine/launch';

describe('launch', () => {
  it('adds the scheme to the bare host Stake Engine sends', () => {
    expect(rgsBase('rgs.engine.io')).toBe('https://rgs.engine.io');
    expect(rgsBase('rgs.engine.io/')).toBe('https://rgs.engine.io');
    expect(rgsBase('https://rgs.engine.io')).toBe('https://rgs.engine.io');
    expect(rgsBase('localhost:5180')).toBe('http://localhost:5180');
    expect(rgsBase(null)).toBe('');
  });

  it('reads a play link', () => {
    const launch = readLaunch('?sessionID=abc&rgs_url=rgs.engine.io&lang=DE&currency=eur&device=mobile&social=true&demo=false');
    expect(launch).toMatchObject({ sessionID: 'abc', rgs: 'https://rgs.engine.io', lang: 'de', currency: 'EUR', device: 'mobile', social: true, demo: false, replay: null });
  });

  it('reads a replay link', () => {
    const launch = readLaunch('?replay=true&game=g&version=3&mode=base&event=42&rgs_url=rgs.engine.io&currency=USD&amount=1000000');
    expect(launch.replay).toEqual({ game: 'g', version: '3', mode: 'base', event: '42', amount: 1000000 });
  });

  it('survives a link with nothing in it', () => {
    expect(readLaunch('')).toMatchObject({ sessionID: '', rgs: '', lang: 'en', device: 'desktop', social: false, replay: null });
  });
});
