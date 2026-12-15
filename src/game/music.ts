/**
 * The game's music (made with ElevenLabs Music, 2026-12-15; prompts in
 * auren-animator/prompts/slot-cogollos/musica-elevenlabs.md): a G-funk loop for the base game, one for each bonus,
 * and two short stingers (a big win, the end of a bonus).
 *
 * The tracks were not made as loops, so each file holds a stretch of whole bars that repeats: the file plays once
 * from its start, then from `loop` for `length` seconds again and again. The seam is a short crossfade between two
 * copies of the buffer, scheduled on the audio clock; that also hides the silence some decoders add round an MP3,
 * because both copies carry the same offset. Changing track fades one out while the next fades in.
 *
 * Everything, stingers included, goes through the engine's music channel (`sound.graph('music')`): the settings'
 * music volume sets it and the sound switch silences it; switched back on, the track that should be playing starts again.
 */
import { Ticker } from 'pixi.js';
import type { Sound } from '../engine/audio';

type Track = { url: string; loop: number; length: number; volume: number };

/**
 * The mix (2026-12-15), with both settings sliders at 100 %: the loops sit as a bed at -23 LUFS, the stingers
 * peak at -15 LUFS (momentary) over the bed ducked 12 dB, and the effects come through 8 to 12 dB over the bed
 * (board.ts, FX). Volumes are worked out from each file's measured loudness (ffmpeg ebur128), so a new take only
 * needs its own figure: volume = 10 ^ ((target − measured) / 20).
 */
const BED = -23;
const toBed = (measured: number) => 10 ** ((BED - measured) / 20);

/** Loop points found by matching the audio a whole number of bars apart (16 bars each); loudness as measured. */
const TRACKS = {
  base: { url: 'music/base.mp3', loop: 3.92, length: 41.73883, volume: toBed(-13.0) },
  grow_room: { url: 'music/grow_room.mp3', loop: 4.48, length: 40.001, volume: toBed(-12.7) },
  hotbox: { url: 'music/hotbox.mp3', loop: 0.02, length: 40.00267, volume: toBed(-13.0) },
} satisfies Record<string, Track>;
export type TrackName = keyof typeof TRACKS;

const STINGERS = {
  // Measured momentary peaks: -11.7 and -9.5 LUFS, brought to -15.
  big_win: { url: 'music/big_win.mp3', seconds: 3.3, volume: 10 ** ((-15 + 11.7) / 20) },
  bonus_end: { url: 'music/bonus_end.mp3', seconds: 4.6, volume: 10 ** ((-15 + 9.5) / 20) },
};
export type StingerName = keyof typeof STINGERS;

/** The seam between two copies of a loop, and the fade between two tracks, in seconds. */
const SEAM = 0.3;
const SWITCH = 1.2;
/** How far ahead the next copy is scheduled. */
const AHEAD = 2;
/** How low the music goes under a stinger. */
const DUCK = 0.25;

type Playing = { name: TrackName; bus: GainNode; voices: { source: AudioBufferSourceNode; gain: GainNode }[]; next: number };

export class Music {
  private readonly buffers = new Map<string, Promise<AudioBuffer | null>>();
  private wanted: TrackName | null = null;
  private playing: Playing | null = null;
  /** Whether a track has played yet: the first one comes in at once, later ones fade in. */
  private started = false;

  constructor(private readonly sound: Sound) {
    sound.onChange((muted) => {
      if (muted) return;
      // Switched back on: whatever was left playing in silence goes, and the wanted track starts afresh.
      const wanted = this.wanted;
      this.stop(0);
      this.wanted = null;
      if (wanted) this.play(wanted);
    });
    Ticker.shared.add(() => this.schedule());
  }

  /** Plays a track, fading from the one playing; the same track again changes nothing. */
  play(name: TrackName) {
    if (this.wanted === name) return;
    this.wanted = name;
    const graph = this.sound.graph('music');
    if (!graph) return;
    // The stingers are fetched with the first track, so they hit on time.
    for (const stinger of Object.values(STINGERS)) void this.load(graph.context, stinger.url);
    void this.load(graph.context, TRACKS[name].url).then((buffer) => {
      if (!buffer || this.wanted !== name || this.playing?.name === name) return;
      const now = graph.context.currentTime;
      this.stop(this.playing ? SWITCH : 0);
      const track = TRACKS[name];
      const bus = graph.context.createGain();
      bus.connect(graph.out);
      // The first track of the session comes in at once; a change of track fades in under the one going.
      bus.gain.setValueAtTime(0, now);
      bus.gain.linearRampToValueAtTime(track.volume, now + (this.started ? SWITCH : 0.05));
      this.started = true;
      const playing: Playing = { name, bus, voices: [], next: 0 };
      this.voice(playing, buffer, now, 0, false);
      playing.next = now + track.loop + track.length;
      this.playing = playing;
    });
  }

  /** A short stinger over the music, which dips under it. */
  sting(name: StingerName) {
    const stinger = STINGERS[name];
    const graph = this.sound.graph('music');
    if (!graph) return;
    void this.load(graph.context, stinger.url).then((buffer) => {
      if (!buffer) return;
      const source = graph.context.createBufferSource();
      const gain = graph.context.createGain();
      source.buffer = buffer;
      gain.gain.value = stinger.volume;
      source.connect(gain).connect(graph.out);
      source.start();
    });
    if (!this.playing) return;
    const { bus } = this.playing;
    const volume = TRACKS[this.playing.name].volume;
    const now = graph.context.currentTime;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setValueAtTime(bus.gain.value, now);
    bus.gain.linearRampToValueAtTime(volume * DUCK, now + 0.15);
    bus.gain.setValueAtTime(volume * DUCK, now + stinger.seconds - 0.6);
    bus.gain.linearRampToValueAtTime(volume, now + stinger.seconds + 0.8);
  }

  private load(context: AudioContext, url: string) {
    if (!this.buffers.has(url)) {
      this.buffers.set(
        url,
        fetch(url)
          .then((response) => response.arrayBuffer())
          .then((data) => context.decodeAudioData(data))
          .catch(() => null),
      );
    }
    return this.buffers.get(url)!;
  }

  /** One copy of the buffer, from `offset`, starting at `when`; `fade` brings it in over the seam. */
  private voice(playing: Playing, buffer: AudioBuffer, when: number, offset: number, fade: boolean) {
    const context = playing.bus.context;
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    gain.gain.setValueAtTime(fade ? 0 : 1, when);
    if (fade) gain.gain.linearRampToValueAtTime(1, when + SEAM);
    source.connect(gain).connect(playing.bus);
    source.start(when, offset);
    playing.voices.push({ source, gain });
  }

  /** Every frame: once the next seam is near, the next copy is scheduled and the current one told to fade out. */
  private schedule() {
    const playing = this.playing;
    if (!playing) return;
    const context = playing.bus.context;
    if (context.currentTime < playing.next - AHEAD) return;
    const buffer = this.buffers.get(TRACKS[playing.name].url);
    if (!buffer) return;
    const at = playing.next;
    playing.next += TRACKS[playing.name].length;
    void buffer.then((ready) => {
      if (!ready || this.playing !== playing) return;
      const last = playing.voices[playing.voices.length - 1];
      last.gain.gain.setValueAtTime(1, at);
      last.gain.gain.linearRampToValueAtTime(0, at + SEAM);
      last.source.stop(at + SEAM + 0.05);
      // Copies already finished are let go.
      playing.voices = playing.voices.slice(-1);
      this.voice(playing, ready, at, TRACKS[playing.name].loop, true);
    });
  }

  /** Fades out what is playing over `seconds` (0: at once). */
  private stop(seconds: number) {
    const playing = this.playing;
    if (!playing) return;
    this.playing = null;
    const now = playing.bus.context.currentTime;
    playing.bus.gain.cancelScheduledValues(now);
    playing.bus.gain.setValueAtTime(playing.bus.gain.value, now);
    playing.bus.gain.linearRampToValueAtTime(0, now + Math.max(seconds, 0.03));
    for (const { source } of playing.voices) {
      try {
        source.stop(now + Math.max(seconds, 0.03) + 0.05);
      } catch {
        // already stopped
      }
    }
    const last = playing.voices[playing.voices.length - 1];
    if (last) last.source.onended = () => playing.bus.disconnect();
  }
}
