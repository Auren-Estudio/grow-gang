/**
 * What the page was opened with. Stake Engine launches a game as
 *   …/?sessionID=…&rgs_url=…&lang=en&currency=USD&device=desktop&social=false&demo=false
 * and a replay as
 *   …/?replay=true&game=…&version=…&mode=…&event=…&rgs_url=…&currency=…&amount=…&lang=…&social=…
 * Nothing here is ever hardcoded: the RGS host in particular can change at any time.
 */
export interface Launch {
  sessionID: string;
  /** Where the RGS answers, with its scheme and no slash at the end; '' when the link gave none. */
  rgs: string;
  lang: string;
  /** The currency the link asks for; the session's own (from authenticate) wins once known. */
  currency: string;
  device: 'desktop' | 'mobile' | 'tablet';
  social: boolean;
  demo: boolean;
  replay: { game: string; version: string; mode: string; event: string; amount: number | null } | null;
}

/** `rgs_url` arrives as a bare host ("rgs.engine.io"): the scheme is ours to add. A machine of the local network is plain http. */
export function rgsBase(value: string | null): string {
  const host = (value ?? '').trim().replace(/\/+$/, '');
  if (!host) return '';
  if (/^https?:\/\//i.test(host)) return host;
  const local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/i.test(host);
  return `${local ? 'http' : 'https'}://${host}`;
}

export function readLaunch(search: string = location.search): Launch {
  const q = new URLSearchParams(search);
  // Only while developing (this is not in a build): a bare http://localhost:5180 plays against the test RGS that serves the page.
  if (import.meta.env?.DEV && typeof location !== 'undefined' && !q.get('replay')) {
    if (!q.get('rgs_url')) q.set('rgs_url', location.host);
    if (!q.get('sessionID')) q.set('sessionID', 'test');
  }
  const flag = (name: string) => (q.get(name) ?? '').toLowerCase() === 'true';
  const device = (q.get('device') ?? '').toLowerCase();
  const amount = Number(q.get('amount'));
  return {
    sessionID: q.get('sessionID') ?? '',
    rgs: rgsBase(q.get('rgs_url')),
    lang: (q.get('lang') ?? 'en').toLowerCase(),
    currency: (q.get('currency') ?? '').toUpperCase(),
    device: device === 'mobile' || device === 'tablet' ? device : 'desktop',
    social: flag('social'),
    demo: flag('demo'),
    replay: flag('replay')
      ? { game: q.get('game') ?? '', version: q.get('version') ?? '', mode: q.get('mode') ?? '', event: q.get('event') ?? '', amount: Number.isFinite(amount) && amount > 0 ? Math.round(amount) : null }
      : null,
  };
}
