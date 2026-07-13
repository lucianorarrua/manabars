# ManaBars

Widget personal para monitorear el **uso de tus planes de IA** (Claude, Codex, Copilot,
Gemini, OpenRouter, z.ai y Cursor) directamente desde el escritorio, en tiempo real. Cada
proveedor es una **barra de maná**: la ves vaciarse
a medida que consumís tu cupo. Inspirado en
[wilfison/ai-usagebar](https://github.com/wilfison/ai-usagebar), pero rediseñado con un
**core multiplataforma** reutilizable y una **UI independiente por sistema operativo / escritorio**.

> Estado: 🚧 En desarrollo. **GNOME 50 (Linux)** funcional (orb + popup + preferencias) con
> los 7 proveedores. **Windows 11** también funcional: el **sidecar** (core + presenter como
> ejecutable), la **capa cliente en C#** que lo consume y la **UI WPF** (tray orb + flyout +
> ajustes/tema/autostart) están hechas. **macOS** aún en diseño. Todo sobre el mismo core.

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

- **Proveedores:** arrancó con Claude (Anthropic) y Codex (OpenAI) reutilizando los **mismos
  mecanismos de auth** que `ai-usagebar` (credenciales OAuth locales de los CLIs oficiales), y
  ya cubre además Copilot, Gemini, OpenRouter, z.ai y Cursor (ver [Proveedores](#proveedores)).
- **Plataforma:** GNOME 50 primero (funcional). Luego Windows 11 y, más adelante, macOS —
  todas consumiendo el **mismo core**.

## Proveedores

El core **no** implementa login propio: cada proveedor es un adapter que reutiliza
credenciales ya presentes en la máquina y consulta el endpoint de uso del vendor
(endpoints internos no documentados, salvo que se indique — ver
[ADR 0006](docs/adr/0006-undocumented-first-party-endpoints.md)). Un proveedor roto
degrada a `error` + último dato cacheado; nunca tumba el widget.

| Proveedor | Estado | Credenciales | Cómo funciona |
|-----------|--------|--------------|---------------|
| **Claude (Anthropic)** | ✅ | `~/.claude/.credentials.json` (OAuth del CLI) | Consulta el endpoint de usage con el token del CLI. Ventanas sesión (~5h) y semanal, por modelo, en % usado. Refresh + write-back atómico. |
| **Codex (OpenAI)** | ✅ | `~/.codex/auth.json` (OAuth del CLI) | Consulta el backend de ChatGPT con identidad `codex-cli`. Ventanas primaria/secundaria, code review y créditos. Refresh + write-back atómico. |
| **Copilot (GitHub)** | ✅ | `~/.config/github-copilot/apps.json` (OAuth del sign-in oficial, device flow) | Consulta el endpoint de entitlement (`copilot_internal/user`) con el token del sign-in. Pool mensual de premium requests (usado / incluido) como monto, con fecha de reset; dimensiones ilimitadas sin barra falsa. Plan (Free / Pro / Pro+ / Business). Sin refresh. |
| **Gemini (Google)** | ✅ | `~/.gemini/oauth_creds.json` (OAuth del Gemini CLI) | Consulta la Code Assist API (`retrieveUserQuota`) con el token del CLI. Cuotas diarias de requests (agregada y por modelo cuando el endpoint las reporta) en % usado, con reset y pace. Plan (Free / AI Pro / AI Ultra). Refresh + write-back atómico. |
| **OpenRouter** | ✅ | API key (config) | Balance de créditos en USD (usado / límite), vía API **pública y documentada** (`/api/v1/auth/key`). Sin límite de gasto → uncapped, sin porcentaje falso. Sin concepto de plan. |
| **z.ai (GLM)** | ✅ | API key (config) | Ventanas de tokens del GLM Coding Plan (rolling de 5h y semanal) en % usado, con reset y pace, vía endpoint interno (`/api/monitor/usage/quota/limit`). Plan (Lite/Pro/Max). Sin refresh. |
| **Cursor** | ✅ | Cookie de sesión del navegador (port `cookies`) | Reutiliza la cookie `WorkosCursorSessionToken` de cursor.com para consultar el uso del plan (requests incluidos en % o gasto en USD) con reset del ciclo de facturación y tier (Hobby / Pro / Pro+ / Ultra), vía endpoints internos (`/api/usage`, `/api/auth/stripe`). En GNOME la cookie se extrae de perfiles Chromium (SQLite + desencriptado v10/v11 vía keyring) y Firefox (SQLite plano). Si no hay sesión, degrada a `error` con mensaje accionable ("inicia sesión en cursor.com"). |

Rutas de credenciales y API keys son configurables.

> Las credenciales **nunca** se copian, loguean ni envían a ningún lado salvo al endpoint de
> uso del propio proveedor. Sin telemetría.

## Estructura del repo

```
manabars/
├── packages/
│   ├── core/               # Lógica reutilizable, sin UI
│   │   └── src/
│   │       ├── oauth/      # lectura + refresh de tokens (anthropic, openai, google, jwt)
│   │       └── vendors/    # adapter · fetch · parser por proveedor
│   ├── presenter/          # lógica pura de presentación (compartida) — Vitest
│   ├── sidecar/            # core + presenter → 1 ejecutable que emite el envelope
│   │                       # { version, snapshot, view } (para las UIs no-JS) — Vitest
│   └── platforms/
│       ├── gnome/          # Extensión GNOME Shell 50 (GJS) — MVP
│       │   └── design/     # mockup.html — diseño de referencia a respetar
│       ├── windows/        # App Windows 11 (WPF) + capa cliente del sidecar
│       │   ├── src/        #   ManaBars.Client (C#/net8.0) + ManaBars.App (WPF, tray/flyout/ajustes)
│       │   ├── test/       #   xUnit (multiplataforma)
│       │   └── design/     # mockup.html
│       └── macos/          # App/widget macOS
│           └── design/     # mockup.html
└── docs/
```

> Los `design/mockup.html` de cada plataforma son la **fuente de verdad visual**: la
> implementación de cada UI debe respetarlos. Son HTML autocontenidos, previsualizables en
> el navegador.

La clave del diseño: todo lo que es **oauth + vendors (adapter/fetch/parser)** vive en `core`
y toda la lógica de **presentación** en `presenter`. GNOME los importa como módulos ESM;
Windows/macOS los consumen como **sidecar** — un ejecutable que en cada *poll* emite el
envelope `{ version, snapshot, view }` por stdout y termina, así la UI nativa (C#/Swift) sólo
lo pinta (ver [ADR 0004](docs/adr/0004-platform-delivery.md) y
[ADR 0007](docs/adr/0007-shared-presenter-and-sidecar-envelope.md)). Cada plataforma sólo
aporta la capa de presentación.

## Build e instalación

Requisito común: Node + `pnpm` (`pnpm install` una vez).

### GNOME

GJS no resuelve `node_modules` ni transpila TypeScript, así que esbuild empaqueta
**core + presenter** dentro de `extension.js` / `prefs.js` (lo que aporta el shell
—`gi://*`, `resource://*`, `cairo`— queda como *external*).

```bash
pnpm --filter @manabars/core build      # el bundler de la extensión lee el dist del core
pnpm --filter @manabars/gnome build     # → packages/platforms/gnome/dist-ext/
```

Instalar en el directorio de extensiones del usuario y habilitar:

```bash
# symlink (recomendado en dev: cada rebuild se refleja solo) …
ln -sfn "$PWD/packages/platforms/gnome/dist-ext" \
        ~/.local/share/gnome-shell/extensions/manabars@lucianorarrua.github.io
# … o una copia, para una instalación estable:
# cp -r packages/platforms/gnome/dist-ext/. \
#       ~/.local/share/gnome-shell/extensions/manabars@lucianorarrua.github.io/

gnome-extensions enable manabars@lucianorarrua.github.io
```

Reiniciá el shell (cerrá sesión y volvé a entrar en Wayland) para que cargue.

### Windows

Tres capas: el **sidecar** (core + presenter compilado con `bun build --compile`), la
**capa cliente en C#** (`ManaBars.Client`, `net8.0`) que lo spawnea, parsea el envelope
`{ version, snapshot, view }` y formatea los countdowns/freshness en vivo, y la **app WPF**
(`ManaBars.App`: tray orb + flyout Fluent + ajustes/tema/autostart).

El `.csproj` de la app copia el sidecar a su lado en el build **solo si ya está compilado**,
así que el orden importa: primero el core, después el sidecar, después la app.

```powershell
pnpm --filter @manabars/core build       # el sidecar empaqueta el dist del core
pnpm --filter @manabars/sidecar build    # → packages/sidecar/dist/manabars-sidecar.exe
dotnet build packages/platforms/windows/ManaBars.sln   # requiere .NET 8 SDK
```

La app es **solo Windows** (WPF no compila/renderiza en Linux); se construye en una PC Windows.

**Instalar / ejecutar.** Para una corrida rápida en dev, arranca y se va directo a la bandeja
del sistema:

```powershell
dotnet run --project packages/platforms/windows/src/ManaBars.App/ManaBars.App.csproj
```

Para una instalación estable, publicá un binario autocontenido (no requiere tener el SDK/runtime
instalado) y ejecutalo desde ahí:

```powershell
dotnet publish packages/platforms/windows/src/ManaBars.App/ManaBars.App.csproj `
  -c Release -r win-x64 --self-contained -o dist-app
./dist-app/ManaBars.App.exe             # arranca el orb en la bandeja
```

Click derecho en el ícono de la bandeja → **Ajustes…** para elegir proveedores (on/off + rutas
de credenciales), proveedor principal, tema, intervalo de poll y activar **autostart** (arranque
con la sesión, vía la clave `Run` del usuario). Los ajustes se guardan en
`%APPDATA%\ManaBars\settings.json` y se aplican en vivo.

### macOS

Todavía no implementado. La UI está en diseño
(`packages/platforms/macos/design/mockup.html`) y consumirá el mismo core.

## Desarrollo

La lógica pura tiene tests automáticos: el **core** (oauth · vendors · parser,
un proveedor por adapter) y el **presenter** (que decide "qué mostrar"). El
render nativo de cada plataforma se valida a ojo contra su `design/mockup.html`.

```bash
pnpm --filter @manabars/core test         # core: adapters + parsers (Vitest)
pnpm --filter @manabars/core typecheck
pnpm --filter @manabars/sidecar test      # sidecar: envelope + parseo de config + ports (Vitest)
```

### GNOME

Requiere GNOME Shell 50 para probar la UI (`gjs`, `glib-compile-schemas`,
`gnome-extensions` vienen con él) y la extensión ya compilada e instalada
(ver [Build → GNOME](#gnome)).

No hay hot reload estilo web: GNOME Shell carga el JS **una sola vez** por sesión
y, en Wayland, no se puede reiniciar el shell en vivo. El flujo real es **watch
(rebuild al guardar) + reiniciar el shell**.

**Watch** — reconstruye `dist-ext/` en cada guardado, sin efectos secundarios:

```bash
pnpm --filter @manabars/gnome dev
```

**Recargar el shell** para que tome el código nuevo (elegí uno):

- **Sesión real (Wayland):** cerrá sesión y volvé a entrar. Luego:
  ```bash
  gnome-extensions enable manabars@lucianorarrua.github.io
  gnome-extensions prefs  manabars@lucianorarrua.github.io
  ```
- **Sesión headless** aislada, sin tocar tu escritorio (GNOME 50 quitó
  `--nested`; su reemplazo es un compositor headless con monitor virtual):
  ```bash
  dbus-run-session -- gnome-shell --headless --virtual-monitor 1400x900
  ```

**Previsualizar a imagen** — la sesión headless no tiene ventana y GNOME 50
bloquea la API de screenshot, así que `preview` graba unos segundos por
Screencast y extrae un frame a PNG (el flujo *render-and-compare* de
[AGENTS.md](AGENTS.md)):

```bash
pnpm --filter @manabars/gnome preview:seed          # (opcional) datos de demo
OUT=/tmp/manabars.png pnpm --filter @manabars/gnome preview
```

`preview:seed` llena el cache del core con un snapshot sintético para que el orb
se pinte **sin credenciales ni red**; sin él, el orb sale vacío hasta que haya
datos reales de Claude/Codex. `preview` necesita `gjs`, `gst-launch-1.0` y
`dbus-run-session`.

**Tests y typecheck** (no requieren GNOME): la lógica pura de GNOME vive ahora en
el paquete compartido [`@manabars/presenter`](packages/presenter), así que su
suite Vitest y su typecheck corren ahí:

```bash
pnpm --filter @manabars/presenter test        # presenter (Vitest)
pnpm --filter @manabars/presenter typecheck
```

Logs: `journalctl --user -f | grep -i manabars`. Para sacar la extensión:
`gnome-extensions disable manabars@lucianorarrua.github.io`.

> **Gotcha — *safe mode*:** si el shell falla/crashea (o lo matás a la fuerza),
> GNOME entra en *safe mode* y desactiva **todas** las extensiones de usuario. Ojo:
> `gnome-extensions enable …` mete tu UUID en la lista pero **no** apaga ese
> kill-switch global, así que `gnome-extensions show` sigue diciendo `Enabled: No`.
> Diagnóstico y salida:
> ```bash
> gsettings get org.gnome.shell disable-user-extensions   # true = safe mode activo
> gsettings set org.gnome.shell disable-user-extensions false   # reactivar extensiones
> ```
> El disparador en sesión real es el servicio
> `org.gnome.Shell-disable-extensions.service` (visible en `journalctl --user`).
> En el flujo headless, el gatillo es el archivo
> `gnome-shell-disable-extensions` que queda en `$XDG_RUNTIME_DIR`; borralo antes de
> relanzar con `rm -f "$XDG_RUNTIME_DIR/gnome-shell-disable-extensions"` (el script
> `preview` ya lo hace).

### Windows

La **capa cliente en C#** (`ManaBars.Client`, `net8.0` — no `-windows`) corre en cualquier SO:
sus tests xUnit inyectan el boundary de proceso (sin spawn real) y parsean **envelopes reales
capturados del sidecar**, así el parseo y el formateo *live* quedan verificados. Requiere el
.NET 8 SDK.

```bash
dotnet test packages/platforms/windows/ManaBars.sln
```

La **UI WPF** (tray orb + flyout, settings/theme/autostart) es solo Windows y se valida a ojo
contra `design/mockup.html` en una PC Windows.

### macOS

Todavía no implementado (ver [Build → macOS](#macos)).

## Diseño y decisiones

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — mapa de arquitectura para
  contribuidores (componentes, relaciones y la idea detrás de la estructura),
  con diagramas. **Empezá por acá si querés colaborar.** (En inglés.)
- [`proposal.md`](proposal.md) — propuesta técnica (arquitectura, stack, porqués).
- [`CONTEXT.md`](CONTEXT.md) — glosario del dominio (vocabulario compartido).
- [`docs/adr/`](docs/adr/) — decisiones de arquitectura (ADRs), una por decisión.

## Roadmap

- [x] `core`: auth + refresh (Claude, Codex)
- [x] `core`: fetch + parseo de uso normalizado
- [x] `core`: proveedores wave 2 (Copilot, Gemini, OpenRouter, z.ai, Cursor)
- [x] `presenter`: lógica de presentación compartida (core + GNOME) extraída
- [x] UI GNOME 50 sobre el core (MVP)
- [x] `sidecar`: core + presenter → ejecutable con envelope `{ version, snapshot, view }` (#26)
- [x] Windows: capa cliente del sidecar en C# — spawn + parseo del envelope + live-time (#27)
- [x] Windows: UI WPF (tray orb + flyout, settings/theme/autostart) (#28/#29)
- [ ] Empaquetado de la extensión GNOME (`.shell-extension.zip` para distribución)
- [ ] UI macOS sobre el mismo core

## Créditos

Basado en la idea y los mecanismos de auth de
[wilfison/ai-usagebar](https://github.com/wilfison/ai-usagebar) (GNOME Shell extension).
