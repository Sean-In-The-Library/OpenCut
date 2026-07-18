# OpenCut Director — Review & Recommendations

**Reviewed:** 2026-07-18. Scope: the uncommitted working tree on top of commit `238750c0` — 36 new files (the AI "Director" feature: `apps/web/src/ai/`, `api/agent/`, `api/desktop/`, agent UI components, launch scripts, docs) plus 13 modified files.

## Verdict

This is substantially better work than typical AI-generated code. The two claims that matter most — **"edits are blocked until explicitly approved"** and **"API keys are never persisted"** — were both traced end-to-end and **hold**. The security posture (proposal-only tools, double validation, prompt-injection defenses, hardened endpoints) is genuinely well designed, and the docs in `docs/AI_DIRECTOR.md` are accurate, including their honest admission that repo-wide lint/type gates are red.

That said, there are two urgent repo-health problems, four real functional bugs in the feature, and a set of smaller hardening/polish items. They're ordered by priority below.

**What was verified during this review:**
- All 23 focused tests pass (`agent-schemas`, `editor-timing-safety`, `desktop-session`).
- The focused ESLint run from the docs is clean.
- `tsc --noEmit` reports 13 errors — **all pre-existing** (verified against `HEAD`); none are in the new AI code.
- `next build` **fails** (pre-existing cause, see #2). The desktop launcher works around this by running a dev server.
- The launcher's `Start-Process -WindowStyle Hidden -Redirect*` pattern works on this machine's PowerShell 5.1.
- Key flow traced: settings dialog → in-memory module (`agent-secrets.ts`) → per-request POST body. Nothing touches localStorage/IndexedDB; the persisted zustand store excludes keys.
- Approval flow traced: tools have no `execute` anywhere; the only path to `executeEditorTool` is the Apply button; `sendAutomaticallyWhen` only continues the conversation *after* every proposal has a user decision.
- The default OpenRouter model `moonshotai/kimi-k3` exists in the live catalog. The OpenAI/Anthropic defaults (`gpt-5.6`, `claude-sonnet-4-6` in `apps/web/src/ai/config.ts`) could not be verified without keys — confirm them on first use; both fields are editable so this is low-stakes.

---

## Priority 1 — Repo health (do these first)

### 1. Commit this work
Everything reviewed here is uncommitted (untracked or modified in the working tree). Weeks of work currently exist only as a Dropbox-synced working directory. Create a feature branch (e.g. `director`) and commit — after fixing the line endings below so the commit isn't polluted.

### 2. Fix line endings before committing
`core.autocrlf=true` is set and there is no `.gitattributes`, so every existing file Codex touched was rewritten CRLF. The result: `editor-header.tsx` shows a 521-line diff with ~35 real lines, `header.tsx` 399 with ~5, `theme-toggle.tsx` 82 with ~6, `next.config.ts` 124 with ~18. This will make every future upstream merge painful and makes real changes impossible to see.

Fix: add a `.gitattributes` with `* text=auto eol=lf`, then `git add --renormalize .` before the first commit.

### 3. Fix the broken production build (duplicate Next.js versions)
`next build` fails at `next.config.ts:70` with a `NextConfig` type mismatch. Root cause: the root `package.json` declares `next: ^16.1.3` (resolving to **16.2.4**) while `apps/web/package.json` pins **16.1.3** exactly, so two different `next` copies are installed and `withBotId(nextConfig)` mixes types from both. This predates the Codex work, but it now matters because of #4.

Fix: align the two ranges (pin both to the same version), reinstall, and the build error disappears.

### 4. Stop running the "desktop app" on a dev server
`script/launch-sean-opencut.ps1:191` launches `bun run dev` (i.e. `next dev --turbopack`) as the production desktop experience — hence the 90-second startup deadline, on-demand compilation of every route, and higher memory use. `output: "standalone"` is already configured in `next.config.ts`. Once #3 is fixed, build once (`next build`) and have the launcher run the standalone server (`node .next/standalone/...` or `next start`). Startup should drop to a few seconds. Also note `npx -y bun@1.2.18` may hit the network on cold start; consider installing bun once rather than resolving it through npx at every launch.

---

## Priority 2 — Real bugs in the Director feature

### 5. Chat permanently breaks after 60 messages, with a misleading error
`apps/web/src/ai/agent-request.ts:14` caps `messages` at `.max(60)`, but the client (`agent-panel.tsx`) never trims history and sends everything. After ~30 exchanges every send — including the error box's "Try again" — returns a 400 whose message blames "the provider, model, key, or editor context". The only recovery is the Clear button, and nothing tells the user that.

Fix: trim the transcript client-side before sending (e.g. keep the last N messages), and/or return a distinct server error ("Conversation too long — clear the chat") for the `.max(60)` failure.

### 6. Approval buttons are hidden inside a collapsed proposal card
`editor-tool-card.tsx:114` uses `defaultOpen={canDecide || part.state === "output-error"}` on an uncontrolled Collapsible. Tool parts mount while arguments are still streaming (`input-streaming`), so `defaultOpen` is false at mount and never re-evaluates when the proposal becomes decidable. With normal streaming, the card renders collapsed showing only an "Awaiting approval" badge — Apply/Skip are invisible until the user happens to click the header, and the behavior varies with network chunk timing.

Fix: make the Collapsible controlled and open it when the part transitions to `input-available` or `output-error`.

### 7. `add_text_overlay` can report success when nothing was inserted
`apps/web/src/ai/editor-tool-executor.ts:299` identifies the inserted element by reading `editor.selection.getSelectedElements()[0]` after `insertElement`. But `InsertElementCommand.execute` returns `undefined` on placement failure *without throwing*, leaving the previous selection intact. With a clip already selected (which the default "Selection only" scope encourages), a failed insert produces `ok: true` with the *pre-selected clip's ID* in `affectedElementIds`, a success toast, and a model that believes the overlay exists.

Fix: have the insert path return the created element ID (or verify the reported element is actually a new text element on a text track) and fail loudly otherwise.

### 8. Float equality in the main-track zero-start check
`apps/web/src/ai/editor-timing-safety.ts:113` uses `Math.min(...starts) !== 0`. Accumulated float drift in computed spans could reject (or wrongly accept) a valid plan. Use an epsilon comparison consistent with how the rest of the timeline code compares times.

### 9. Post-approval auto-continuation bypasses the connection check
`agent-panel.tsx:156`: after tool decisions, `sendAutomaticallyWhen` fires a follow-up request without the key/model validation done in `submitPrompt`. If the key was cleared between proposal and Apply, the edit still applies (fine) but the follow-up posts an empty key and surfaces the generic 400 instead of "Connect Director first". Route the auto-send through the same guard.

---

## Priority 3 — Security hardening (posture is good; tighten these)

What's already solid and worth keeping exactly as-is: proposal-only tools with no `execute`; re-validation of every proposal against live editor state at apply time (stale IDs, overlaps, frame-safe durations, main-track invariant); all mutations through the undoable command layer; session-only in-memory keys; strict-schema request validation; same-origin + content-type + body-size + rate + concurrency limits on `/api/agent`; the snapshot-is-untrusted-data system prompt; disabled raw HTML/Mermaid and the `/editor` image CSP against exfiltration via rendered markdown; and the token-gated, loopback-only, timing-safe desktop quit boundary.

Tighten:

- **`/api/desktop/status` hands the session token to weak contexts.** `hasSafeFetchSite` accepts `sec-fetch-site: none` (address-bar navigation) and a missing header (any non-browser local process), and the GET returns `sessionToken` (`status/route.ts:28`). Worst case is only a graceful quit-with-save, but there's no reason to expose it this broadly — require `sec-fetch-site: same-origin` plus an Origin match for the token-bearing response.
- **All three plaintext keys sit in React state of an always-mounted dialog.** `agent-panel.tsx:106` mirrors the whole key record into state and passes it to `AgentSettingsDialog` even when closed, so every key is readable in React DevTools at any time. Keep key values inside the dialog while it's open and expose only per-provider "connected" booleans outside. Also prefer `autoComplete="new-password"` over `"off"` on the key inputs (`agent-settings-dialog.tsx:179`) — browsers often ignore `off`.
- **The repo-start path binds all interfaces.** The launcher passes `--hostname 127.0.0.1`, but the documented fallback `bun run dev:web` uses Next's default binding, exposing `/api/agent` (an unauthenticated relay to three providers) to the LAN. Add `-H 127.0.0.1` to the `dev` script, or document the difference.
- **If this is ever hosted for real:** the rate limiter keys on the spoofable `x-forwarded-for` and lives in per-process memory, and `/api/agent` has no auth. Fine for a single-user loopback app (and the docs say so), but any multi-user deployment needs a real identity check and platform-level rate limiting (`@upstash/ratelimit` is already a dependency from upstream).
- **Minor schema gap:** `editor-context-schema.ts:30` — the per-element `params` record has no cap on key *count* (values and key length are capped). The client only ever sends ~18 allowlisted keys, but the server schema should cap it too.

---

## Priority 4 — Polish and consistency

- **Metadata is inconsistent for a private build:** `metadata.ts` retitles the app but `openGraph`/`twitter` still say OpenCut, and `robots: index: true` remains. If this stays private, set noindex and finish (or revert) the rebrand.
- **`withBotId` still wraps the config** (`next.config.ts:70`) while `BotIdClient` was removed from `layout.tsx`. Inert today, but if upstream later adds `checkBotId` routes, protection silently no-ops. Remove the wrapper or restore the client.
- **Skip detection is a cross-file magic string:** `editor-tool-card.tsx:55` matches the literal produced at `agent-panel.tsx:213` ("Sean skipped this proposed edit."). Drift makes skips render as failures. Share a constant or add a structured `skipped` flag to the tool result.
- **`prompt-input.tsx:601`:** `onError` is invoked inside a `setItems` state updater — a render-phase side effect that double-fires toasts in StrictMode dev (reachable by pasting a file into the Director prompt). Move the callback out of the updater.
- **Latent bugs in unused shared component:** `message.tsx:207-219` (`MessageBranch`) has stale-branch-content and duplicate-key issues. It ships unused — fix or drop it.
- **Panel renders on every playback tick, even closed:** `agent-panel.tsx:111-119` subscribes broadly via `useEditor`, and the closed panel stays mounted (`w-0`). Narrow the subscriptions, memoize `AgentMessage`, or unmount when closed.
- **Quit dialog can hang at "Saving…":** `desktop-quit-button.tsx:88` — if `window.close()` is blocked after the server already shut down, the dialog never resolves. Add a fallback message ("You can close this window now").
- **`src/lib/utils.ts`** is a one-line `cn` re-export of `@/utils/ui`, creating two import paths for the same util (the shadcn-style components expect `@/lib/utils`). Acceptable, but consider pointing the new components at `@/utils/ui` and deleting the shim.
- **Forced dark theme leaves dead UI:** `layout.tsx` forces dark and `theme-toggle.tsx` now returns `null`, but `header.tsx` still renders `<ThemeToggle />` in two places. Harmless; remove the dead renders or keep light mode.
- **Pre-existing baseline:** 12 legacy type errors (keybindings persistence, storage migrations, stickers, two test files) plus the config error from #3. The docs correctly scope the feature checks around them, but the baseline should eventually be fixed so `tsc`/`next build` can be the gate. Until then, consider a `check:director` script that runs exactly the three test files + focused lint, so the green path is one command.
- **Cosmetic:** the persisted store is named `sean-opencut-director-v2` with `version: 1` (`agent-store.ts:41-42`) — confusing on the next migration.

---

## Suggested order of work

1. `.gitattributes` + renormalize + commit to a branch (#1, #2) — protects everything else.
2. Align Next versions, verify `next build`, switch the launcher to the prebuilt server (#3, #4).
3. Fix the four functional bugs (#5–#7 especially; #5 and #6 will bite in normal daily use).
4. Hardening items (#Priority 3) as a batch — each is small.
5. Polish list opportunistically.
