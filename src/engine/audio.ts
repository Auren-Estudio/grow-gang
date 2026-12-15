/**
 * All the sound of the game, behind one switch. Every sound and the music end
 * in the same output, and muting closes that output: nothing can play around
 * it, in the base game, a bonus or a big win. The choice is remembered.
 *
 * Sounds are loaded on first use and the audio starts with the player's first
 * touch, as browsers demand. It goes quiet while the page is hidden.
 */
const KEY = 'game-sound-off';
const LEVELS = 'game-sound-levels';
export type Channel = 'music' | 'effects';

function rememberedLevels(): Record<Channel, number> {
  try {
    const saved = JSON.parse(localStorage.getItem(LEVELS) ?? '{}') as Partial<Record<Channel, number>>;
    const level = (value: unknown) => (typeof value === 'number' && value >= 0 && value <= 1 ? value : 1);
    return { music: level(saved.music), effects: level(saved.effects) };
  } catch {
    return { music: 1, effects: 1 };
  }
}

function remembered(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false; // storage can be blocked inside a casino's frame
  }
}

export class Sound {
  private context: AudioContext | null = null;
  private out: GainNode | null = null;
  /** Music and effects each have a volume of their own (the settings' sliders), both under the one switch. */
  private readonly buses: Partial<Record<Channel, GainNode>> = {};
  private readonly levels = rememberedLevels();
  private readonly levelListeners = new Set<() => void>();
  private readonly urls = new Map<string, string>();
  private readonly buffers = new Map<string, Promise<AudioBuffer | null>>();
  private music: { name: string; source: AudioBufferSourceNode | null } | null = null;
  private off = remembered();
  private readonly listeners = new Set<(muted: boolean) => void>();

  constructor() {
    const wake = () => void this.ready()?.resume();
    for (const type of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(type, wake, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!this.context) return;
      if (document.hidden) void this.context.suspend();
      else if (!this.off) void this.context.resume();
    });
  }

  get muted() {
    return this.off;
  }

  onChange(listener: (muted: boolean) => void) {
    this.listeners.add(listener);
  }

  setMuted(muted: boolean) {
    this.off = muted;
    try {
      localStorage.setItem(KEY, muted ? '1' : '0');
    } catch {
      // not remembered, that is all
    }
    if (this.out && this.context) this.out.gain.setValueAtTime(muted ? 0 : 1, this.context.currentTime);
    for (const listener of this.listeners) listener(muted);
  }

  /** How loud music or effects are, 0 to 1. */
  level(channel: Channel) {
    return this.levels[channel];
  }

  onLevel(listener: () => void) {
    this.levelListeners.add(listener);
  }

  setLevel(channel: Channel, level: number) {
    this.levels[channel] = Math.min(1, Math.max(0, level));
    try {
      localStorage.setItem(LEVELS, JSON.stringify(this.levels));
    } catch {
      // not remembered, that is all
    }
    const bus = this.buses[channel];
    if (bus && this.context) bus.gain.setValueAtTime(this.levels[channel], this.context.currentTime);
    for (const listener of this.levelListeners) listener();
  }

  /** Names a sound file of the game: `sound.add('win', new URL('./win.mp3', import.meta.url).href)`. */
  add(name: string, url: string) {
    this.urls.set(name, url);
  }

  private ready(): AudioContext | null {
    if (!this.context) {
      const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Context) return null;
      this.context = new Context();
      this.out = this.context.createGain();
      this.out.gain.value = this.off ? 0 : 1;
      this.out.connect(this.context.destination);
      for (const channel of ['music', 'effects'] as Channel[]) {
        const bus = this.context.createGain();
        bus.gain.value = this.levels[channel];
        bus.connect(this.out);
        this.buses[channel] = bus;
      }
    }
    return this.context;
  }

  private load(name: string) {
    if (!this.buffers.has(name)) {
      const url = this.urls.get(name);
      const context = this.ready();
      this.buffers.set(
        name,
        !url || !context
          ? Promise.resolve(null)
          : fetch(url)
              .then((response) => response.arrayBuffer())
              .then((data) => context.decodeAudioData(data))
              .catch(() => null),
      );
    }
    return this.buffers.get(name)!;
  }

  private start(buffer: AudioBuffer, volume: number, rate: number, loop: boolean, channel: Channel = 'effects') {
    const context = this.context!;
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    source.loop = loop;
    source.playbackRate.value = rate;
    gain.gain.value = volume;
    source.connect(gain).connect(this.buses[channel] ?? this.out!);
    source.start();
    return source;
  }

  play(name: string, { volume = 1, rate = 1 } = {}) {
    if (this.off || !this.ready()) return;
    void this.load(name).then((buffer) => buffer && !this.off && this.start(buffer, volume, rate, false));
  }

  /** Loops a track, replacing the one that was playing; null stops the music. */
  setMusic(name: string | null, volume = 0.5) {
    if (this.music?.name === name) return;
    this.music?.source?.stop();
    this.music = name ? { name, source: null } : null;
    if (!name || !this.ready()) return;
    void this.load(name).then((buffer) => {
      if (buffer && this.music?.name === name && !this.music.source) this.music.source = this.start(buffer, volume, 1, true, 'music');
    });
  }

  /**
   * For a game that makes its own sounds with Web Audio: the context and the node to connect them to. Everything
   * connected there obeys the sound switch and the volume of its channel (effects unless the game asks for music).
   * null while muted or where there is no audio.
   */
  graph(channel: Channel = 'effects'): { context: AudioContext; out: GainNode } | null {
    const context = this.ready();
    const out = this.buses[channel] ?? this.out;
    return this.off || !context || !out ? null : { context, out };
  }

  /** A short synthesised note, for a game that has no sound files yet. It goes through the same switch. */
  tone(frequency: number, seconds = 0.12, volume = 0.15, type: OscillatorType = 'sine') {
    const context = this.ready();
    if (this.off || !context || !this.out) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + seconds);
    oscillator.connect(gain).connect(this.buses.effects ?? this.out);
    oscillator.start();
    oscillator.stop(context.currentTime + seconds);
  }
}
