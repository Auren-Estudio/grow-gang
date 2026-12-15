/**
 * The room's sound, very faint (user, 2026-12-15: "super sutil"): the neon signs' hum, looping under everything, and a
 * small electric crackle when a light flickers. Both on the effects channel, so the settings' effects volume and the
 * sound switch rule them. Made with ElevenLabs Sound Effects (auren-animator/prompts/slot-cogollos/efectos-elevenlabs.md).
 *
 * The flickers are CSS animations (neons.css, lamp.css); the crackle follows them by listening for each cycle's start
 * and waiting the time into the cycle where the light dips. Where motion is reduced the animations do not run, and
 * neither does the crackle.
 */
import type { Sound } from '../engine/audio';

/** The hum at about -48 LUFS (the file measures -21.1), some 25 dB under the music's bed. */
const HUM = { url: 'sfx/sfx_neon_hum.mp3', volume: 10 ** ((-48 + 21.1) / 20) };
/** The crackle's peaks (file: -0.5 dBFS): the lamp's at -26 dBFS, the signs' fainter still. */
const FLICKER = { url: 'sfx/sfx_neon_flicker.mp3', peak: -0.5 };
const at = (dbfs: number) => 10 ** ((dbfs - FLICKER.peak) / 20);

/**
 * Where each light dips, as the keyframes say: the element, its animation, the cycle's length and the moments (ms into
 * it) a dip starts, how loud, and how often a cycle gets the crackle (the signs dip every 10 s; a crackle every time
 * would be too much).
 */
const DIPS = [
  { selector: '.lamp-glow', animation: 'lamp-flicker', at: [3000, 21900], peak: -26, chance: 1 },
  { selector: '.neon.leaf', animation: 'neon-buzz-leaf', at: [0], peak: -30, chance: 1 / 3 },
  { selector: '.neon.formula', animation: 'neon-buzz-formula', at: [5000], peak: -30, chance: 1 / 3 },
];

export function addAmbience(sound: Sound, host: HTMLElement | null) {
  const game = host?.parentElement;
  if (!game) return;
  sound.add('neon_flicker', FLICKER.url);
  startHum(sound);

  for (const dip of DIPS) {
    const el = game.querySelector<HTMLElement>(dip.selector);
    if (!el) continue;
    const cycle = (event: AnimationEvent) => {
      if (event.target !== el || event.animationName !== dip.animation || Math.random() >= dip.chance) return;
      for (const ms of dip.at) {
        setTimeout(() => document.hidden || sound.play('neon_flicker', { volume: at(dip.peak), rate: 0.9 + Math.random() * 0.2 }), ms);
      }
    };
    el.addEventListener('animationstart', cycle);
    el.addEventListener('animationiteration', cycle);
  }
}

/** The hum loops from the first moment sound is on; switched off it goes silent with everything else. */
function startHum(sound: Sound) {
  let started = false;
  const start = () => {
    const graph = sound.graph('effects');
    if (started || !graph) return;
    started = true;
    void fetch(HUM.url)
      .then((response) => response.arrayBuffer())
      .then((data) => graph.context.decodeAudioData(data))
      .then((buffer) => {
        const source = graph.context.createBufferSource();
        const gain = graph.context.createGain();
        source.buffer = buffer;
        source.loop = true;
        // A few ms off each end: the silence an MP3 encoder may leave there would tick at every turn of the loop.
        source.loopStart = 0.03;
        source.loopEnd = buffer.duration - 0.03;
        gain.gain.setValueAtTime(0, graph.context.currentTime);
        gain.gain.linearRampToValueAtTime(HUM.volume, graph.context.currentTime + 2);
        source.connect(gain).connect(graph.out);
        source.start(0, 0.03);
      })
      .catch(() => (started = false));
  };
  start();
  sound.onChange((muted) => muted || start());
}
