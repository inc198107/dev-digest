# `@devdigest/ui` — design system

The DevDigest web app's component library. One import surface, one stylesheet,
themed entirely through CSS variables.

## Usage

```tsx
// once, at the app root (e.g. app/layout.tsx):
import "@devdigest/ui/styles.css";

// anywhere:
import { Button, Card, SeverityBadge, LineChart } from "@devdigest/ui";
```

Everything is re-exported from the single barrel `index.ts` — **always import
from `@devdigest/ui`**, never reach into a layer file directly. The TS path
alias is configured in `tsconfig.json` (`@devdigest/ui` → `src/vendor/ui`).

## Layout

The library is organized into layers. Each layer is a folder with **one file
per component** plus a barrel `index.ts`; a few standalone, cross-feature
components live as flat files at the root.

| Layer | Folder | What's in it |
|-------|--------|--------------|
| **Tokens** | `primitives/tokens.ts` | `Severity`/`Category` unions, the `SEV` & `CAT` maps (color + icon + label), `ButtonProps` |
| **Primitives** | `primitives/` | `Button`, `IconBtn`, `Badge`/`SeverityBadge`/`CategoryTag`, `Chip`, `Avatar`, `ConfidenceNum`, `MonoLink`, `ProgressBar`/`PercentProgress`, `CircularScore`, `Toggle`, `Kbd`, `SectionLabel`, `Card`, `EmptyState`, `Skeleton`, `ErrorState`, `Markdown` |
| **Kit** | `kit/` | `Drawer`, `Modal`, `Tabs`, `Dropdown`, `FormField`, `TextInput`, `SelectInput`, `SearchableSelect`, `Textarea`, `Checkbox` |
| **Charts** | `charts/` | `Sparkline`, `LineChart`, `Donut`, `BarRow`, `MetricCard` (Recharts + lightweight inline SVG) |
| **Shell** | `shell/` | `AppFrame`, `Sidebar`, `Topbar`, `NavItem`, `RepoSwitcher` — the app frame |
| **Command palette** | `command-palette/` | `CommandPalette` (Cmd+K), `ShortcutsHelp` (`?`) |
| **Icons** | `icons.tsx` | `Icon` registry + `IconName` type (single source; not split) |
| **Nav** | `nav.ts` | `NAV`, `SETTINGS_SECTIONS`, `SHORTCUTS`, `resolveHref()` — route/shortcut config |
| **Standalone** | `LiveLogStream.tsx`, `ExportWizardSteps.tsx`, `AutoTriggerStatus.tsx` | cross-feature components without a natural layer |

`Modal` and `Drawer` take an opt-in `trapFocus` prop (default `false`), implemented by `useFocusScope` in `kit/focus-scope.ts`: the panel takes focus on open (`tabIndex={-1}`), Tab/Shift+Tab cycle inside it, Escape calls `onClose`, and focus returns to the opener on unmount. Keys are handled by a **document-level** `keydown` listener, so Escape and Tab still work after the focused control inside the panel became disabled or unmounted. Open traps are kept in a module-level stack and only the topmost reacts, so one Escape closes one dialog (a `Modal` opened from a `Drawer`). `Modal` labels the dialog with its `title` through `aria-labelledby`. Use it for new dialogs; legacy ones keep the default.

## Charts and toasts (eval pipeline additions)

- `LineChart`: `series[].data` is `(number | null)[]`; `null` is a gap in the line, never zero. A series with at most one real point still draws that point. Optional `markers?: ChartMarker[]` (`{ index, label }`) draw a labelled glyph above the chart at a data index; optional `ariaLabel`; `yMin`/`yMax` default to 0.6/1.0.
- `Sparkline`: `data` is `(number | null)[]`; `null` values are skipped, and it renders nothing when no real value remains.
- `MetricCard`: `trend?: (number | null)[]`; `deltaText?: string` is ready-made delta text that replaces the formatted number (the arrow still follows the sign of `delta`); `footer?: ReactNode` renders below the tile.
- Toast actions (app code, `client/src/lib/toast.tsx`, not part of this package): a toast with `actions` lives 8 s (`ACTION_TTL_MS`) instead of 4 s, and its timer pauses while the pointer is over it or focus is inside it.

## Tokens & theming

Visual tokens are **CSS variables** defined in `styles.css` and switched by the
`data-theme` attribute (dark/light). Components never hard-code colors — they
reference vars like `var(--accent)`, `var(--text-muted)`, `var(--border)`.

Severity/category semantics are centralized in `primitives/tokens.ts`:

- `SEV[severity]` → `{ c, bg, icon, label }` for `CRITICAL | WARNING | SUGGESTION | INFO`
  (maps to `--crit`/`--crit-bg`, `--warn`/`--warn-bg`, `--sugg`/`--sugg-bg`, `--info`/`--info-bg`).
- `CAT[category]` → `{ icon, label }` for `bug | security | perf | style | test`.

Use `SeverityBadge` / `CategoryTag` rather than reading the maps directly when
you just need the rendered chip.

## Showcase

Every component is rendered (in both themes) by the **`/showcase`** route
(`src/components/showcase/Showcase.tsx`). The smoke test
(`src/test/smoke.test.tsx`) mounts that gallery, so a broken export or render
fails CI. When you add or change a component, add it to the showcase.

## Conventions

- **One component per file**, named in PascalCase; the layer's `index.ts` is the
  only re-export point.
- **Inline styles** keyed off CSS variables (no per-component stylesheet).
- Prop types are exported alongside the component when consumers need them
  (e.g. `ButtonProps`, `Command`, `ChartSeries`).
