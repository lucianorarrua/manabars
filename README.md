# ManaBars

Widget personal para monitorear el **uso de tus planes de IA** (Claude y Codex) directamente
desde el escritorio, en tiempo real. Cada proveedor es una **barra de maná**: la ves vaciarse
a medida que consumís tu cupo. Inspirado en
[wilfison/ai-usagebar](https://github.com/wilfison/ai-usagebar), pero rediseñado con un
**core multiplataforma** reutilizable y una **UI independiente por sistema operativo / escritorio**.

> Estado: 🚧 MVP en desarrollo. Primera plataforma objetivo: **GNOME 50 (Linux)**.

---

## Idea

Quiero ver, sin abrir el navegador, cuánto llevo consumido de mis suscripciones de IA
(límites de plan, ventana de reset, etc.). El proyecto de referencia resuelve esto como una
extensión de GNOME Shell, pero mezcla lógica de negocio con la UI de GNOME.

Aquí la meta es separar responsabilidades para poder empaquetar el mismo widget en varios
entornos sin reescribir la lógica:

- **Core** (agnóstico de plataforma): autenticación, refresh de tokens, llamadas a las APIs
  de uso, parseo y normalización de datos. **No conoce nada de UI ni de GNOME/Windows/Mac.**
- **Adaptadores de plataforma**: cada SO/escritorio consume el core y renderiza su propia UI
  (ya diseñadas por separado para cada plataforma).

```
┌─────────────────────────────────────────────────────────┐
│                        UI por plataforma                 │
│   GNOME 50   │   Windows 11   │   macOS   │   (futuras)   │
└───────┬──────────────┬─────────────┬────────────┬────────┘
        │              │             │            │
        └──────────────┴──────┬──────┴────────────┘
                              ▼
                ┌───────────────────────────┐
                │           CORE            │
                │  oauth · vendors · parser │
                │   (sin dependencias de UI)│
                └───────────────────────────┘
                              ▼
              APIs de uso de cada proveedor (HTTPS)
```

## Alcance del MVP

- **Proveedores:** Claude (Anthropic) y Codex (OpenAI), usando los **mismos mecanismos de auth**
  que `ai-usagebar` (leer credenciales OAuth locales ya generadas por los CLIs oficiales).
- **Plataforma:** GNOME 50 primero. Luego Windows 11 y, más adelante, macOS — todas
  consumiendo el **mismo core**.

## Autenticación

El core **no** implementa login propio: reutiliza las credenciales que dejan en disco los
clientes oficiales, y las refresca cuando expiran.

| Proveedor | Fuente de credenciales | Notas |
|-----------|------------------------|-------|
| **Claude (Anthropic)** | `~/.claude/.credentials.json` | Credenciales OAuth. El core refresca el access token expirado y reescribe el archivo. Ruta configurable. |
| **Codex (OpenAI)** | `~/.codex/auth.json` | Credenciales OAuth (mismo token que usa el CLI de Codex contra el backend de ChatGPT). Ruta configurable. |

> Las credenciales **nunca** se copian, loguean ni envían a ningún lado salvo al endpoint de
> uso del propio proveedor. Sin telemetría.

## Estructura del repo

```
manabars/
├── packages/
│   ├── core/               # Lógica reutilizable, sin UI
│   │   └── src/
│   │       ├── oauth/      # lectura + refresh de tokens (anthropic, openai, jwt)
│   │       └── vendors/    # adapter · fetch · parser por proveedor
│   └── platforms/
│       ├── gnome/          # Extensión GNOME Shell 50 (GJS) — MVP
│       │   └── design/     # mockup.html — diseño de referencia a respetar
│       ├── windows/        # App/widget Windows 11
│       │   └── design/     # mockup.html
│       └── macos/          # App/widget macOS
│           └── design/     # mockup.html
└── docs/
```

> Los `design/mockup.html` de cada plataforma son la **fuente de verdad visual**: la
> implementación de cada UI debe respetarlos. Son HTML autocontenidos, previsualizables en
> el navegador.

La clave del diseño: todo lo que es **oauth + vendors (adapter/fetch/parser)** vive en `core`
y es importable tanto por GJS (GNOME) como por Node/Electron/Tauri (Windows/Mac). Cada
plataforma sólo aporta la capa de presentación.

## Desarrollo local (GNOME)

Requisitos: Node + `pnpm`, y un entorno GNOME Shell 50 para probar la UI
(las herramientas `gjs`, `glib-compile-schemas`, `gnome-extensions` vienen con él).

```bash
pnpm install
pnpm --filter @manabars/core build      # el bundler de la extensión lee el dist del core
```

### Tests y typecheck (no requieren GNOME)

La lógica pura (el *presenter*, que decide "qué mostrar") es la única capa con
tests automáticos; el render en St/Cairo/Adw se valida a ojo contra los diseños.

```bash
pnpm --filter @manabars/gnome test        # presenter (Vitest)
pnpm --filter @manabars/gnome typecheck
```

### Hot reload (shell anidado) — lo más parecido a una web

GNOME **no** recarga en caliente como una web: la extensión se carga una sola vez
y en Wayland no se puede reiniciar el shell en vivo. El modo `dev` se acerca todo
lo posible — reconstruye con esbuild en cada guardado y **reinicia un GNOME Shell
anidado** (una ventana aparte, aislada de tu sesión real):

```bash
pnpm --filter @manabars/gnome dev
```

Qué hace: symlinkea `dist-ext/` en `~/.local/share/gnome-shell/extensions/`,
habilita la extensión y levanta `gnome-shell --nested --wayland`. Editás algo en
`src/`, guardás → rebuild → la ventana anidada se reinicia con el código nuevo.
`Ctrl+C` corta todo.

- `pnpm --filter @manabars/gnome dev -- --no-shell` → solo watch + rebuild (vos
  manejás el shell por tu cuenta).
- El render se compara contra `packages/platforms/gnome/design/mockup.html` y
  `design/manabars-orb.svg` (ver [AGENTS.md](AGENTS.md), regla de fidelidad).

### Probar en tu sesión real

```bash
pnpm --filter @manabars/gnome build
cp -r packages/platforms/gnome/dist-ext/. \
      ~/.local/share/gnome-shell/extensions/manabars@lucianorarrua.github.io/
# Wayland: cerrá sesión y volvé a entrar para que el shell escanee la extensión; luego:
gnome-extensions enable manabars@lucianorarrua.github.io
gnome-extensions prefs  manabars@lucianorarrua.github.io
```

Logs: `journalctl --user -f | grep -i manabars`.

> `dev` deja la extensión en `enabled-extensions`, así que también aparecerá en tu
> sesión real tras el próximo login. Para sacarla:
> `gnome-extensions disable manabars@lucianorarrua.github.io`.

## Diseño y decisiones

- [`proposal.md`](proposal.md) — propuesta técnica (arquitectura, stack, porqués).
- [`CONTEXT.md`](CONTEXT.md) — glosario del dominio (vocabulario compartido).
- [`docs/adr/`](docs/adr/) — decisiones de arquitectura (ADRs), una por decisión.

## Roadmap

- [ ] `core`: auth + refresh (Claude, Codex)
- [ ] `core`: fetch + parseo de uso normalizado
- [ ] UI GNOME 50 sobre el core (MVP)
- [ ] Empaquetado de la extensión GNOME
- [ ] UI Windows 11 sobre el mismo core
- [ ] UI macOS sobre el mismo core

## Créditos

Basado en la idea y los mecanismos de auth de
[wilfison/ai-usagebar](https://github.com/wilfison/ai-usagebar) (GNOME Shell extension).
