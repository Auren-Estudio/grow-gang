# Plantilla de juego

Punto de partida para un juego nuevo de Stake Engine: un motor ya probado contra lo que piden sus revisores, un juego de ejemplo que se sustituye por el propio y un comprobador que repite la review antes de enviarla.

TypeScript + Vite + PixiJS 8. El resultado es una web estática con `index.html` en la raíz, que es lo que Stake Engine acepta.

## Empezar un juego

```sh
cp -R game-template mi-juego && cd mi-juego
rm -rf .git node_modules dist .review && git init -b main
npm install
npm run math      # genera las rondas (math/publish) y src/game/math.json
npm run dev       # http://localhost:5180 con un RGS de pruebas
```

Hace falta Node 22.18 o posterior y, para `npm run review`, Chrome.

## Qué se toca y qué no

| Carpeta | Qué es | ¿Se edita en cada juego? |
| --- | --- | --- |
| `src/engine/` | Arranque, RGS, dinero, textos, sonido, sesión, barra de controles, reglas, repetición | No. Si hace falta cambiarlo, se cambia en la plantilla |
| `src/game/` | El juego: modos, textos, reglas propias y lo que se dibuja | Sí, entero |
| `math/game.mjs` | Las matemáticas del juego | Sí |
| `math/build.mjs` | Simulación, ajuste del RTP y archivos de publicación | Solo los objetivos |
| `tools/` | RGS de pruebas, servidor, comprobador, copia del runtime de Vandal | No |
| `vendor/vandal/` | Copia del reproductor de animaciones de Vandal | No (`npm run sync-runtime`) |
| `public/assets/` | Arte exportado desde Vandal | Sí |

Un juego entrega al motor un objeto `Game` ([src/engine/types.ts](src/engine/types.ts)): título, modos, textos, su parte de las reglas y `create()`, que monta la escena y devuelve `resize()` y `play()`. El de ejemplo está en [src/game/](src/game/).

Un juego con controles dibujados a mano pone `ownControls: true` y los pinta él mismo con `tools.controls`, que lleva dentro las reglas de la review. Uno hecho con imágenes HTML en vez de lienzo pone `canvas: false`. Cada control lleva un `data-ui` para que `npm run review` lo encuentre ([src/engine/types.ts](src/engine/types.ts)).

## Órdenes

| Orden | Qué hace |
| --- | --- |
| `npm run dev` | Juego en desarrollo con el RGS de pruebas |
| `npm run math` | Simula, ajusta el RTP y escribe `math/publish/` y `src/game/math.json` |
| `npm test` | Tests del motor: dinero, textos, sesión, enlace de entrada |
| `npm run build` | Comprueba tipos y construye `dist/` |
| `npm run serve` | Sirve `dist/` con el RGS de pruebas en el puerto 8190 |
| `npm run review` | Construye y repite la review en un Chrome sin ventana; deja capturas en `.review/` |
| `npm run sync-runtime` | Trae el reproductor de Vandal a `vendor/vandal/` |

## Probar casos concretos

El RGS de pruebas cambia de comportamiento según palabras dentro de `sessionID`:

| En `sessionID` | Efecto |
| --- | --- |
| `win`, `lose`, `max`, `trigger` | Todas las rondas ganan, pierden, dan el premio máximo o entran en la función |
| `zero`, `low` | Sin saldo, o con saldo para una sola ronda |
| `levels` | Otros niveles de apuesta, para ver que no hay ninguno fijo en el código |
| `noturbo`, `noautoplay`, `nospace`, `nobuy` | Jurisdicción con esa función desactivada |

La moneda se elige con `currency=` (`USD`, `JPY`, `BTC`, `XSC`, `XGC`…), el modo social con `social=true` y el idioma con `lang=`.

Una repetición: `/?replay=true&game=x&version=1&mode=base&event=1&rgs_url=localhost:5180&currency=USD&amount=1000000`. `GET /mock/events?mode=base` da eventos de muestra (pérdida, premio, premio grande, máximo, función).

## Arte de Vandal

Exporta el proyecto desde Vandal a `public/assets/` y cárgalo en `create()`:

```ts
import { AnimSprite, loadAsset } from '../engine/vandal';

const diamond = await loadAsset('assets/symbols/diamond', 'diamond', 0.5);
const sprite = new AnimSprite(diamond.doc, diamond.textures);
sprite.play('idle');
```

## Antes de enviar a review

1. `npm run math`, sin fallos críticos.
2. `npm test` y `npm run review`, todo en verde.
3. Repasar a mano lo que una máquina no ve: [docs/review-rules.md](docs/review-rules.md).
4. Subir `dist/` como versión del front y `math/publish/` como versión de las matemáticas.
