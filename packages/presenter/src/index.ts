/** Public surface of the presenter seam — imported by tests and the GJS layer. */
export { presentWidget } from "./presenter.js";
export {
  CATALOG,
  DEFAULT_LOCALE,
  MESSAGE_KEYS,
  catalogFor,
  fill,
} from "./messages.js";
export type { Locale, Messages } from "./messages.js";
export type {
  BarView,
  OrbView,
  OrbWindow,
  PanelMode,
  PopupView,
  ProviderView,
  Severity,
  UiConfig,
  WidgetView,
} from "./types.js";
