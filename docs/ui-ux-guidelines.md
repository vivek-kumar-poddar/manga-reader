# Manga Reader UI/UX guidelines

These rules apply to every AI agent adding, editing, or removing a feature, control, screen, or other user-facing behavior on Windows or the web. Start from the nearest existing workflow and keep changes within the user's requested scope.

## Use the app's design system

- Place styles in the relevant feature stylesheet under [the shared CSS layers](../src/style.css). Reuse the [root theme](../src/styles/theme.css), including its colors, radius, shadow, font scale, and transitions. Keep the selected theme on the document root so portalled controls inherit it.
- Use WantedSans for controls, body text, and dialog titles. Keep Instrument Serif for the brand and display headings. Match the spacing and density of the surrounding screen. Group related controls and give the main action the strongest emphasis.
- Reuse [button variants](../src/styles/controls.css), [Dropdown](../src/Dropdown.tsx), [SearchField](../src/SearchField.tsx), [IconButton](../src/app-tsx/IconButton.tsx), [Breadcrumbs](../src/app-tsx/Breadcrumbs.tsx), and [TabList](../src/TabList.tsx). Use blue for the primary action and the existing red variants for resets, deletions, removals, and modal Close controls. Apply red to both the trigger and the confirmation action. Reserve text for labels, choices, and feedback that help users act.
- Use the shared [Radix modal](../src/Modal.tsx) and [dialog styles](../src/styles/dialogs.css) for focused interruptions. Preserve backdrop blur, broad panel shadow, and a stable scrollbar gutter. Give long dialogs an internal scroll area so their main action stays reachable. Use the dedicated Settings page as the pattern for persistent preferences.

## Make interactions accessible and predictable

- Use links for navigation, buttons for actions, and labelled inputs for settings. Give icon-only actions accessible names and expose selected, pressed, or sorted states with semantics. Use real table headers for sortable tabular data.
- Support keyboard and touch alongside pointer input. Preserve visible keyboard focus, logical tab order, Escape dismissal, and focus restoration on close. Keep forced-colors and reduced-motion behavior in the [shared accessibility styles](../src/styles/accessibility.css).
- Keep controls and feedback readable on narrow screens and at the app's larger text scales. Wrap toolbars or stack sections as needed. Let long labels wrap or truncate with access to the full text. Keep the web header and Windows 35px caption in their established positions. Preserve native drag, resize, and caption controls and keep the caption in the selected theme through focus changes. [Windows title bar](../src/app-tsx/DesktopTitleBar.tsx)

## Add, change, or remove a feature

- Trace the flow from its entry point to the result. Use existing navigation and settings placement. Provide useful empty, loading, and error states where applicable. A disabled action must be understandable, and a recoverable failure should offer the next action, such as Retry or Re-link.
- Keep the shelf and reader usable during background work. Preserve Back navigation, reading position, bookmarks, and saved preferences across relevant transitions. Keep existing confirmations for destructive actions. For new irreversible actions, explain which data will be affected before confirming.
- When removing a feature or element, check every related entry point, shortcut, label, route, and platform variant. Remove orphaned styles and handlers when their last caller is gone. Preserve saved data and compatibility paths unless the task calls for changing them.

## Verify the affected flow

Exercise the change through its real entry point, including relevant loading, empty, error, and cancel states. For layout changes, check a narrow and wide viewport, both themes, and larger text. For interaction changes, check keyboard and touch or pointer behavior as applicable. Verify Windows-specific behavior in WebView2 when available, and state what was checked and what remains unverified.
