/**
 * The page around the game: the bar of controls, the panels that confirm an
 * autoplay or a dear mode, the notices and the rules. It is plain HTML over
 * the canvas, so text stays sharp at any size and a currency of any length
 * finds room.
 *
 * What the review asks of the controls is decided here, once:
 *  - the space bar is the bet button, from anywhere on the page, and never scrolls it;
 *  - autoplay and any mode over twice the bet open a panel that states the price: one press never bets;
 *  - the sound switch is the only way sound reaches the speakers (audio.ts);
 *  - CONTROLS is both the bar and the guide in the rules, so no button can be left unexplained.
 */
import type { Channel, Sound } from './audio';
import type { Session, SessionState } from './session';
import type { EngineKey } from './texts';
import { meterLoading } from './loading';
import type { Controls, ControlsState, RulesSection } from './types';

type T = (key: EngineKey, values?: Record<string, string | number>) => string;

export interface HudMode {
  name: string;
  kind: 'base' | 'toggle' | 'instant';
  label: string;
  description: string;
  /** A picture for the mode's card in the bonus shop (corners layout), relative to the page. */
  art?: string;
}

const ICONS = {
  spin: 'M12 4a8 8 0 1 1-7.4 5h2.2A6 6 0 1 0 12 6v3L7.5 5.5 12 2z',
  stop: 'M7 7h10v10H7z',
  minus: 'M5 11h14v2H5z',
  plus: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z',
  auto: 'M12 5V2l5 4-5 4V7a5 5 0 0 0-4.9 6H5.100A7 7 0 0 1 12 5zm0 14v3l-5-4 5-4v3a5 5 0 0 0 4.9-6h2A7 7 0 0 1 12 19z',
  turbo: 'M13 2 4 14h6l-1 8 9-12h-6z',
  // Two bolts of the same size, side by side.
  turbo2: 'M7.18 3 1.6 13.8h3.72l-.62 7.2 5.58-10.8H6.56zM17.98 3l-5.58 10.8h3.72l-.62 7.2 5.58-10.8h-3.72z',
  // A pixel-art alien in the spirit of old arcade games (our own sprite: a dome, three eyes, little legs).
  alien: 'M7.6 3.2h8.8v2.2h-8.8zM5.4 5.4h13.2v2.2h-13.2zM3.2 7.6h4.4v2.2h-4.4zM9.8 7.6h4.4v2.2h-4.4zM16.4 7.6h4.4v2.2h-4.4zM1.0 9.8h22.0v2.2h-22.0zM1.0 12.0h22.0v2.2h-22.0zM3.2 14.2h2.2v2.2h-2.2zM7.6 14.2h8.8v2.2h-8.8zM18.6 14.2h2.2v2.2h-2.2zM1.0 16.4h2.2v2.2h-2.2zM7.6 16.4h2.2v2.2h-2.2zM14.2 16.4h2.2v2.2h-2.2zM20.8 16.4h2.2v2.2h-2.2zM3.2 18.6h2.2v2.2h-2.2zM18.6 18.6h2.2v2.2h-2.2z',
  soundOn: 'M4 9h4l5-4v14l-5-4H4zm12.5 3a4 4 0 0 0-2-3.500v7a4 4 0 0 0 2-3.500zm-2-8v2.100a6 6 0 0 1 0 11.800V20a8 8 0 0 0 0-16z',
  soundOff: 'M4 9h4l5-4v14l-5-4H4zm17 .400L19.6 8 17.5 10.1 15.4 8 14 9.400l2.1 2.100L14 13.600l1.4 1.4 2.1-2.1 2.1 2.1 1.4-1.4-2.1-2.100z',
  info: 'M11 10h2v8h-2zm0-4h2v2h-2zm1-4a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16z',
  menu: 'M4 6h16v2.500H4zm0 4.750h16v2.500H4zM4 15.500h16V18H4z',
  close: 'M6.300 4.500 12 10.200l5.700-5.700 1.800 1.800-5.700 5.700 5.700 5.700-1.800 1.800-5.700-5.700-5.700 5.700-1.800-1.800 5.700-5.700-5.700-5.700z',
  left: 'M15.500 4.500 8 12l7.500 7.500-2 2L4 12l9.500-9.500z',
  right: 'M8.500 4.500 16 12l-7.500 7.500 2 2L20 12l-9.500-9.500z',
  up: 'M4.500 15.500 12 8l7.500 7.500 2-2L12 4l-9.500 9.500z',
  down: 'M4.500 8.500 12 16l7.500-7.500 2 2L12 20l-9.500-9.500z',
  star: 'M12 2.500l2.900 6 6.600.8-4.900 4.500 1.300 6.500L12 17l-5.900 3.300 1.300-6.500L2.500 9.300l6.600-.8z',
  music: 'M9 4l11-2v12.800a3.200 3.200 0 1 1-2.500-3.100V6.600l-6 1.100v9.100a3.200 3.200 0 1 1-2.500-3.100z',
  effects: 'M12 2l1.900 5.100L19 9l-5.100 1.900L12 16l-1.900-5.100L5 9l5.100-1.900zM18.500 14l.9 2.600 2.600.9-2.600.9-.9 2.600-.9-2.600-2.600-.9 2.600-.9zM6 15l.7 1.800 1.800.7-1.800.7L6 20l-.7-1.800-1.800-.7 1.800-.7z',
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
/** The numbers of spins the autoplay list offers. */
const AUTOPLAY = [10, 25, 50, 100, 250, 500];
const icon = (name: keyof typeof ICONS) => `<svg viewBox="0 0 24 24" aria-hidden="true"${name === 'alien' ? ' shape-rendering="crispEdges"' : ''}><path d="${ICONS[name]}"/></svg>`;

function button(className: string, label: string, glyph?: keyof typeof ICONS, text?: string) {
  const node = el('button', className);
  node.type = 'button';
  node.title = label;
  node.setAttribute('aria-label', label);
  if (glyph) node.innerHTML = icon(glyph);
  if (text !== undefined) node.append(el('span', '', text));
  return node;
}

/** The frame every screen of the game lives in: the stage, the bar, and the layer of panels over both. */
export interface Shell {
  stage: HTMLElement;
  bar: HTMLElement;
  /** A line over the board; '' removes it. */
  caption(text: string): void;
  /** A passing message. */
  notice(text: string): void;
  /** A message that only reloading gets past. */
  fatal(text: string, reload: string): void;
  /** The loading screen, for a game that dresses it (`Game.loading`). Gone once the game is built. */
  loader: HTMLElement;
  /** How far the loading has come, 0 to 1: the bar (`--p` on the loading screen) follows it. */
  progress(share: number): void;
  /** The game is built: the bar fills up and the loading screen fades away. */
  loaded(): void;
  /** A panel in the middle of the screen. Returns the function that closes it. */
  panel(title: string, body: (Node | string)[], actions: { label: string; primary?: boolean; run?: () => void }[], wide?: boolean): () => void;
  panelOpen(): boolean;
}

export function createShell(root: HTMLElement, title: string, loading: string): Shell {
  root.innerHTML = '';
  const stage = el('div', 'stage');
  const caption = el('div', 'caption');
  const bar = el('div', 'bar');
  const layer = el('div', 'layer');
  const loader = el('div', 'loader');
  loader.setAttribute('role', 'progressbar');
  loader.setAttribute('aria-label', loading);
  loader.setAttribute('aria-valuemin', '0');
  loader.setAttribute('aria-valuemax', '100');
  loader.append(el('strong', '', title), el('span', '', loading), el('i'));
  const progress = (share: number) => {
    loader.style.setProperty('--p', share.toFixed(3));
    loader.setAttribute('aria-valuenow', String(Math.round(share * 100)));
  };
  progress(0);
  const unmeter = meterLoading(progress);
  caption.hidden = true;
  stage.append(caption);
  root.append(stage, bar, layer, loader);

  // One unit of the bar's design (960 × 540 wide, 540 × 960 upright) in pixels: everything in it scales together.
  const measure = () => {
    const [w, h] = [window.innerWidth, window.innerHeight];
    const tall = h > w * 1.1;
    root.dataset.shape = tall ? 'tall' : 'wide';
    root.dataset.size = Math.min(w, h) < 300 ? 'small' : 'normal';
    root.style.setProperty('--u', `${(tall ? Math.min(w / 540, h / 960) : Math.min(w / 960, h / 540)).toFixed(4)}px`);
  };
  measure();
  window.addEventListener('resize', measure);
  // Two fingers or a double tap must not zoom the casino's page.
  for (const type of ['gesturestart', 'dblclick']) document.addEventListener(type, (event) => event.preventDefault(), { passive: false });

  let noticeTimer = 0;
  const open = new Set<HTMLElement>();
  return {
    stage,
    bar,
    caption(text) {
      caption.textContent = text;
      caption.hidden = !text;
    },
    notice(text) {
      layer.querySelector('.notice')?.remove();
      const box = el('div', 'notice', text);
      box.setAttribute('role', 'status');
      layer.append(box);
      clearTimeout(noticeTimer);
      noticeTimer = window.setTimeout(() => box.remove(), 3500);
    },
    fatal(text, reload) {
      unmeter();
      loader.remove();
      const box = el('div', 'fatal');
      box.setAttribute('role', 'alert');
      const again = button('primary', reload, undefined, reload);
      again.addEventListener('click', () => location.reload());
      box.append(el('p', '', text), again);
      layer.append(box);
    },
    loader,
    progress,
    loaded() {
      unmeter();
      if (!loader.isConnected || loader.classList.contains('done')) return;
      progress(1);
      // The bar is seen full for a moment (style.css: --p glides), then the screen fades over the game.
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.setTimeout(() => {
        loader.classList.add('done');
        window.setTimeout(() => loader.remove(), still ? 0 : 450);
      }, still ? 0 : 500);
    },
    panel(heading, body, actions, wide = false) {
      const veil = el('div', 'veil');
      const box = el('div', wide ? 'panel wide' : 'panel');
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      box.setAttribute('aria-label', heading);
      const content = el('div', 'panel-body');
      for (const part of body) content.append(typeof part === 'string' ? el('p', '', part) : part);
      const foot = el('div', 'panel-actions');
      const close = () => {
        veil.remove();
        open.delete(veil);
      };
      for (const action of actions) {
        const press = button(action.primary ? 'primary' : '', action.label, undefined, action.label);
        press.addEventListener('click', () => {
          close();
          action.run?.();
        });
        foot.append(press);
      }
      box.append(el('h2', '', heading), content, foot);
      veil.append(box);
      veil.addEventListener('pointerdown', (event) => {
        if (event.target === veil) close();
      });
      layer.append(veil);
      open.add(veil);
      (foot.querySelector('button.primary') as HTMLElement | null)?.focus();
      return close;
    },
    panelOpen: () => open.size > 0,
  };
}

/** The sections of the rules, as a scrolling document inside a panel. */
export function rulesBody(sections: RulesSection[]): HTMLElement {
  const body = el('div', 'rules');
  for (const section of sections) {
    body.append(el('h3', '', section.title));
    for (const block of section.blocks) {
      if ('text' in block) body.append(el('p', '', block.text));
      else if ('list' in block) {
        const list = el('ul');
        for (const item of block.list) list.append(el('li', '', item));
        body.append(list);
      } else {
        const table = el('table');
        const head = el('tr');
        for (const cell of block.table.head) head.append(el('th', '', cell));
        table.append(head);
        for (const row of block.table.rows) {
          const line = el('tr');
          for (const cell of row) line.append(el('td', '', cell));
          table.append(line);
        }
        body.append(table);
      }
    }
  }
  return body;
}

export interface HudOptions {
  shell: Shell;
  session: Session<unknown>;
  sound: Sound;
  t: T;
  /** An amount of the session's currency; `exact` shows a win or a bet to its last decimal. */
  money(micro: number, exact?: boolean): string;
  modes: HudMode[];
  rules(): RulesSection[];
  /** Pressing spin during a round skips its animations (where the jurisdiction allows it). */
  skip(): void;
  /** The game draws the controls itself: the bar stays empty and `changed` is told instead. */
  own?: (state: ControlsState) => void;
  superTurbo: boolean;
  /** Where the controls go: see `Game.layout`. */
  layout?: 'bar' | 'corners';
}

/** Every control of the bar, in order; the guide in the rules is written from the same list. */
export function controlsGuide(t: T, modes: HudMode[], has: { autoplay: boolean; turbo: boolean; corners?: boolean }): string[] {
  const extra = modes.some((mode) => mode.kind !== 'base');
  return [
    t('guideSpin'),
    t('guideBet'),
    ...(has.autoplay ? [t('guideAutoplay')] : []),
    ...(has.turbo ? [t('guideTurbo')] : []),
    ...(has.corners && extra ? [t('guideBonus')] : []),
    ...modes.filter((mode) => mode.kind !== 'base').map((mode) => t(mode.kind === 'toggle' ? 'guideToggle' : 'guideInstant', { label: mode.label })),
    // The corners' menu has no sound switch: each channel's chip silences it (user's call, 2026-12-15).
    ...(has.corners ? [t('guideMenu')] : [t('guideSound')]),
    t('guideInfo'),
    t('guideDisplays'),
  ];
}

export function createHud({ shell, session, sound, t, money, modes, rules, own, superTurbo, layout = 'bar' }: HudOptions) {
  const { bar } = shell;
  const allowed = { autoplay: !session.jurisdiction.disabledAutoplay, turbo: !session.jurisdiction.disabledTurbo, space: !session.jurisdiction.disabledSpacebar };

  const field = (className: string, label: string) => {
    const box = el('div', `field ${className}`);
    const value = el('output');
    box.append(el('label', '', label), value);
    return { box, value };
  };
  const balance = field('balance', t('balance'));
  const win = field('win', t('win'));
  const bet = field('bet', t('bet'));
  const down = button('round', t('betDown'), 'minus');
  const up = button('round', t('betUp'), 'plus');
  const betBox = el('div', 'betbox');
  betBox.append(down, bet.box, up);

  const info = button('round', t('info'), 'info');
  const mute = button('round', t('sound'), 'soundOn');
  const turbo = button('round toggle', t('turbo'), 'turbo');
  const auto = button('round toggle', t('autoplay'), 'auto');
  const tools = el('div', 'tools');
  tools.append(info, mute);
  if (allowed.turbo) tools.append(turbo);
  if (allowed.autoplay) tools.append(auto);
  const autoLeft = el('b', 'left');
  auto.append(autoLeft);

  const spin = button('spin', t('spin'), 'spin');
  const modeRow = el('div', 'modes');
  const modeButtons = new Map<string, HTMLButtonElement>();
  for (const mode of modes.filter((m) => m.kind !== 'base')) {
    const press = button('mode', mode.label, undefined, mode.label);
    modeButtons.set(mode.name, press);
    modeRow.append(press);
  }
  const corners = layout === 'corners' && !own;
  const popups: HTMLElement[] = [];
  /** The corners layout's autoplay list while it is open. */
  let autoList: HTMLElement | null = null;
  /** The corners layout's bonus key: shut while a round plays. */
  let bonusKey: HTMLButtonElement | null = null;
  /** The corners layout's settings list (sound, rules): it may be opened and stay open while a round plays. */
  let settingsList: HTMLElement | null = null;
  const betGrid = el('div', 'choices');
  const shop = corners && modes.some((m) => m.kind !== 'base') ? buildShop() : null;
  if (corners) {
    placeCorners();
  } else if (!own) bar.append(modeRow, balance.box, win.box, betBox, tools, spin);

  /**
   * The corners layout. The same buttons as the bar, placed as in a slot of the studio: left, a big bonus key that
   * opens the modes, with the balance under it; the win in the middle; right, spin, a column of menu, autoplay and
   * turbo, and the bet under them. Rules and sound live in the menu. Upright, all of it in a block under the scene.
   */
  function placeCorners() {
    bar.classList.add('corners');
    // Mode buttons and the menu's buttons stay in the page while their list is shut, so a press on them
    // (and `npm run review`) still reaches them.
    const popup = (className: string, items: HTMLElement[]) => {
      const box = el('div', `popup ${className}`);
      box.hidden = true;
      box.append(...items);
      popups.push(box);
      return box;
    };
    const opener = (key: HTMLElement, box: HTMLElement, fill?: () => void, anytime = false) => {
      key.setAttribute('aria-haspopup', 'true');
      key.setAttribute('aria-expanded', 'false');
      key.addEventListener('click', () => {
        const shut = box.hidden;
        closePopups();
        if (!shut || (!anytime && !idle())) return;
        fill?.();
        box.hidden = false;
        key.setAttribute('aria-expanded', 'true');
        placePopup(key, box);
      });
    };

    const extra = modes.filter((m) => m.kind !== 'base');
    const bonus = button('key bonus', t('bonusKey'), 'star', t('bonusKey'));
    bonusKey = bonus;
    bonus.setAttribute('aria-haspopup', 'dialog');
    bonus.addEventListener('click', () => {
      closePopups();
      if (idle()) openShop(true);
    });
    const leftSide = el('div', 'side left');
    leftSide.dataset.reserve = 'left';
    if (extra.length) leftSide.append(bonus);
    leftSide.append(balance.box);

    const menu = button('key small menu', t('menu'), 'menu');
    // The settings: a volume for the music and one for the effects (the chip of each silences it), and the way to
    // the rules. No separate sound switch (user's call, 2026-12-15): both chips off is every sound off.
    // The switch is gone, so a silence remembered from before it would have no way back: sound starts on.
    if (sound.muted) sound.setMuted(false);
    for (const press of [info, mute]) press.className = 'row';
    info.innerHTML = `<span class="chip">${icon('info')}</span>`;
    info.append(el('span', 'name', t('info')));
    mute.dataset.text = t('sound');
    const volume = (channel: Channel, glyph: keyof typeof ICONS, label: string, slider: string) => {
      const row = el('div', 'row');
      const chip = button('chip', label, glyph);
      chip.dataset.ui = channel;
      const range = el('input');
      range.type = 'range';
      range.min = '0';
      range.max = '100';
      range.step = '1';
      range.setAttribute('aria-label', slider);
      let before = sound.level(channel) || 1;
      const show = () => {
        const level = sound.level(channel);
        range.value = String(Math.round(level * 100));
        range.style.setProperty('--at', `${Math.round(level * 100)}%`);
        chip.setAttribute('aria-pressed', String(level === 0));
      };
      range.addEventListener('input', () => sound.setLevel(channel, Number(range.value) / 100));
      chip.addEventListener('click', () => {
        const level = sound.level(channel);
        if (level > 0) before = level;
        sound.setLevel(channel, level > 0 ? 0 : before);
      });
      sound.onLevel(show);
      show();
      row.append(chip, range);
      return row;
    };
    const menuList = popup('popup-menu sheet', [
      el('h2', '', t('settings')),
      volume('music', 'music', t('music'), t('musicVolume')),
      volume('effects', 'effects', t('effects'), t('effectsVolume')),
      info,
    ]);
    // The settings open in the middle of a round too (user, 2026-12-15).
    opener(menu, menuList, undefined, true);
    settingsList = menuList;
    for (const press of [auto, turbo]) press.className = 'key small toggle';
    const keys = el('div', 'keys');
    keys.append(menu);
    if (allowed.autoplay) keys.append(auto);
    if (allowed.turbo) keys.append(turbo);
    spin.className = 'spin key big';
    down.className = 'key step down';
    up.className = 'key step up';
    down.innerHTML = `${icon('left')}${icon('down')}`;
    up.innerHTML = `${icon('right')}${icon('up')}`;
    const rightSide = el('div', 'side right');
    rightSide.dataset.reserve = 'right';
    const play = el('div', 'play');
    play.append(keys, spin);
    rightSide.append(play, betBox);
    win.box.dataset.reserve = 'bottom';
    // The bet: its plate opens the list of every level.
    bet.box.dataset.ui = 'bet-open';
    bet.box.setAttribute('role', 'button');
    bet.box.tabIndex = 0;
    bet.box.title = t('betChoose');
    const betList = popup('popup-bet sheet', [el('h2', '', t('bet')), el('p', '', t('betChoose')), betGrid]);
    betGrid.setAttribute('role', 'listbox');
    betGrid.setAttribute('aria-label', t('betChoose'));
    opener(bet.box, betList, fillBets);
    bet.box.addEventListener('keydown', (event) => (event.key === 'Enter' || event.key === ' ') && (event.preventDefault(), event.stopPropagation(), bet.box.click()));
    bar.append(leftSide, win.box, rightSide, ...(shop ? [shop.box] : []), menuList, betList);

    window.addEventListener('pointerdown', (event) => {
      const target = event.target as Node;
      if (popups.some((box) => box.contains(target)) || [bonus, menu, bet.box, auto].some((key) => key.contains(target)) || autoList?.contains(target)) return;
      closePopups();
    });
    window.addEventListener('resize', () => closePopups());
    // An item chosen closes its list.
    info.addEventListener('click', () => closePopups());
  }
  /**
   * The bonus shop of the corners layout, as Sinkin' Rich's: one sheet over the game with a card for each bonus to
   * buy (its name, what it does, its picture, its price at the bet chosen and its buy key), a row with a switch for
   * each mode that changes every spin, and the balance and the bet, which can be changed there. The buy keys and the
   * switches are the mode buttons themselves (data-ui="mode"), so each still asks first, with its price.
   */
  function buildShop() {
    const box = el('div', 'shop');
    box.hidden = true;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', t('shopTitle'));
    const sheet = el('div', 'shop-sheet');
    const head = el('header');
    const close = button('shop-close', t('close'), 'close');
    close.addEventListener('click', () => openShop(false));
    head.append(el('h2', 'shop-title', t('shopTitle')), close);
    const cards = el('div', 'shop-cards');
    const rows = el('div', 'shop-modes');
    const prices = new Map<string, HTMLOutputElement>();
    modes.filter((mode) => mode.kind === 'instant').forEach((mode, i) => {
      const card = el('article', 'shop-card');
      card.dataset.mode = mode.name;
      card.style.setProperty('--i', String(i));
      const body = el('div', 'body');
      body.append(el('p', '', mode.description));
      if (mode.art) {
        const art = el('img', 'art');
        art.src = mode.art;
        art.alt = '';
        body.append(art);
      }
      const foot = el('div', 'foot');
      const price = el('output', 'price');
      prices.set(mode.name, price);
      const press = modeButtons.get(mode.name)!;
      press.className = 'mode buy';
      foot.append(price, press);
      card.append(el('h3', '', mode.label), body, foot);
      cards.append(card);
    });
    modes.filter((mode) => mode.kind === 'toggle').forEach((mode) => {
      const row = el('div', 'shop-mode');
      row.dataset.mode = mode.name;
      const words = el('div', 'words');
      words.append(el('b', '', mode.label), el('span', '', mode.description));
      const price = el('output', 'price');
      prices.set(mode.name, price);
      const press = modeButtons.get(mode.name)!;
      press.className = 'mode switch';
      press.setAttribute('role', 'switch');
      row.append(words, price, press);
      rows.append(row);
    });
    const foot = el('footer');
    const balanceRead = el('div', 'read');
    const balanceOut = el('output');
    balanceRead.append(el('label', '', t('balance')), balanceOut);
    const less = button('step', t('betDown'), 'minus');
    const more = button('step', t('betUp'), 'plus');
    less.addEventListener('click', () => session.stepBet(-1));
    more.addEventListener('click', () => session.stepBet(1));
    const betRead = el('div', 'read');
    const betOut = el('output');
    betRead.append(el('label', '', t('bet')), betOut);
    const stepper = el('div', 'bet');
    stepper.append(less, betRead, more);
    foot.append(balanceRead, stepper);
    sheet.append(head, cards);
    if (rows.children.length) sheet.append(rows);
    sheet.append(foot);
    box.append(sheet);
    // A press on the dim around the sheet closes it.
    box.addEventListener('pointerdown', (event) => event.target === box && openShop(false));
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !box.hidden && !shell.panelOpen()) openShop(false);
    });
    const show = (state: SessionState, free: boolean) => {
      const say = (out: HTMLOutputElement, text: string) => out.dataset.value !== text && (out.textContent = out.dataset.value = text);
      for (const [name, out] of prices) say(out, money(session.cost(name), true));
      say(balanceOut, money(state.balance));
      say(betOut, money(state.bet, true));
      less.disabled = !free || !session.canStep(-1);
      more.disabled = !free || !session.canStep(1);
    };
    return { box, show };
  }
  function openShop(open: boolean) {
    if (!shop) return;
    shop.box.hidden = !open;
    bar.classList.toggle('shopping', open);
    // Opened afresh each time, so the cards come in again.
    if (open) {
      shop.box.classList.remove('open');
      void shop.box.offsetWidth;
      shop.box.classList.add('open');
      shop.box.querySelector<HTMLElement>('.shop-close')?.focus();
    }
  }
  /** Shuts the lists over the keys, all but `keep` (left as it is). */
  function closePopups(keep: HTMLElement | null = null) {
    for (const box of popups) if (box !== keep) box.hidden = true;
    autoList?.remove();
    autoList = null;
    for (const key of bar.querySelectorAll('[aria-expanded]')) if (!keep || keep.hidden || !key.matches('.menu')) key.setAttribute('aria-expanded', 'false');
  }
  /** Over its key, inside the window. */
  function placePopup(key: HTMLElement, box: HTMLElement) {
    const frame = bar.getBoundingClientRect();
    const at = key.getBoundingClientRect();
    const gap = 8;
    box.style.bottom = `${Math.max(gap, frame.bottom - at.top + gap)}px`;
    const width = box.offsetWidth;
    const x = Math.min(Math.max(gap, at.left + at.width / 2 - width / 2 - frame.left), frame.width - width - gap);
    box.style.left = `${Math.max(gap, x)}px`;
  }
  /** The bet list: every level, what a spin costs at each in the current mode, the one that is on lit up. */
  function fillBets() {
    betGrid.replaceChildren();
    const { levels, bet: on } = session.state;
    const cost = session.modeOf(session.state.mode).cost;
    for (const level of levels) {
      const amount = money(Math.round(level * cost), true);
      const press = button('choice', amount, undefined, amount);
      press.setAttribute('role', 'option');
      press.setAttribute('aria-selected', String(level === on));
      press.addEventListener('click', () => {
        session.setBet(level);
        closePopups();
      });
      betGrid.append(press);
    }
    requestAnimationFrame(() => betGrid.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }));
  }

  /**
   * Autoplay in the corners layout: a list over the spin key (as Sinkin' Rich's) instead of a panel in the middle.
   * It states the price of a spin and starts nothing until its start key is pressed. Built when opened and taken
   * away when shut, so nothing looks for it while it is not there.
   */
  function openAutoplay() {
    if (autoList) return closePopups();
    closePopups();
    let spins = AUTOPLAY[0];
    const box = el('div', 'popup popup-auto sheet panel');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', t('autoplay'));
    const grid = el('div', 'choices');
    grid.setAttribute('role', 'listbox');
    grid.setAttribute('aria-label', t('autoplaySpins'));
    const startKey = button('primary', t('autoplayStart', { spins }), undefined, t('autoplayStart', { spins }));
    const pick = (count: number) => {
      spins = count;
      for (const other of grid.children) other.setAttribute('aria-selected', String(Number((other as HTMLElement).dataset.count) === count));
      startKey.lastElementChild!.textContent = t('autoplayStart', { spins });
      startKey.title = startKey.lastElementChild!.textContent;
    };
    for (const count of AUTOPLAY) {
      const press = button('choice', String(count), undefined, String(count));
      press.dataset.count = String(count);
      press.setAttribute('role', 'option');
      press.addEventListener('click', () => ((other.value = ''), pick(count)));
      grid.append(press);
    }
    const other = el('input', 'other');
    other.type = 'number';
    other.inputMode = 'numeric';
    other.min = '1';
    other.max = '1000';
    other.step = '1';
    other.placeholder = t('autoplayOther');
    other.setAttribute('aria-label', t('autoplaySpins'));
    other.addEventListener('input', () => {
      const count = Math.min(1000, Math.floor(Number(other.value)));
      if (count >= 1) pick(count);
    });
    other.addEventListener('keydown', (event) => event.key === 'Enter' && startKey.click());
    startKey.addEventListener('click', () => {
      closePopups();
      session.startAutoplay(spins);
    });
    const actions = el('div', 'panel-actions');
    actions.append(other, startKey);
    box.append(el('h2', '', t('autoplay')), el('p', 'lead', t('autoplaySpins')), grid, actions, el('p', 'cost', t('autoplayText', { cost: money(session.cost(), true) })));
    bar.append(box);
    autoList = box;
    pick(spins);
    auto.setAttribute('aria-expanded', 'true');
    placePopup(spin, box);
  }

  // What `npm run review` looks for, the same in every game.
  const hooks: [HTMLElement, string][] = [[spin, 'spin'], [balance.value, 'balance'], [bet.value, 'bet'], [win.value, 'win'], [up, 'bet-up'], [down, 'bet-down'], [info, 'rules'], [mute, 'sound'], [turbo, 'turbo'], [auto, 'autoplay']];
  for (const [node, name] of hooks) node.dataset.ui = name;
  for (const press of modeButtons.values()) press.dataset.ui = 'mode';

  const idle = () => session.state.phase === 'idle' && !session.state.autoplay;

  // ── Confirmations ─────────────────────────────────────────────
  function askAutoplay() {
    let spins = 10;
    const choices = el('div', 'choices');
    const start = { label: t('autoplayStart', { spins }), primary: true, run: () => session.startAutoplay(spins) };
    shell.panel(t('autoplay'), [t('autoplayText', { cost: money(session.cost(), true) }), choices], [{ label: t('cancel') }, start]);
    for (const count of [10, 25, 50, 100]) {
      const press = button(count === spins ? 'choice on' : 'choice', String(count), undefined, String(count));
      press.addEventListener('click', () => {
        spins = count;
        for (const other of choices.children) other.classList.toggle('on', other === press);
        const primary = document.querySelector<HTMLElement>('.panel-actions .primary span');
        if (primary) primary.textContent = t('autoplayStart', { spins });
      });
      choices.append(press);
    }
  }

  function pressMode(mode: HudMode) {
    if (!idle()) return;
    const { cost } = session.modeOf(mode.name);
    const values = { description: mode.description, cost: money(session.cost(mode.name), true), times: cost };
    if (mode.kind === 'instant' && corners && shop) {
      // From the shop, as Sinkin' Rich asks: the bonus's picture, what it is and its price, then Cancel or Buy.
      if (session.state.balance < session.cost(mode.name)) return shell.notice(t('insufficient'));
      const body: (Node | string)[] = [];
      if (mode.art) {
        const art = el('img', 'confirm-art');
        art.src = mode.art;
        art.alt = '';
        body.push(art);
      }
      const price = el('output', 'confirm-price', values.cost);
      price.dataset.value = values.cost;
      body.push(t('modeBuy', values), price);
      shell.panel(t('shopAsk', { label: mode.label }), body, [{ label: t('cancel') }, { label: t('shopBuy'), primary: true, run: () => (openShop(false), void session.spin(mode.name)) }]);
    } else if (mode.kind === 'instant') {
      // A round bought on the spot is always confirmed with its price.
      shell.panel(mode.label, [t('modeBuy', values)], [{ label: t('cancel') }, { label: t('confirm'), primary: true, run: () => void session.spin(mode.name) }]);
    } else if (session.state.mode === mode.name) {
      session.setMode(modes[0].name);
    } else if (corners && shop) {
      // Switched on from the shop, it asks as a purchase there does: what it is, what every spin will cost, large.
      const price = el('output', 'confirm-price', values.cost);
      price.dataset.value = values.cost;
      shell.panel(mode.label, [t('modeOn', values), price], [{ label: t('cancel') }, { label: t('confirm'), primary: true, run: () => session.setMode(mode.name) }]);
    } else {
      shell.panel(mode.label, [t('modeOn', values)], [{ label: t('cancel') }, { label: t('confirm'), primary: true, run: () => session.setMode(mode.name) }]);
    }
  }

  function pressSpin() {
    if (shell.panelOpen()) return;
    // A list open over the keys is shut by the spin, which then plays as usual.
    if (corners) closePopups();
    if (session.state.autoplay) return session.stopAutoplay();
    // While a round plays, spin does nothing (user, 2026-12-15): no skipping, no second press.
    if (session.state.phase === 'playing') return;
    void session.spin();
  }

  spin.addEventListener('click', pressSpin);
  down.addEventListener('click', () => session.stepBet(-1));
  up.addEventListener('click', () => session.stepBet(1));
  // Each press goes to the next speed, back to normal after the fastest the jurisdiction allows.
  const SPEEDS = ['speedNormal', 'speedTurbo', 'speedSuper', 'speedHacked'] as const;
  turbo.addEventListener('click', () => {
    const top = superTurbo ? session.topSpeed : Math.min(1, session.topSpeed);
    session.setSpeed(session.state.speed >= top ? 0 : session.state.speed + 1);
    shell.notice(t(SPEEDS[session.state.speed]));
  });
  const openRules = () => shell.panel(t('info'), [rulesBody(rules())], [{ label: t('close'), primary: true }], true);
  const pressAuto = () => (session.state.autoplay ? session.stopAutoplay() : idle() && allowed.autoplay && (corners ? openAutoplay() : askAutoplay()));
  mute.addEventListener('click', () => sound.setMuted(!sound.muted));
  info.addEventListener('click', openRules);
  auto.addEventListener('click', pressAuto);
  for (const mode of modes) modeButtons.get(mode.name)?.addEventListener('click', () => pressMode(mode));

  // The space bar is the bet button, wherever the focus is. It never scrolls the page.
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'Space' && event.key !== ' ') return;
    const target = event.target as HTMLElement | null;
    if (target?.matches('input, textarea, select')) return;
    event.preventDefault();
    if (event.repeat || !allowed.space) return;
    // A focused button would also "click" on space: the bar decides, not the focus.
    (document.activeElement as HTMLElement | null)?.blur?.();
    pressSpin();
  });
  window.addEventListener('keyup', (event) => {
    if (event.code === 'Space') event.preventDefault();
  });

  const showMute = (muted: boolean) => {
    if (corners) {
      // A row of the settings: its chip, its name and a switch that shows whether sound is on.
      mute.innerHTML = `<span class="chip">${icon(muted ? 'soundOff' : 'soundOn')}</span>`;
      mute.append(el('span', 'name', mute.dataset.text ?? ''), el('span', 'switch'));
      mute.classList.toggle('on', !muted);
    } else {
      mute.innerHTML = icon(muted ? 'soundOff' : 'soundOn');
      if (mute.dataset.text) mute.append(el('span', '', mute.dataset.text));
    }
    mute.setAttribute('aria-pressed', String(muted));
  };
  sound.onChange(showMute);
  showMute(sound.muted);

  /** Free spins left of the bonus being played, as the scene says them; null out of a bonus. */
  let freeSpins: number | null = null;
  const told = (state: SessionState): ControlsState => ({
    phase: state.phase,
    balance: money(state.balance),
    bet: money(session.cost(), true),
    win: money(state.win, true),
    autoplay: state.autoplay,
    freeSpins,
    turbo: state.turbo,
    muted: sound.muted,
    canRaise: session.canStep(1),
    canLower: session.canStep(-1),
  });
  if (own) sound.onChange(() => own(told(session.state)));
  const controls: Controls = {
    state: () => told(session.state),
    money,
    spin: pressSpin,
    stepBet: (by) => session.stepBet(by),
    rules: openRules,
    autoplay: pressAuto,
    setTurbo: (on) => session.setTurbo(on),
    setMuted: (muted) => sound.setMuted(muted),
    allowed: { autoplay: allowed.autoplay, turbo: allowed.turbo, superTurbo: allowed.turbo && superTurbo },
  };

  function update(state: SessionState) {
    if (own) return own(told(state));
    const free = state.phase === 'idle' && !state.autoplay;
    balance.value.textContent = balance.value.dataset.value = money(state.balance);
    win.value.textContent = win.value.dataset.value = money(state.win, true);
    win.box.classList.toggle('lit', state.win > 0);
    bet.value.textContent = bet.value.dataset.value = money(session.cost(), true);
    bet.box.classList.toggle('off', !free);
    bet.box.setAttribute('aria-disabled', String(!free));
    down.disabled = !free || !session.canStep(-1);
    up.disabled = !free || !session.canStep(1);
    turbo.setAttribute('aria-pressed', String(state.turbo));
    if (turbo.dataset.speed !== String(state.speed)) {
      turbo.dataset.speed = String(state.speed);
      // One bolt, dim while off and lit in turbo; two bolts of the same size in super turbo; an alien for hacked.
      turbo.innerHTML = icon((['turbo', 'turbo', 'turbo2', 'alien'] as const)[state.speed]);
      turbo.title = `${t('turbo')}: ${t(SPEEDS[state.speed])}`;
      turbo.setAttribute('aria-label', turbo.title);
    }
    auto.setAttribute('aria-pressed', String(state.autoplay > 0));
    auto.title = state.autoplay ? t('autoplayStop') : t('autoplay');
    auto.setAttribute('aria-label', auto.title);
    autoLeft.textContent = state.autoplay ? String(state.autoplay) : '';
    auto.disabled = state.phase === 'playing' && !state.autoplay;
    // The spins left written on the spin key in place of its arrow: a bonus's free spins while it plays, otherwise
    // those of the autoplay (pressing it stops them). Written only when they change: the key is not rebuilt on every win.
    const left = freeSpins ?? (state.autoplay || null);
    const shown = left === null ? '' : `${freeSpins === null ? 'auto' : 'free'}:${left}`;
    if (spin.dataset.left !== shown || !spin.firstChild) {
      spin.dataset.left = shown;
      spin.innerHTML = left === null ? icon('spin') : `<output class="left${freeSpins === null ? '' : ' free'}" data-value="${left}">${left}</output>`;
    }
    if (!free) (closePopups(settingsList), openShop(false));
    shop?.show(state, free);
    spin.classList.toggle('busy', state.phase === 'playing');
    spin.dataset.busy = String(state.phase === 'playing');
    spin.title = state.autoplay ? t('autoplayStop') : t('spin');
    // Shut while a round plays; during an autoplay it stays pressable, to stop it.
    spin.setAttribute('aria-disabled', String(state.phase === 'playing' && !state.autoplay));
    if (bonusKey) bonusKey.disabled = !free;
    spin.setAttribute('aria-label', spin.title);
    for (const mode of modes) {
      const press = modeButtons.get(mode.name);
      if (!press) continue;
      const on = state.mode === mode.name;
      press.disabled = !free;
      press.setAttribute('aria-pressed', String(on));
      if (corners && shop) {
        // In the shop: a buy key says Buy; a switch shows whether its mode is on.
        press.lastElementChild!.textContent = mode.kind === 'instant' ? t('shopBuy') : '';
        press.classList.toggle('on', on);
        press.setAttribute('aria-checked', String(on));
        press.closest('.shop-mode')?.classList.toggle('on', on);
      } else press.lastElementChild!.textContent = on ? `${t('modeActive', { label: mode.label, cost: money(session.cost(mode.name), true) })} · ${t('modeOff')}` : mode.label;
    }
  }
  update(session.state);
  /** The scene says how many free spins its bonus has left; null when it is over. */
  const spins = (left: number | null) => {
    const next = left === null ? null : Math.max(0, Math.floor(left));
    if (next === freeSpins) return;
    freeSpins = next;
    update(session.state);
  };
  return { update, controls, spins };
}

/** The bar of a replay: what was bet, what it really cost and what it won, with one button to watch it. No way into real play. */
export function createReplayBar(shell: Shell, t: T, sound: Sound, facts: { mode: string; bet: string; cost: string | null; times: number }) {
  const bar = shell.bar;
  bar.classList.add('replay');
  const item = (label: string, value: string) => {
    const box = el('div', 'field');
    const out = el('output', '', value);
    box.append(el('label', '', label), out);
    return { box, out };
  };
  const tag = el('strong', 'replay-tag', t('replay'));
  const mode = item(t('replayMode'), facts.times !== 1 ? `${facts.mode} ×${facts.times}` : facts.mode);
  const bet = item(t('bet'), facts.bet);
  const win = item(t('win'), '');
  const play = button('primary replay-play', t('replayPlay'), undefined, t('replayPlay'));
  play.dataset.ui = 'replay-play';
  win.out.dataset.ui = 'win';
  const mute = button('round', t('sound'), 'soundOn');
  const showMute = (muted: boolean) => (mute.innerHTML = icon(muted ? 'soundOff' : 'soundOn'));
  sound.onChange(showMute);
  showMute(sound.muted);
  mute.addEventListener('click', () => sound.setMuted(!sound.muted));
  bar.append(tag, mode.box, bet.box);
  if (facts.cost) bar.append(item(t('replayCost'), facts.cost).box);
  bar.append(win.box, mute, play);
  return {
    play,
    setWin: (text: string) => (win.out.textContent = text),
    setPlaying(playing: boolean, watched: boolean) {
      play.disabled = playing;
      play.lastElementChild!.textContent = watched ? t('replayAgain') : t('replayPlay');
    },
  };
}
