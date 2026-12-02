# Visual and accessibility audit

Actual Chrome captures use the production build with the loopback synthetic provider. Four role views were checked at **1440×900**, **768×1024**, **390×844**, and a **720×450 CSS reflow equivalent to 200% zoom**. Each sampled view kept one main landmark and stayed within the viewport width. The browser was set to reduced motion. The inspected font loads included Manrope for operational content and Instrument Serif where the brand mark required it.

## Before and after

| Baseline | Updated keyboard focus |
| --- | --- |
| ![Class schedule before the keyboard bypass control](assets/quality-audit/skip-link-before.png) | ![Class schedule showing the focused skip-to-content link](assets/quality-audit/skip-link-after.jpg) |

The baseline is from the preceding security checkpoint. The newer synthetic seed contains different class names. On the updated screen, Tab revealed **Skip to content** and Enter moved focus to the main landmark. This fix applies to shared operational pages. It preserves the visual hierarchy outside focus.

## Four-panel evidence

| Panel | Desktop | Mobile | Observation |
| --- | --- | --- | --- |
| Gym Admin | [Workspace](assets/quality-audit/admin-desktop.jpg) | [Workspace](assets/quality-audit/admin-mobile.jpg) | Operational links read as actions. The priority tasks stay visible on mobile. |
| Trainer | [Assignments](assets/quality-audit/trainer-desktop.jpg) | [Assignments](assets/quality-audit/trainer-mobile.jpg) | Member identity and workout actions are easy to find. The search placeholder is clipped in the narrow two-column control, although the visible label remains. |
| Member | [Member overview](assets/quality-audit/member-desktop.jpg) | [Member overview](assets/quality-audit/member-mobile.jpg) | Dates, attendance and workouts retain their hierarchy. [Completed phone workout](assets/quality-audit/workout-completed-mobile.jpg) shows the persistent set count and bundled image. |
| Platform operator | [Directory](assets/quality-audit/platform-desktop.jpg) | [Directory](assets/quality-audit/platform-mobile.jpg) | Tenant state, capabilities, and audit content are distinct from gym operations. The directory becomes more vertically dense on mobile. |

[Reporting screenshot](assets/quality-audit/reports-desktop.jpg) shows the summary and reconciliation hierarchy. Its formula-like plan name is an inert test value from the fixture. Report table density, chart labels for assistive technology, and mobile navigation through the full setting and workout-builder flows need broader coverage. The review covered sampled normal, empty, feedback, and failure paths. Screen-reader behavior across the whole product remains unverified.

## Contrast and interaction

- The measured foreground pairs were **6.47:1** for muted text on the raised surface and **6.62:1** for deep sage on soft sage. These pass the 4.5:1 test for ordinary text in the sampled pairs.
- The strong edge token on the raised surface measured **1.84:1**. Some fields use this boundary as their primary visual affordance. Raise contrast for those specific control boundaries to at least 3:1 without darkening decorative borders throughout the application. See `src/app/globals.css:14` and `src/lib/classes/model.ts:50`. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)
- Preserve visible labels for mobile search. Use a shorter hint or stack the search action below the field at narrow widths. Establish a repeatable keyboard and screen-reader sweep of dense grids, session controls, and dialogs.

## Laboratory measurements

The row below describes one warmed Chrome navigation per role and viewport on this Windows machine. There was no network throttling and data came from the loopback provider. The layout-shift observer summed entries without recent input during the observation window.

| Measurement | Observed |
| --- | --- |
| Browser response start | 16.5–49.1 ms across the selected role navigations |
| Largest contentful paint | 400–512 ms across the selected role navigations |
| Observed layout shift | Maximum 0.0048 |
| Build-wide JavaScript inventory | 40 client chunks, 1,552,977 bytes uncompressed on disk, and zero client source maps |

This inventory includes chunks across routes. Browser transfer size is route-dependent. Field p75 LCP, INP, and CLS, bundle transfer by route, React commit profiling, and long-task behavior under real tenant load remain unverified. See the [quality audit](quality-audit.md) for database and integration evidence.
