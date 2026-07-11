# Orbe de maná — diseño y animación

`../../../../assets/orb/manabars-orb.svg` es la **fuente de verdad visual del orbe** del panel (ticket
#12). Es un orbe líquido: una esfera que se **vacía** a medida que consumís maná
(nivel = quota de sesión restante), con color por severidad. Este documento
explica su estructura y cómo animarlo, para reproducirlo fielmente en cualquier
plataforma (en GNOME se redibuja con Cairo en un `St.DrawingArea`; ver
`src/ext/orb.js`).

> El SVG usa `viewBox="0 0 200 200"`, centro `(100,100)`, radio `r = 80`.

## Parámetros de entrada (CSS custom properties)

El look completo se controla con variables — no hay assets discretos que
intercambiar:

| Variable       | Rol                                             |
| -------------- | ----------------------------------------------- |
| `--mana-fill`  | Nivel del líquido, **0..1** (fracción restante) |
| `--mana-top`   | Cresta de la ola / banda de brillo superior     |
| `--mana-mid`   | Cuerpo del líquido (ola frontal)                |
| `--mana-bot`   | Fondo del líquido (ola trasera) y anillo         |
| `--mana-glow`  | Color del halo exterior                          |
| `--orb-bg`     | Fondo de la parte vacía del orbe                 |

### Presets por severidad

| Severidad   | `--mana-top` | `--mana-mid` | `--mana-bot` | `--mana-glow`         | `--orb-bg` |
| ----------- | ------------ | ------------ | ------------ | --------------------- | ---------- |
| verde (ok)  | `#8bf0b8`    | `#2fbf6b`    | `#0f7a41`    | `rgba(52,209,125,.7)` | `#0d2016`  |
| ámbar (warn)| `#ffd27a`    | `#ff9f0a`    | `#a85f00`    | `rgba(255,176,32,.6)` | `#241706`  |
| rojo (exh.) | `#ff8a95`    | `#ff3b4e`    | `#a0121f`    | `rgba(255,90,106,.6)` | `#240a0d`  |
| azul (neutro)| `#7db1ff`   | `#2f6bff`    | `#173fb0`    | `rgba(74,138,255,.75)`| `#0f1836`  |

El azul es el acento neutro/marca; la severidad (verde/ámbar/rojo) es lo que usa
el widget (mapea `Status` ok/warn/exhausted).

## Capas (de atrás hacia adelante)

1. **Halo** (`.mb-glow`): círculo `r=86` con blur (`feGaussianBlur stdDeviation=7`),
   color `--mana-glow`.
2. **Vacío**: círculo `r=80` con `--orb-bg`.
3. **Líquido** (clip a `circle r=80`): un grupo `.mb-liquid` desplazado
   verticalmente según el nivel, con tres olas y burbujas:
   - `translateY(calc(80px - var(--mana-fill) * 160px))` — con `--mana-fill=1`
     el líquido llega arriba; con `0`, al fondo. La superficie de las olas está
     en `y=100` dentro del grupo, así que en espacio del orbe queda en
     `y = 180 − fill·160`.
   - **ola trasera** (`--mana-bot`, opacity .55), **ola frontal** (`--mana-mid`),
     **banda superior** (`--mana-top`, opacity .45), todas paths senoidales.
   - **5 burbujas** blancas que suben.
4. **Anillos**: `stroke rgba(255,255,255,.35)` (1.5px) + `stroke --mana-bot`
   (1px, opacity .4).
5. **Brillos**: elipse superior-izquierda `rgba(255,255,255,.55)` rotada −25°, y
   un reflejo inferior tenue `rgba(255,255,255,.16)`.

## Animación

Cuatro movimientos, todos suspendidos con `@media (prefers-reduced-motion:reduce)`:

| Clase                              | Keyframe    | Efecto                                         | Periodo |
| ---------------------------------- | ----------- | ---------------------------------------------- | ------- |
| `.mb-glow`                         | `mb-pulse`  | opacity .45↔.8, scale 1↔1.07 (el halo respira) | 3.6s    |
| `.mb-wave-back`                    | `mb-surf`   | `translateY 0↔3.5px`                            | 5s      |
| `.mb-wave-front`, `.mb-wave-top`   | `mb-surf2`  | `translateY 1.5px↔-2.5px`                       | 3.8s    |
| `.mb-b1..b5`                       | `mb-bubble` | suben `translateY 0→-92px`, scale .6→1, fade    | 3.6–5.2s (con delays 0/.7/1.5/2.2/3s) |

`mb-bubble`: `0%` `translateY(0) scale(.6) opacity 0` → `15%` opacity .85 →
`80%` opacity .55 → `100%` `translateY(-92px) scale(1) opacity 0`.

### Cómo se reproduce en GNOME (Cairo + Clutter)

`src/ext/orb.js` no incrusta el SVG (librsvg no anima ni resuelve las CSS vars):
lo **redibuja** en un `St.DrawingArea` escalando el espacio 200×200 y anima con
un `Clutter.Timeline` (`repeat_count = -1`) que en cada `new-frame` avanza una
fase temporal y llama a `queue_repaint()`:

- El **nivel** se calcula igual que el SVG: superficie en `y = 180 − fill·160`.
- Las **olas** se dibujan como senoides rellenas (trasera con `--mana-bot`,
  frontal con `--mana-mid`, banda con `--mana-top`) con un bob vertical y un
  desfase horizontal que viaja con la fase.
- Las **burbujas** interpolan su `progress` desde la fase + su delay.
- El **halo** modula opacidad/escala; el **brillo** y los **anillos** son fijos.
- La timeline solo corre mientras el actor está `mapped`, y se desactiva cuando
  `St.Settings.get().enable_animations` es `false` (equivalente a
  `prefers-reduced-motion`), dejando un frame estático. Así el footprint en
  reposo es cero (spec #8, story 29).
