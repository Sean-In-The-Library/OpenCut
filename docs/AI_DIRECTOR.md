# Sean // OpenCut Director

Director is the agent-assisted editing layer in this OpenCut branch. It is built
for a human-in-the-loop workflow: the agent can inspect a bounded snapshot of
the active edit and propose changes, but it cannot mutate the timeline until the
editor presses **Apply** on the specific proposal.

## Start it

### Sean's Windows desktop launcher

The installed **Sean - OpenCut Director** desktop icon is the normal way to
start this build. Double-click it; a hidden loopback server starts and the
projects screen opens in a dedicated Microsoft Edge app window. There is no
terminal to manage and no need to open the repository.

Use **Quit** in the projects screen, editor header, or site header when finished.
In the editor, OpenCut first flushes the active project to local storage. The
launcher then closes the dedicated app window and the exact local server
process tree it started. Closing the app window with its normal window control
also stops the server.

To recreate the icon after moving the repository or on another Windows machine,
run this once from the repository root:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\script\install-sean-opencut-shortcut.ps1
```

The installer restores the locked dependencies, creates a production build,
and then creates or replaces the shortcut. It requires Node.js and may need
network access the first time it restores Bun and the project dependencies.
The shortcut runs the generated standalone Next.js server; it does not run the
development server and does not resolve Bun from the network at startup.

After pulling source changes, rebuild the standalone server before the next
launch:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\script\build-sean-opencut.ps1
```

The launcher uses the stable address `http://127.0.0.1:3210` and a dedicated
Edge profile under `%LOCALAPPDATA%\SeanOpenCut\EdgeProfile`. The stable address
and profile are intentional: browser-local projects and safe Director settings
remain available across launches without touching the normal Edge profile.
Startup logs are retained under `%LOCALAPPDATA%\SeanOpenCut\logs` for diagnosis.

This build and shortcut are Windows-specific. On macOS or Linux, use the
development-only repository fallback below until equivalent production
launchers are added.

### Development-only repository fallback

For active development, run from the repository root:

```powershell
npx -y bun@1.2.18 install
npx -y bun@1.2.18 run dev:web:desktop
```

Open a project and use the **Director** button in the editor header. The panel is
open by default on first use. The desktop development script binds only to
`127.0.0.1`; the regular `dev:web` command retains Next.js's cross-platform host
behavior for containers and remote development. Do not use either development
server as the normal desktop experience.

## Provider setup

Open Director settings and configure any of:

- OpenAI — the model field is editable and defaults to `gpt-5.6`.
- Anthropic — the model field is editable and defaults to
  `claude-sonnet-4-6`.
- OpenRouter — the model field is editable and defaults to
  `moonshotai/kimi-k3`. Director also loads OpenRouter's current catalog of
  tool-capable models, so another routed model can be selected or typed
  directly.

API keys are intentionally session-only. They are held in JavaScript memory,
are excluded from the persisted settings store, and disappear on page reload.
There is no "remember key" option. No provider key belongs in `.env`, a project
file, browser local storage, chat history, or source control.

The active key is transmitted through `POST /api/agent` for each request, so
the OpenCut server, reverse proxy, and hosting operator are part of the key
trust boundary. For sensitive work, use a trusted self-host and disable request
body capture in proxy, APM, and observability tooling.

## What the agent receives

Director rebuilds its editor snapshot immediately before each provider request.
The privacy-preserving default is **Selection only**; the editor can explicitly
switch to the full active scene. The eye button beside the scope selector shows
the exact JSON snapshot that would be sent and can copy it for inspection.
The snapshot contains:

- project name, canvas dimensions, and frame rate;
- current playhead time and total duration;
- track and element IDs, names, types, timing, selection state, and a bounded
  allowlist of editable parameters;
- bookmark metadata;
- media metadata such as filename, type, dimensions, duration, and frame rate;
- active OpenCut diagnostics.

The snapshot never includes `File` objects, blob URLs, thumbnails, raw video or
audio bytes, or project thumbnails. Filenames, text overlays, notes, and other
project strings are explicitly labeled as untrusted data in the system prompt
to reduce prompt-injection risk.

Assistant Markdown is also treated as untrusted UI. Director disables raw HTML
and Mermaid rendering, turns model-generated images into inert labels, and the
editor route applies a restrictive image Content Security Policy so a prompt
injection cannot trigger an automatic external image request.

### Sensitive material

Chat and the selected timeline metadata are sent to the chosen provider. That
metadata can still contain names, captions, bookmark notes, filenames, or other
sensitive information even though media bytes remain local. Use **Selection
only** to minimize disclosure, and do not send privileged, client, student, or
other regulated data unless the provider account and retention terms are
appropriate. OpenRouter requests can be routed to the selected model's upstream
provider, so its routing and data policies also matter.

## Supported edit proposals

Director exposes a fixed tool set:

- add a text overlay;
- atomically update text, transforms, opacity, visibility, audio level, mute
  state, playback rate, and safe right-edge duration on known elements;
- delete known timeline elements;
- split known timeline elements at an exact project time;
- move known elements in time or to a compatible track;
- change the canvas to landscape, portrait, square, or bounded custom
  dimensions;
- seek the playhead or select elements for inspection.

Element and track IDs must already exist in the current snapshot. Tool inputs
are runtime-validated in the browser immediately before execution. Mutating
tools call OpenCut's existing command managers, so an accepted proposal appears
in the normal Undo history. Related element updates are submitted as one atomic
command where the current editor API supports it.

Timing proposals are checked before mutation against stationary clips, other
proposed spans, source-media limits, frame alignment, and the main-track
zero-start rule. Start-time changes use the dedicated move tool; duration and
playback-rate changes must be proposed separately. Navigation validates every
selection ID and seek bound before moving the editor.

## Review protocol

1. The model streams analysis or an edit proposal.
2. A proposal card shows a human summary and the exact structured parameters.
3. **Apply** validates the proposal against the current editor state and runs
   it through OpenCut's command layer.
4. **Skip** records that the editor declined the proposal.
5. Only after every pending proposal has a result does the model receive a
   follow-up turn. It cannot truthfully claim success before that result.

Deletion is visually distinguished, but every mutation requires the same
explicit approval.

## Server boundary

`POST /api/agent` is the only provider gateway. It:

- accepts only the three named providers and fixed provider SDK endpoints;
- validates provider, model, key, messages, context, and tool history at
  runtime;
- requires exact same-origin JSON requests and rejects uploaded file parts;
- incrementally rejects bodies over 1 MB instead of buffering an unbounded
  request;
- applies a per-process request rate limit, two-request concurrency limit, and
  90-second provider timeout (production deployments should enforce matching
  limits at the reverse proxy or edge);
- suppresses the AI SDK's default provider-error logging, which can otherwise
  include prompt and request-body values;
- sends `no-store` and `nosniff` response headers;
- returns sanitized authentication, model, and rate-limit errors;
- caps the model response and tool loop.

`GET /api/agent/models` contacts only OpenRouter's fixed public models endpoint.
It receives no API key and returns a reduced, validated catalog.

### Public-host limitations

This branch is designed for one trusted user on a loopback host. It is not ready
to expose directly to the public internet. `/api/agent` has no user identity
boundary, its rate and concurrency limits are in-process, and client IP handling
is not a trusted abuse-control boundary by itself. A public or multi-user host
must add authentication and authorization, TLS, trusted-proxy configuration,
shared rate limiting, tenant isolation, request-log and secret-redaction policy,
and platform-level request-size and timeout enforcement. Desktop Quit remains a
launcher-only loopback feature and must not be enabled on a hosted deployment.

### Desktop shutdown boundary

Desktop Quit exists only when OpenCut was started by the Windows launcher. The
server binds to `127.0.0.1`, while the launcher creates a random 256-bit session
token and random shutdown signal path in the operating-system temp directory.
Both values live only in the launched process environment.

`POST /api/desktop/quit` requires an exact same-origin browser request, a safe
Fetch Metadata value, the complete session token, a loopback hostname, and the
validated temporary signal path. A normal hosted OpenCut session does not
render the Quit control, and another website cannot use this endpoint to stop
the app. The launcher stops only its server descendants and Edge processes
using OpenCut's dedicated profile; it does not terminate the user's normal Edge
windows.

## Verification

Run the complete focused Director gate from the repository root:

```powershell
npx -y bun@1.2.18 run check:director
```

That one command runs the focused security/schema regression tests and the
focused AI/editor ESLint scope.

The preserved pre-rewrite editor currently has unrelated legacy lint and type
errors outside this feature. Treat the focused checks above as feature checks;
do not claim the repository-wide gates are green until that baseline is fixed.

## Extending Director

Keep new actions inside the same protocol:

1. define a bounded Zod input schema and output schema in
   `src/ai/editor-tools.ts`;
2. add a tool without a server-side `execute` function;
3. validate again and execute through an existing undoable editor manager in
   `src/ai/editor-tool-executor.ts`;
4. add a readable proposal title and summary;
5. add focused valid, invalid, stale-ID, and boundary tests.

Do not add an arbitrary provider base URL, browser-persisted credentials,
silent tool execution, or direct timeline state mutation.
