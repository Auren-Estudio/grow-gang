/**
 * Dresses the engine's keys in the game's drawn pieces (keys.css). Most of it is CSS; the bonus key needs more layers
 * than a button's two pseudo-elements, so they are added here once the bar exists. The engine builds the bar after
 * the board, so this waits for it. The key keeps its own label for screen readers.
 */
import './keys.css';

/** Every picture of the keys, fetched at once: the bonus key's layers are added late, and would pop in otherwise. */
const PIECES = ['girar-marco', 'girar-cara', 'girar-flecha', 'tecla-marco', 'tecla-tapa', 'flecha', 'bonus-marco', 'bonus-saco', 'bonus-cogollos', 'bonus-rotulo', 'destello', 'placa', 'placa-luz'];
const preload = () => PIECES.forEach((name) => (new Image().src = `/ui/${name}.webp`));

function dressBonus(key: HTMLElement) {
  if (key.querySelector('.art')) return;
  const layer = (name: string) => Object.assign(document.createElement('i'), { className: `art ${name}` });
  // The frame is the key's own background (keys.css); everything on it rises together when hovered.
  const lift = Object.assign(document.createElement('span'), { className: 'lift' });
  lift.append(layer('sack'), layer('buds'), layer('ribbon'), layer('glint'));
  key.append(lift);
}

export function dressKeys(root: ParentNode = document) {
  preload();
  const find = () => root.querySelector<HTMLElement>('.bar .key.bonus');
  const found = find();
  if (found) return dressBonus(found);
  const watch = new MutationObserver(() => {
    const key = find();
    if (!key) return;
    watch.disconnect();
    dressBonus(key);
  });
  watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
}
