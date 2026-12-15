# Reglas para trabajar en este juego

Este proyecto sale de la plantilla de juegos para Stake Engine. El motor (`src/engine/`) ya cumple las reglas de la review; el trabajo de cada juego está en `src/game/`, `math/game.mjs` y `public/assets/`.

## Antes de dar algo por terminado

- `npm test` y `npm run review` tienen que pasar enteros. Si una comprobación falla, se arregla el juego, no la comprobación.
- Si cambian las matemáticas: `npm run math` y revisar que no hay fallos críticos. `src/game/math.json` se genera, nunca se edita a mano.
- Un Chrome de pruebas siempre va con `--mute-audio`.

## Lo que no se hace nunca

- **Nada fijo que deba venir del RGS.** Niveles de apuesta, apuesta inicial, saldo, moneda, coste de los modos y host del RGS salen de `/wallet/authenticate` y del enlace de entrada. Ni un valor de reserva en el código.
- **Nada cargado de fuera.** Ni fuentes, ni scripts, ni imágenes, ni analítica, ni CDN. Todo viaja en `dist/`.
- **Ningún texto escrito en el código de la escena.** Todo texto visible es una clave de `src/game/texts.ts` y pasa por `tools.t()`; así existe en inglés y tiene versión social.
- **Ninguna palabra restringida en modo social** (bet, buy, pay, paytable, payout, cash, credit, stake, wager, purchase, money, gamble…; lista completa en `src/engine/words.ts`). Si un texto en inglés usa una, lleva su alternativa en `social`.
- **Ningún importe formateado a mano.** Siempre `show.money()` o `money()` del motor: cada moneda tiene sus decimales y su símbolo, y XSC/XGC nunca llevan `$`.
- **Ninguna llamada al RGS desde `src/game/`.** El juego solo dibuja los eventos de la ronda que recibe; la sesión es del motor.
- **Ningún resultado decidido en el navegador.** Lo que se gana lo dice la ronda del RGS. La escena lo muestra y llama a `show.win()` con el total acumulado.
- **Ningún temporizador propio para animar.** `show.wait()` y `show.tween()` respetan el turbo y el salto; `setTimeout` no.
- **Nada con scroll ni con zoom.** La escena se recoloca en `resize(area)` con `fit()`, que deja libre el sitio de los botones.
- **No se edita `src/engine/`, `tools/` ni `vendor/` para un juego concreto.** Si el motor se queda corto, se avisa: el cambio va a la plantilla.

## Cada juego tiene que traer

- Modos en `src/game/index.ts` con el mismo nombre que en `math/game.mjs`. Tipo `toggle` para los que se dejan puestos (ante) e `instant` para los que se compran en el momento. El motor pide confirmación y enseña el coste.
- Reglas propias en `rules()`: cómo se gana, cuánto paga cada símbolo, qué hacen los símbolos especiales y cada función, cómo se ganan y se repiten las tiradas gratis. Con los números de `math.json`, no copiados. El RTP, el premio máximo, el coste de cada modo, la guía de controles y el aviso legal los añade el motor.
- Una escena que se lee en 1024×576, 800×450, 400×225 y 425×812.
- Una ronda que se entiende vista de nuevo: la repetición usa el mismo `play()` con `show.replay` a `true`.
- `show.checkpoint()` en los puntos largos (cada tirada gratis), para retomar tras una desconexión.
- Arte y sonido propios. Los revisores rechazan gráficos de muestra, y un juego sin sonido puntúa peor.

## Rendimiento

- Texturas en atlas, exportadas desde Vandal a media escala salvo que se vea mal.
- Nada se crea dentro de un bucle de animación: los objetos se hacen en `create()` y se reutilizan.
- Filtros (desenfoque, brillo) con cuentagotas y nunca sobre toda la escena en móvil.
- El motor ya limita la resolución según el dispositivo y la baja si los fotogramas van lentos; no se toca desde el juego.

## Convenciones

- Código, comentarios y commits en inglés. Textos del juego en inglés como base.
- No añadir dependencias sin avisar.

Detalle de cada regla y de lo que hay que mirar a mano: [docs/review-rules.md](docs/review-rules.md).
