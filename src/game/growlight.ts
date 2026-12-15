/**
 * The grow light (user, 2026-12-15): a physical LED bar hanging over the tray from two cables, low-poly and flat-shaded
 * like the symbols, its row of violet diodes facing down. Its light on the tray's floor is drawn in board.ts, under the
 * symbols (user, 2026-12-15: lighting them made them look odd); here only the bar and its bloom on the rim. Placed
 * with the tray's place from board.ts (--tray-*, --cells-* on #game); the look is in growlight.css.
 */
import './growlight.css';

const DIODES = 46;

/** The bar, 1000 × 56: top face lit from the top left, a front split in two facets, a bevel, the diode panel, end caps. */
function fixture() {
  const diodes = Array.from({ length: DIODES }, (_, i) => `<circle cx="${(52 + (i * 896) / (DIODES - 1)).toFixed(1)}" cy="48" r="2.6"/>`).join('');
  return `<svg class="growlight-bar" viewBox="0 0 1000 56" preserveAspectRatio="none">
    <polygon points="30,0 970,0 990,11 10,11" fill="#6b5a82"/>
    <polygon points="30,0 420,0 400,11 10,11" fill="#7a6892"/>
    <polygon points="10,11 520,11 500,37 10,37" fill="#463a58"/>
    <polygon points="520,11 990,11 990,37 500,37" fill="#3d3250"/>
    <polygon points="10,37 990,37 972,44 28,44" fill="#2b2339"/>
    <polygon points="28,44 972,44 960,53 40,53" fill="#7d3fc0"/>
    <g fill="#2f2640"><rect x="120" y="19" width="70" height="5" rx="2"/><rect x="215" y="19" width="70" height="5" rx="2"/><rect x="715" y="19" width="70" height="5" rx="2"/><rect x="810" y="19" width="70" height="5" rx="2"/></g>
    <polygon points="0,6 30,0 30,0 10,11 10,44 0,38" fill="#2a2236"/>
    <polygon points="1000,6 970,0 990,11 990,44 1000,38" fill="#241d2f"/>
    <g class="growlight-diodes" fill="#f6e2ff">${diodes}</g>
  </svg>`;
}

export function addGrowLight(game: HTMLElement | null) {
  if (!game || game.querySelector('.growlight')) return;
  const light = document.createElement('div');
  light.className = 'growlight';
  light.setAttribute('aria-hidden', 'true');
  light.innerHTML = `<i class="growlight-glow"></i><div class="growlight-fixture"><i class="growlight-cable"></i><i class="growlight-cable"></i>${fixture()}</div>`;
  game.append(light);
}
