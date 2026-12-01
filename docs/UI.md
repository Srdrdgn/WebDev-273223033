# UI checklist

## Layout and typography

- [x] **One spacing scale and one type scale.** Sizes come from a small set of design tokens, not from numbers typed where they were needed.
  - how I checked: Defined `--space-1`..`--space-8`, `--text-xs`..`--text-2xl`, and `--radius-*` in `public/css/tokens.css` and referenced them consistently in `public/css/app.css`.
- [x] **Responsive at 380, 768 and 1280 pixels wide.** No horizontal scrollbar, no text running under another element.
  - how I checked: Used `minmax(min(100%, 310px), 1fr)` grids, wrapping `.header-inner` flex bar, `.table-wrap` scroll container, and `@media (min-width: 768px)` breakpoints in `public/css/app.css`.
- [x] **Nothing jumps while the page loads.** Images and cards reserve their space before their content arrives.
  - how I checked: Added `.skeleton-grid` / `.skeleton-card` (`height: 210px`) and `.state-panel` (`min-height: 160px`) in `public/css/app.css`.

## The four states, on every screen

- [x] **Loading.** Something tells the user the app is working, within about 100 ms.
  - how I checked: Verified `#groups-loading`, `#new-group-loading`, `#detail-loading`, and button `"Signing in..."` / `"Thinking..."` states in `public/js/*.js`.
  - screenshot: ![Loading and initial screen state](screenshots/Ekran%20g%C3%B6r%C3%BCnt%C3%BCs%C3%BC%202026-12-01%20201858.png)
- [x] **Empty.** The screen says what this list is for and what to do next, instead of showing nothing.
  - how I checked: Verified `#groups-empty`, `#sessions-empty`, and `#roster-empty` panels in `public/groups.html` and `public/group-detail.html`.
- [x] **Error.** A sentence a person can read. Never a raw JSON body, never a stack trace, never just "Error".
  - how I checked: `apiFetch` in `public/js/common.js` extracts `body.error` or a readable fallback sentence; `src/server.js` error handler never returns stack traces.
- [x] **Success.** The user can see that what they did took effect, without reloading the page to find out.
  - how I checked: Join/leave, session schedule/cancel, and note summarization in `public/js/groups.js` and `public/js/group-detail.js` re-fetch and update the DOM immediately with `#action-banner` / `#detail-banner`.
  - screenshot: ![Active study groups and success state](screenshots/Ekran%20g%C3%B6r%C3%BCnt%C3%BCs%202026-12-01%20201907.png)

## Keyboard and accessibility

- [x] **The main flow works with the keyboard alone.** Sign in, do the core action, sign out, without touching the mouse.
  - how I checked: All interactive controls use native `<button>`, `<a href>`, `<input>`, `<select>`, and `<form>` submit handlers with a skip link (`<a href="#main" class="skip-link">`).
- [x] **The focused element is visible.** A `:focus-visible` outline that is not switched off.
  - how I checked: Configured `:focus-visible { outline: 3px solid var(--focus-ring); outline-offset: 2px; }` in `public/css/app.css`.
- [x] **Text contrast is at least 4.5:1.** Name the tool you measured with.
  - how I checked: Computed WCAG 2.1 relative luminance ratios in Python for all light and dark token pairs; lowest ratio is `4.79:1` (`--success` `#15803d` on `--success-bg` `#f0fdf4`), primary text is `17.85:1`.
- [x] **Every input has a label** a screen reader reads, not just placeholder text.
  - how I checked: Every `<input>`, `<select>`, and `<textarea>` across `login.html`, `groups.html`, `new-group.html`, and `group-detail.html` has an explicit `<label for="...">`.
- [x] **The page has a correct `<title>` and `lang`.**
  - how I checked: Every HTML file sets `<html lang="en">` and a page-specific `<title>`.
- [x] **Touch targets are at least 44 pixels.**
  - how I checked: `.btn`, `.brand`, `input`, `select` all set `min-height: 44px` in `public/css/app.css`.

## The model feature

- [x] **It shows that it is thinking.** A model call is slow and a free service may have been asleep; a frozen button is the worst possible answer.
  - how I checked: `public/js/group-detail.js` disables `#summarize-btn` (`"Thinking..."`) and displays `#summary-thinking` (`aria-live="polite"`).
- [x] **It shows when it failed,** and the rest of the screen still works.
  - how I checked: When `source === 'fallback'`, `#summary-warning` displays the reason while saving notes and keeping roster/sessions interactive.
  - screenshot: ![Model summary and fallback or error state](screenshots/Ekran%20g%C3%B6r%C3%BCnt%C3%BCs%202026-12-01%20201944.png)
- [x] **The user can tell the model's suggestion from a fact.** It is labelled as a suggestion, not presented as data the app knows.
  - how I checked: `#summary-source-badge` explicitly labels output as `"AI-generated suggestion (Gemini 2.5 Flash)"` or `"Deterministic fallback summary (not AI)"`.

## Decisions

- [x] **Dark mode, or a written decision not to have one.**
  - what I decided and why: Implemented dark mode via `[data-theme="dark"]` tokens in `public/css/tokens.css` and a persistent header toggle in `public/js/common.js`, defaulting to `prefers-color-scheme: dark` when unset.
  - screenshot: ![Group detail and theme view](screenshots/Ekran%20g%C3%B6r%C3%BCnt%C3%BCs%202026-12-01%20202014.png)

## Evidence

- Token contrast verified programmatically across all 15 light/dark foreground-background pairs (`>= 4.79:1`).
- Captured and linked live browser screenshots in `docs/screenshots/`:
  - ![Screenshot 1](screenshots/Ekran%20g%C3%B6r%C3%BCnt%C3%BCs%202026-12-01%20201858.png)
  - ![Screenshot 2](screenshots/Ekran%20g%C3%B6r%C3%BCnt%C3%BCs%202026-12-01%20201907.png)
  - ![Screenshot 3](screenshots/Ekran%20g%C3%B6r%C3%BCnt%C3%BCs%202026-12-01%20201944.png)
  - ![Screenshot 4](screenshots/Ekran%20g%C3%B6r%C3%BCnt%C3%BCs%202026-12-01%20202014.png)