# @ai-usage-hud/core

Núcleo reutilizable del widget. **No contiene UI ni dependencias de ningún escritorio.**
Debe poder importarse tanto desde GJS (GNOME) como desde Node/Electron/Tauri (Windows/macOS).

## Responsabilidades

- `oauth/` — leer credenciales locales y refrescar tokens expirados.
  - `anthropic` → `~/.claude/.credentials.json`
  - `openai` → `~/.codex/auth.json` (+ `OPENAI_ADMIN_KEY` opcional)
  - `jwt` — helpers de decodificación/expiración.
- `vendors/` — por proveedor: `adapter` (interfaz común), fetch a la API de uso, y `parser`
  que normaliza la respuesta a un modelo común de uso.

## Principio de diseño

El core expone datos de uso **normalizados** y agnósticos de plataforma. Cualquier cosa que
dependa de cómo se dibuja (paneles, iconos, colores del tema) vive en `packages/platforms/*`,
no aquí.
