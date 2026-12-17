# Design system

Tokens are defined once in `apps/web/app/globals.css` (`@theme`) and used as Tailwind classes.

| Token | Value | Use |
|---|---|---|
| `bg` | #F7F8FA | App background |
| `surface` | #FFFFFF | Cards, tables, inputs |
| `ink` | #171A22 | Primary text |
| `muted` | #687080 | Secondary text, labels |
| `line` / `line-strong` | #E5E8EE / #D4D8E1 | Borders, dividers |
| `accent` | #3859D6 | Primary actions, links, latency series |
| `teal` | #17A78B | Secondary accent (sparingly) |
| `ok` / `warn` / `bad` / `info` | #16845B / #D88A24 / #D94B4B / #3978C8 | Status only (with `-soft` backgrounds) |
| `side` / `side-ink` | #171D2B / #E9EDF5 | Dark sidebar |

Rules
- Status is never colour-only: `StatusBadge` always pairs icon + label.
- Typography: Geist Sans for UI, Geist Mono for URLs, JSON, headers, IDs and numeric metrics.
  Page title 26–28px, section 20–24px, card heading 14px, body 13.5–14px, metadata 12px.
- 4px spacing grid; card radius 10px; inputs 8px; compact buttons (h-8/h-9).
- Prefer tables, dividers and whitespace over nested cards. Metrics sit in a divided `StatRow`, not separate boxes.
- Motion (Motion for React): 120–250 ms ease-out for dropdowns, modals, toasts, tabs, nav indicator, wizard steps,
  row updates. The outage pulse runs only while an incident is active. Everything honours `prefers-reduced-motion`.
- Loading uses skeletons for data regions; spinners only inside buttons.

Components: `components/ui/*` (Button, Field/Input/Select/Textarea, StatusBadge/Dot/MethodTag/Tag, Modal, Toast,
CopyButton) and `components/app/ui.tsx` (PageHeader, Card, StatRow/Stat, EmptyState, ErrorState, Skeletons,
Tabs, RangePicker, Pagination, ConfirmDialog, UpgradeNotice, FormError, table cells).
