# Reglas de la review de Stake Engine

Qué pide Stake Engine para aprobar un juego, cómo lo cubre la plantilla y qué queda por mirar a mano.

Fuentes: <https://stake-engine.com/docs/approval-guidelines> y el guion de autorevisión de Engine, <https://stake-engine.com/docs-content/prompt.md>. Las páginas son una aplicación JavaScript: hay que abrirlas en un navegador. Parte de la lista de envío solo se ve con sesión iniciada en Studio. Si Engine cambia una regla, se actualiza aquí y en `tools/review-check.mjs`.

Tres revisores puntúan el juego sobre 9; hacen falta 6 puntos. Un envío que falla lo básico pierde turno en una cola compartida, así que conviene llegar con todo esto ya pasado.

## Lo que comprueba `npm run review`

| Regla | Cómo lo resuelve la plantilla |
| --- | --- |
| `index.html` en la raíz y rutas relativas | `base: './'` en `vite.config.ts` |
| Nada cargado desde otro sitio, ninguna fuente externa | El motor usa la fuente del sistema; el comprobador busca direcciones externas en `dist/` y en las peticiones reales |
| Sin scroll, sin zoom con doble toque | `viewport` con `maximum-scale=1, user-scalable=no` y `touch-action` en la hoja de estilos |
| Se ve bien en 1024×576, 800×450, 400×225 y 425×812 | La barra se escala con una sola unidad (`--u`) y cambia de forma en vertical; se comprueba que ningún control se sale, se pisa o queda demasiado pequeño |
| Las reglas se abren, se leen enteras y se cierran en todos los tamaños | Ventana con scroll interno |
| Una sola autenticación al empezar | `Session.open()` |
| Apuesta inicial y niveles del RGS, de mínimo a máximo | Salen de `/wallet/authenticate`; nada fijo en el código |
| La barra espaciadora apuesta | `hud.ts`; se desactiva si la jurisdicción lo pide |
| No se apuesta dos veces en la misma ronda | La sesión ignora el botón mientras hay ronda |
| `/wallet/end-round` solo si hay premio | `Session.settle()` |
| El premio mostrado coincide con lo que sube el saldo | El saldo siempre es el que devuelve el RGS |
| Sin saldo no sale ninguna petición y se avisa al jugador | `Session.spin()` compara apuesta × coste con el saldo |
| Una ronda sin terminar se recupera con su apuesta | `Session.resume()` |
| El autoplay pide confirmación y se puede parar | Ventana de confirmación; el botón de girar lo detiene |
| Cada modo de más de 1× pide confirmación con su coste | `pressMode()` en `hud.ts` |
| Las reglas dan el RTP y el premio máximo de cada modo, el coste de cada modo, los controles y el aviso legal | `rules.ts` los añade desde `math.json` |
| El sonido se puede apagar entero (regla 107) | Barra: un único botón de sonido. Esquinas: el chip de música y el de efectos; los dos apagados es todo apagado. Todo sonido pasa por un canal de `Sound` |
| Cada moneda con su formato (JPY sin decimales, BTC con código, XSC/XGC sin `$`) | `money.ts` |
| Un idioma desconocido cae en inglés | `words.ts` |
| Modo social sin palabras restringidas, en barra, reglas y confirmaciones | Textos `social` y `restricted()` |
| La repetición carga de `/bet/replay`, sin sesión ni llamadas de cartera, se ve entera y se puede repetir | Flujo aparte en `engine/index.ts` |
| Una repetición que no existe muestra un mensaje | Pantalla de error |

`npm test` cubre además los errores del RGS (saldo insuficiente, límite, pausa, sesión caducada) y las jurisdicciones que desactivan turbo, autoplay o la compra de funciones.

## Lo que comprueba `npm run math`

Al terminar comprueba lo que Studio comprueba al publicar, y falla si algo no se cumple:

- RTP de cada modo entre 96,0 % y 96,7 %.
- El modo más barato cuesta 1×.
- Desviación típica del modo base de 0,6 o más.
- Como mucho 20 modos, con nombres de letras, cifras, `-` y `_`.
- Premio máximo de hasta 1.000.000× y coste de modo de hasta 50.000×.
- El premio máximo sale al menos 1 vez de cada 10.000.000.

Escribe el formato de publicación: `index.json`, `lookUpTable_<modo>_0.csv` (id, peso, pago × 100) y `books_<modo>.jsonl.zst`. El premio máximo que enseñan las reglas es el que de verdad hay en las tablas de cada modo.

No lo comprueba y hay que vigilarlo: los límites de tamaño de Engine (10.000.000 de eventos por modo y 4,2 GB por archivo) y la volatilidad de los modos de compra, que Engine mira aunque no bloquee.

## Lo que hay que mirar a mano

- [ ] **Arte propio.** Ningún gráfico de muestra ni de la plantilla. El tablero de ejemplo son rectángulos de colores a propósito.
- [ ] **Sonido.** Música y efectos propios, y que el botón de sonido los calle todos, también en la repetición.
- [ ] **Las reglas describen lo que pasa de verdad.** Cada símbolo, cada función y cada multiplicador, con las cifras del juego.
- [ ] **Los premios se entienden.** Se ve qué ha ganado y por qué; el total sube premio a premio hasta el pago final.
- [ ] **Turbo.** Más rápido, pero los premios se siguen viendo.
- [ ] **Móvil real.** iPhone y Android, en vertical y en horizontal, girando el teléfono en mitad de una ronda.
- [ ] **Desconexión.** Recargar en mitad de una ronda con premio y en mitad de unas tiradas gratis: se retoma y se cobra una sola vez.
- [ ] **Rendimiento.** Fluido en un móvil de gama media y sin que la memoria crezca tras cien rondas.
- [ ] **Tamaño.** Carga rápida con datos móviles; imágenes en WebP cuando compense.
- [ ] **Título y nombre.** Sin marcas ajenas, y el mismo título en el juego, en las reglas y en Studio.
- [ ] **Carátula 3:4 y portada 16:9** hechas en el editor de Studio (se exportan a 408×546 y 640×360). Logo del estudio en blanco y sin fondo.
- [ ] **En Studio:** versión del front y de las matemáticas publicadas, plantilla de niveles de apuesta elegida, y confirmados el aviso legal y el modo social.
- [ ] **Lista de envío de Studio**, la parte que solo se ve con sesión iniciada.
