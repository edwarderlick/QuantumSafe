# QuantumSafe interface system

## Product and primary journeys

QuantumSafe is a smart-account wallet on QMS Testnet. The interface must distinguish the owner wallet, smart account, and local signing-key vault. The main journeys are connect → find or create account → fund → inspect holdings → send or swap → review → approve → inspect receipt. Recovery and signing-key management remain accessible from the persistent navigation.

## Visual language

- Graphite surfaces in dark mode; warm white surfaces in light mode. Use a single neutral border to separate layers, rather than nested shadows or translucent panels.
- Brand action pink: `#b8238d` in both themes, with white labels. Green and red communicate actual transaction states and price movement; they are not decorative accents.
- Reuse the bundled Instrument Sans for interface headings and body copy. JetBrains Mono is reserved for addresses and hashes. Financial numbers use tabular figures.
- Spacing: 4, 8, 12, 16, 24, 32, 48. Desktop dialogs use 24px interior spacing; compact screens use 16px.
- Corners: 8px for small controls, 12px for grouped surfaces, 20px for dialogs. One restrained shadow belongs to the dialog, not every row.

## Asset detail

1. Header: token identity, full name, network, and a close control.
2. Holding: a prominent balance, a subordinate currency symbol, and a clearly labeled estimated USD value. Copy uses the exact canonical balance, even when the display is abbreviated.
3. Market: current QWAP reserve price loads independently of historical events. Show freshness and source. Loading history uses neutral guide lines and a loading label, never a fabricated trend line.
4. Chart range: compact shared selection indicator; maintain keyboard focus and expose the selected value. Empty and failed history states offer a useful retry action.
5. Footer: Send in brand pink, Swap and Receive as secondary actions. All actions preserve the selected asset.

## Transaction receipt

1. Clear state: confirmed, pending, reverted, or local record, based on actual receipt data.
2. Amount first; transfer description second. Avoid repeating the amount in several equally prominent headings.
3. Metadata: network and timestamp, followed by one structured group for account, receipt, and UserOperation identifiers. Copy controls expose the full value; external links are labeled.
4. Footer: a quiet explorer link and a single Done action. Pending records never imply confirmation.

## Interaction and motion language

- Controls: 160ms ease-out transform and opacity feedback; keep pointer targets stable. Focus uses a visible 2px pink outline with a 3px offset.
- Dialogs: spring stiffness 420, damping 36, mass 0.8; opacity resolves in 140ms. Shared-layout geometry connects an asset trigger to its detail view when the component architecture supports it.
- Related child groups: 30ms stagger, at most four groups. Financial values remain legible while data changes; never count balances up from zero after a refresh.
- Range selection: a shared-layout indicator moves between options; changing ranges cancels the previous request and ignores stale results.
- Respect reduced motion: remove spatial transitions and looping motion, retain clear static state labels.
- Avoid page-scale tilt, cursor particles, scroll effects inside dialogs, and moving decoration around financial confirmation controls.

## Accessibility and responsive behavior

Use the application's dialog primitive for focus trapping, Escape, return focus, and background inertness. Dialog content scrolls inside a viewport-constrained body; close and footer actions stay reachable. Mobile controls remain at least 40px high. Changes in wallet, account, or network invalidate stale detail and review state. Do not move an open dialog's focus when background data refreshes.

## Implementation boundary

The confirmed scope is to polish the existing Vite wallet and its dialogs. Keep the generated wallet entry, live bridge, routing, provider mounting, deployment configuration, and transaction-safety checks. Reuse the existing balance, quote, review, and receipt contracts. The detail stylesheet lives in `src/styles/wallet-details.css`; the Motion adapter lives in `src/wallet/detail-motion.js`. Neither replaces the dialog's focus or dismissal primitives.
