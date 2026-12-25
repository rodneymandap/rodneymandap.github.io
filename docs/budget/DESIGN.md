---
name: Budget Planner
description: A compact, dark budgeting workspace for planning, tracking, and reviewing money.
colors:
  canvas: "#0d0e22"
  mobile-canvas: "#080a20"
  panel: "#111227"
  panel-border: "#2b2c47"
  text: "#f2f1fb"
  muted: "#aeb0c5"
  accent: "#8588ff"
  action: "#4f73ba"
  action-hover: "#6488d1"
  action-border: "#5e87d8"
  field: "#101827"
  field-border: "#34466a"
  field-text: "#edf3ff"
  floating-action: "#5357a3"
  floating-border: "#9295e4"
  mobile-nav: "rgba(43, 50, 92, 0.96)"
  positive: "#7ac51f"
  negative: "#d33a49"
  white: "#ffffff"
typography:
  body:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: "1.25rem"
  mobile-heading:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "42px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "-0.04em"
rounded:
  control: "0.375rem"
  panel: "0.75rem"
  dialog: "1rem"
  pill: "999px"
spacing:
  "2": "0.5rem"
  "3": "0.75rem"
  "4": "1rem"
  "5": "1.25rem"
  "6": "1.5rem"
components:
  button-primary:
    backgroundColor: "{colors.action}"
    textColor: "{colors.white}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.625rem 1rem"
  button-primary-hover:
    backgroundColor: "{colors.action-hover}"
  button-mobile-transaction:
    backgroundColor: "{colors.floating-action}"
    textColor: "{colors.white}"
    rounded: "{rounded.pill}"
    padding: "0 18px"
    height: "52px"
  field:
    backgroundColor: "{colors.field}"
    textColor: "{colors.field-text}"
    rounded: "{rounded.control}"
    padding: "0.625rem 0.75rem"
  panel:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.panel}"
  mobile-navigation:
    backgroundColor: "{colors.mobile-nav}"
    rounded: "{rounded.pill}"
    height: "82px"
---

# Design System: Budget Planner

## Overview

**Creative North Star: "The Budget Ledger"**

The existing budget planner is a task-focused workspace: dark layered surfaces support dense financial information, and concise labels keep planning and review easy to scan. Indigo navigation and blue controls distinguish actions from the numbers they affect.

On mobile, the same financial content becomes a vertical, touch-friendly flow. A persistent navigation bar and transaction action keep common tasks accessible without turning financial records into decorative cards.

**Key Characteristics:**
- Deep indigo surfaces with light text and restrained blue-violet actions.
- Compact, structured financial information with tabular figures.
- Clear touch targets, visible focus, and responsive navigation.
- Status colors accompanied by amounts, signs, or labels.

This document describes the redesigned budget app at `/budget` and `/budget-redesign`, not the portfolio described by the root `DESIGN.md`. The classic budget route has its own visual variations.

## Colors

The palette pairs a near-black indigo canvas with slightly lighter panels and cool text. Values in the frontmatter are the implemented colors.

### Primary

- **Periwinkle accent** (`accent`): redesigned navigation focus and selected or directional details.
- **Action blue** (`action`, `action-hover`, `action-border`): standard primary buttons and their states.
- **Violet action** (`floating-action`, `floating-border`): the mobile floating transaction button and redesigned register action.

### Neutral

- **Indigo canvas** (`canvas`, `mobile-canvas`): desktop and mobile application backgrounds.
- **Raised indigo** (`panel`, `panel-border`): bordered content regions.
- **Soft white and muted lavender** (`text`, `muted`): primary and supporting information.
- **Dark field** (`field`, `field-border`, `field-text`): form input surfaces, boundaries, and text.
- **Translucent navigation** (`mobile-nav`): the mobile bottom bar.

### Status

- **Lime** (`positive`): positive category or account balance pills.
- **Red** (`negative`): negative balance pills and overspending indicators. Transaction inflow and outflow also use distinct green and pink text.

## Typography

Inter is the shared interface family, with system sans-serif fallbacks. Financial values use tabular numerals where alignment matters.

### Hierarchy

- **Mobile page heading:** Extra-bold `mobile-heading` is used for the visible Dashboard, Spending, Accounts, and Reflect titles.
- **Section heading:** Common page headings use `1.5rem`, semibold weight, and tight tracking; smaller panel titles use a more compact scale.
- **Body and labels:** Use the `body` and `label` roles. Secondary copy and metadata commonly use `0.875rem` or `0.75rem`.
- **Amounts:** Use semibold or bold weight for balances and retain signs, currency, and readable wrapping for long values.

## Layout

At `768px` and above, the redesigned app uses a sticky `15.5rem` sidebar beside flexible content. Page gutters progress from `0.75rem` to `1.25rem` at `640px` and `1.5rem` at `1024px`; the main column gap is `1rem`, increasing to `1.25rem` at `1024px`.

Below `768px`, the sidebar and desktop header give way to a bottom navigation bar. Plan and account rows use `16px` side gutters. Home displays the shared dashboard in a single vertical flow, with its metrics in two columns and net worth spanning both. The transaction register presents stacked rows until the `1280px` table breakpoint.

Allow content to scroll behind fixed controls while retaining bottom clearance. The floating transaction button appears above the mobile navigation on Home, Plan, and Spending, including a safe-area offset. Reflect stacks its date controls and uses brighter chart colors and labels on mobile.

## Elevation & Depth

Panels are normally flat, using tonal separation and a thin border. Temporary or floating elements use shadows: the transaction button uses `0 8px 20px rgba(0, 0, 0, 0.35)`; the bottom bar uses `0 16px 32px rgba(0, 0, 0, 0.38)`; dialogs use `0 18px 48px rgba(0, 0, 0, 0.36)` over a darkened, blurred backdrop.

Dialogs animate in over `180ms`; dialog and progress animations are disabled for reduced-motion preferences.

## Shapes

Standard controls use the `control` radius, redesigned panels use `panel`, and dialogs use `dialog`. Mobile navigation, balance badges, the month selector, and the floating transaction action use pill shapes. Category and account icons use compact circular marks; boundaries are typically one-pixel borders.

## Components

### Buttons

Standard primary buttons have a minimum height of `44px`, a blue fill, a bordered `6px` radius, and a semibold label. Secondary actions use a darker blue surface and border. Hover and active states change the fill; keyboard focus has a visible `2px` outline. Disabled actions use reduced opacity.

The mobile transaction action is a `52px`-high violet pill with a plus sign and label. It stays fixed above the navigation on Home, Plan, and Spending, and opens the existing transaction dialog.

### Fields and month picker

Fields have a `44px` minimum height, a dark fill, a visible border, and light text. Focus changes the border and adds a `2px` offset outline. Disabled fields use reduced opacity. The month picker presents a labeled trigger and a popover with a year control and three-column month grid; mobile Plan centers the pill-shaped trigger.

### Panels and financial summaries

Panels use a subtle border, rounded corners, and typically `16px` to `24px` padding. Dashboard metrics group related figures with dividers instead of separating every number into its own card. Charts include accessible data tables as well as visual marks.

### Navigation

Desktop navigation is a vertical sidebar with labeled line icons and a filled active state. Mobile navigation is a fixed, five-item pill with icons and labels for Home, Plan, Spending, Accounts, and Reflect. Its controls indicate the current page programmatically as well as visually.

### Budget and account rows

Mobile Plan uses grouped category rows with a colored icon, name, and right-aligned availability pill. Account rows similarly show an icon, name, and balance. Positive and negative values have distinct fills; allow long names and amounts to wrap.

### Transactions and dialogs

Mobile transaction entries are read-only summaries; tapping an editable entry opens its editor. Protected balance entries do not open the editor. Wider views expose labeled edit and delete icon buttons, and the register becomes a table at `1280px`.

Transaction and account forms use centered, scrollable dialogs with labeled controls, a close action, visible errors, and focus returned to the trigger after dismissal.

## Do's and Don'ts

### Do:

- **Do** retain clear labels, visible keyboard focus, and generous touch targets.
- **Do** pair financial status colors with the associated amount, sign, or text.
- **Do** preserve mobile bottom clearance and safe-area spacing for fixed actions.
- **Do** support long account names, localized currencies, and narrow screens.

### Don't:

- **Don't** use the portfolio's square, editorial components as budget-app defaults.
- **Don't** add action buttons to mobile transaction summaries; open editable entries by tapping the row.
- **Don't** remove chart data tables, protected-entry guidance, or dialog focus handling.
- **Don't** add decorative shadows to ordinary budget panels.
