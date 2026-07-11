# Propuesta técnica — ManaBars

> Estado: **borrador de diseño** · No hay implementación todavía.
> Última actualización: 2026-07-02

## 1. Contexto y motivación

Quiero ver, sin abrir el navegador, **cuánto llevo consumido de mis planes de IA** (Claude y
Codex) directamente desde el escritorio, en tiempo real. Cada proveedor se representa como una
**barra de maná** que se vacía a medida que consumo mi cupo.

El proyecto de referencia, [wilfison/ai-usagebar](https://github.com/wilfison/ai-usagebar), lo
resuelve como una extensión de GNOME Shell en GJS, pero **mezcla la lógica de negocio con la UI
de GNOME**. `ManaBars` toma la misma idea y los mismos mecanismos de autenticación, pero con una
arquitectura pensada para **reutilizar la lógica** en varios sistemas operativos manteniendo una
**UI nativa y eficiente por plataforma**.

## 2. Objetivos y no-objetivos

**Objetivos**
- Widget **eficiente**, pensado para estar **residente todo el día** (bajo consumo de RAM/CPU en idle).
- **Core reutilizable** entre plataformas, con un contrato de datos estable.
- **UI nativa por plataforma**, empezando por **GNOME 50 (Linux)** como MVP.
- Soportar **Claude (Anthropic)** y **Codex (OpenAI)** usando las **credenciales OAuth locales**
  que ya generan los CLIs oficiales (mismo mecanismo que `ai-usagebar`).
- Herramienta **personal**, con foco en privacidad: las credenciales nunca salen de la máquina.

**No-objetivos (por ahora)**
- No es un servicio en la nube ni tiene backend propio.
- No implementa login propio: reutiliza credenciales ya existentes en disco.
- No busca soportar todos los proveedores del repo de referencia; solo Claude y Codex.
- No se reutilizan los mockups HTML actuales como código (ver §10).

## 3. Principios de diseño

1. **El widget es residente → la eficiencia manda.** La parte que corre 24/7 debe ser lo más
   liviana posible; el trabajo pesado (auth, red) es transitorio.
2. **La reutilización viene de un contrato estable, no de compartir lenguaje.** Un core es
   reutilizable si expone una interfaz clara (import en el mismo lenguaje, o JSON vía un proceso
   sidecar), no por forzar el mismo stack en todo el proyecto.
3. **Core puro, sin dependencias de plataforma.** Todo lo que toca el sistema entra por puertos
   (interfaces) que cada plataforma implementa con su tecnología nativa (arquitectura hexagonal).
4. **UI nativa por plataforma.** Cada SO usa su toolkit más eficiente e idiomático.
5. **Seguridad por diseño.** Solo el core toca las credenciales y los tokens; las UIs solo ven
   datos de uso ya normalizados.

## 4. La decisión de arquitectura y su porqué

### 4.1. La restricción que ordena todo

Una **extensión de GNOME Shell 50 se escribe obligatoriamente en GJS** (JavaScript dentro del
proceso de GNOME Shell). No se puede embeber Electron/Tauri/Node en el panel de GNOME. Además,
extensions.gnome.org **rechaza binarios precompilados**.

**Consecuencia:** el lenguaje que GNOME consume de forma nativa y sin fricción es **JavaScript**.
Por eso el core se escribe en **TypeScript** (compilado a ESM): GNOME lo importa directo, sin
binarios; y para las apps nativas de Windows/macOS se compila ese mismo core a un **ejecutable
sidecar** que emite JSON.

> Si GNOME no estuviera en juego, Rust sería un core ideal. Pero como el widget nativo de GNOME
> es JS, TypeScript es el punto óptimo. La performance no es un problema: el core solo lee un
> JSON local y le pega a un par de endpoints.

### 4.2. Doble exposición del core

```
                    @manabars/core  (TypeScript · lógica pura + puertos)
                    oauth · providers · UsageSnapshot
                   ┌──────────────┴───────────────┐
        import ESM │                               │ compilado a binario único
        (nativo)   ▼                               ▼  (sidecar → emite JSON)
              GNOME (GJS)                  ┌────────┴────────┐
              St + libadwaita        Windows (WPF/C#)    macOS (SwiftUI)
              importa el core         spawnea el binario   spawnea el binario
```

- **GNOME** importa el core como módulo ESM (sin binario → apto para extensions.gnome.org).
- **Windows/macOS** ejecutan el core como **sidecar** (compilado con `bun build --compile` o
  `deno compile`) y consumen el `UsageSnapshot` como JSON. El sidecar **no está residente**: se
  ejecuta en cada *poll* y termina, por lo que su peso es despreciable.

### 4.3. Puertos (lo que el core necesita del sistema)

| Puerto | Para qué | GNOME (GJS) | Win/Mac (sidecar) |
|---|---|---|---|
| `FileSystem` | leer/reescribir credenciales | `Gio.File` | `node:fs`/runtime del sidecar |
| `HttpClient` | GET a endpoints de uso con Bearer | `libsoup` (Soup) | `fetch`/runtime del sidecar |
| `Clock`/`Scheduler` | polling + expiración de token | `GLib.timeout_add` | timers del runtime |
| `SettingsStore` | config (rutas, intervalo, proveedores) | `GSettings`/gschema | archivo/registro nativo |
| `CacheStore` | último snapshot bueno por proveedor (fallback + staleness) | `Gio`/archivo | archivo en cache dir |
| `Logger` | logs sin filtrar tokens | `console`/journal | stderr |

## 5. El contrato: `UsageSnapshot`

Es **el modelo normalizado que todas las UIs pintan** y lo único que el core expone hacia afuera.
En vez de campos fijos por ventana (`session`/`weekly`/…), es una **lista genérica de items**
(`kind` abierto): cada proveedor completa los items que tiene, y la UI renderiza solo lo presente.
Cada `UsageItem` es **una barra de maná**. Una sola interfaz cubre tanto porcentajes como cantidades
(créditos, mensajes) vía `display` + `used/limit/unit`.

```ts
type Pace = {
  state: 'ahead' | 'on-track' | 'behind'
  deltaPct: number
}

type UsageItem = {
  id: string               // stable list key, e.g. "anthropic:weekly:sonnet"
  kind: string             // open discriminator: "session" | "weekly" | "credits" | ...
  label: string            // "Weekly · Sonnet"
  model?: string | null    // "claude-sonnet-4-5"; null = aggregate
  scope?: string | null    // "code-review"; null = general
  display: 'percent' | 'amount'
  usedPct: number | null   // 0–100, llena la barra; null solo para items sin tope
  used?: number | null     // cantidad consumida (display: "amount")
  limit?: number | null    // tope; null = sin tope
  unit?: string | null     // "USD" | "credits" | "messages" | ...
  resetsAt: string | null  // ISO 8601
  windowSeconds?: number | null // duración de la ventana; null si el item no tiene ventana
  status: 'ok' | 'warn' | 'exhausted'
  pace?: Pace | null        // calculado por el core
}

type ProviderUsage = {
  provider: string         // "anthropic" | "openai"
  label: string            // "Claude", "Codex"
  plan: string | null      // "Pro 5x", "ChatGPT Plus"
  items: UsageItem[]
  status: 'ok' | 'warn' | 'exhausted' | 'error'  // roll-up: peor item, o "error"
  stale: boolean           // items son cache de fallback (último fetch falló)
  fetchedAt: string        // ISO 8601; cuándo se trajeron realmente los items
  error?: string | null
}

type UsageSnapshot = {
  version: number          // versión de contrato para los consumidores JSON (sidecar)
  generatedAt: string      // ISO 8601
  providers: ProviderUsage[]
}
```

> Contrato **fijado**. El porqué, el glosario campo por campo y las decisiones que lo moldearon
> están en [`CONTEXT.md`](CONTEXT.md) y en los ADRs
> [`0001`](docs/adr/0001-usage-snapshot-contract.md),
> [`0003`](docs/adr/0003-core-owned-cache-and-staleness.md) y
> [`0005`](docs/adr/0005-core-public-api.md).

## 6. Autenticación

El core **no** implementa login: reutiliza credenciales ya presentes en disco y las refresca
cuando expiran.

| Proveedor | Fuente | Notas |
|---|---|---|
| **Claude (Anthropic)** | `~/.claude/.credentials.json` | Credenciales OAuth. Se refresca el access token expirado (decodificando `exp` del JWT) y se reescribe el archivo. Ruta configurable. |
| **Codex (OpenAI)** | `~/.codex/auth.json` | Credenciales OAuth del CLI de Codex (backend de ChatGPT). Refresh proactivo y reescritura del archivo. Ruta configurable. |

> **Write-back:** al refrescar, el core reescribe el token en el mismo archivo del CLI
> (escritura atómica), manteniéndolo como fuente única para no romper el login del CLI oficial.
> Detalle y riesgos en [ADR 0002](docs/adr/0002-credential-write-back.md).
> Los endpoints de uso son **no documentados y de primera parte** (ver
> [ADR 0006](docs/adr/0006-undocumented-first-party-endpoints.md)).

- Las credenciales **nunca** se copian, loguean ni transmiten a ningún lado salvo al endpoint de
  uso del propio proveedor (HTTPS).
- **Solo el proceso del core** toca credenciales y tokens; las UIs reciben únicamente el
  `UsageSnapshot`.
- Sin telemetría ni analytics de terceros.

## 7. Stack por plataforma

| Plataforma | UI (nativa/eficiente) | Consumo del core | Empaquetado |
|---|---|---|---|
| **GNOME 50** *(MVP)* | GJS + **St/Clutter** (panel) + **GTK4/libadwaita** (preferencias) | **import ESM** directo | `gnome-extensions pack` → `.zip` en `~/.local/share/gnome-shell/extensions` (o e.g.o) |
| **macOS** | **SwiftUI** `MenuBarExtra` (menubar) | **sidecar** (spawnea binario, lee JSON) | `.app`/`.dmg` (uso personal: firma ad-hoc) |
| **Windows 11** | **WPF (.NET) + WPF-UI (Fluent) + H.NotifyIcon** | **sidecar** (spawnea binario, lee JSON) | `.msi`/`.exe`, self-contained/trimmed, autostart en bandeja |

### 7.1. ¿Por qué WPF y no WinUI 3 en Windows?

Para un widget de bandeja residente, **WinUI 3 es lo "moderno/estratégico" pero no lo más
eficiente**: no tiene tray nativo (obliga a `H.NotifyIcon`), depende del runtime Windows App SDK,
empaqueta con MSIX y tiene mayor startup/RAM en idle. **WPF + WPF-UI** da look Fluent de Win11 con
mucha mejor eficiencia y productividad. Alternativas: **WinForms** (el `NotifyIcon` más liviano en
C#, pero look pobre) o **Rust `tray-icon`** (mínimo footprint absoluto, sin runtime .NET) si algún
día la eficiencia pesara más que la velocidad de desarrollo.

## 8. Alternativas consideradas

| Opción | Reuso | Nativez/eficiencia | Trabajo | Decisión |
|---|---|---|---|---|
| **A. Core TS + UI nativa por SO** | Core sí; UI no | ★★★ (unidades–decenas de MB) | Alto: 3 UIs en 3 lenguajes | **Elegida** |
| **B. Core Rust (sidecar) + UI nativa** | Core sí; UI no | ★★★ + core más chico | Muy alto: Rust y 3 UIs; GNOME debe bundlear binario (rompe e.g.o) | Descartada: complejidad sin beneficio real (el core no es CPU-bound) |
| **C. Core TS + Tauri en Win/Mac** | Core **y** UI (Win=Mac) | ★★ (webview ~40–80 MB) | Bajo: un lenguaje | **Fallback** si mantener 3 UIs resulta demasiado |
| Electron en Win/Mac | Core y UI | ★ (~120–150 MB idle) | Bajo | Descartada: demasiado pesado para un widget residente |

> La UI está **desacoplada del core**, así que pasar de A a C (o mezclar) no afecta el diseño del
> core. Esa es justamente la gracia del contrato `UsageSnapshot`.

## 9. Consideraciones de eficiencia

Como el widget está residente 24/7, lo que importa es la **RAM en idle** de la parte residente:

- Nativo (SwiftUI menubar / WPF / panel GJS): **unidades a decenas de MB**.
- Tauri (webview del SO): ~40–80 MB.
- Electron: ~120–150 MB → descartado.
- **Sidecar del core**: no residente; se ejecuta en cada *poll* (cada N minutos) y termina → peso
  transitorio y despreciable.
- Polling perezoso: refrescar con más frecuencia solo el proveedor visible/activo; los demás usan
  cache (igual que hace `ai-usagebar`).

## 10. Los mockups actuales

Existen `packages/platforms/<os>/design/mockup.html` para cada plataforma. Son **solo referencia
visual** (layout, jerarquía, estados de las barras, textos como *"42% · 3h12m"* o *"por encima del
ritmo · +11%"*). **Tienen deuda técnica y NO se reutilizan como código**: cada UI se reconstruye
desde cero respetando el diseño que definen.

## 11. Estructura del monorepo

```
manabars/
├── proposal.md              # este documento
├── packages/
│   ├── core/                # TS puro + puertos (0 deps de plataforma)
│   │   └── src/
│   │       ├── oauth/       # anthropic · openai · jwt (leer/refrescar/reescribir)
│   │       └── providers/   # adapter · fetch · parser → UsageSnapshot
│   └── platforms/
│       ├── gnome/           # extensión GJS (St + libadwaita) — MVP
│       │   └── design/      # mockup.html (referencia)
│       ├── windows/         # app WPF/C# + sidecar del core
│       │   └── design/
│       └── macos/           # app SwiftUI + sidecar del core
│           └── design/
└── docs/
```

**Tooling previsto:** pnpm workspaces + TypeScript project references; build del core con
`tsc`/`esbuild` (ESM) y `bun build --compile`/`deno compile` (sidecar); **Vitest** para tests del
core (lógica pura, altamente testeable, con puertos mockeados); GitHub Actions con matriz
(`ubuntu` → zip GNOME, `windows-latest` → msi, `macos-latest` → dmg).

## 12. Roadmap por fases

1. **Contrato + core (Claude, Codex)**
   - [ ] Congelar `UsageSnapshot` contra los mockups.
   - [ ] `oauth`: leer, decodificar `exp`, refrescar y reescribir credenciales.
   - [ ] `providers`: fetch + parser → snapshot normalizado.
   - [ ] Tests del core con puertos mockeados.
2. **MVP GNOME 50**
   - [ ] Adaptadores GJS (Gio/Soup/GLib/GSettings) + import del core.
   - [ ] Panel en St + preferencias en libadwaita, siguiendo el mockup.
   - [ ] Empaquetado `.zip`.
3. **Windows 11**
   - [ ] Compilar el core como sidecar.
   - [ ] UI WPF + WPF-UI + H.NotifyIcon consumiendo el sidecar.
   - [ ] `.msi` + autostart.
4. **macOS**
   - [ ] UI SwiftUI `MenuBarExtra` consumiendo el sidecar.
   - [ ] `.dmg`.

## 13. Preguntas abiertas

- ~~Endpoints y forma exacta de la respuesta de cada proveedor~~ → **resueltos** (investigación
  de `ai-usagebar`): Claude `GET /api/oauth/usage` + header beta; OpenAI
  `chatgpt.com/backend-api/wham/usage`.
- ~~Formato de `resetAt` y cálculo del *pace*~~ → **resueltos**: ISO 8601; pace stateless
  (usado vs. fracción de ventana transcurrida, tolerancia ±5%).
- ~~Mecanismo de config del sidecar~~ → **resuelto**: flags CLI + env, JSON por stdout
  (ver [ADR 0004](docs/adr/0004-platform-delivery.md)).
- **Abierto:** firma/notarización en macOS y Windows si se distribuyera más allá de uso
  personal (fuera del MVP GNOME).

## Créditos

Basado en la idea y los mecanismos de autenticación de
[wilfison/ai-usagebar](https://github.com/wilfison/ai-usagebar).
