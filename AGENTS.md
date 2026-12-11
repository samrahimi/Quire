# Quire engineering guide

Quire is a local Electron app with a React renderer and a fiction workflow library shared with a standalone CLI. Start with the smallest reproduction that exercises the failing layer. For expected product behavior, see the [user guide](docs/user-guide.md). For working on a novel through Codex or Claude, see the [standalone skill](skill/quire-novel/SKILL.md).

## Run it in a disposable profile

Run commands from the directory containing Quire's `package.json`. From the parent novel workspace, use `cd Quire`. Use Node 24 and npm for desktop development. On a fresh checkout, install the locked dependencies with `npm ci`.

```sh
quire_profile="$(mktemp -d)"
QUIRE_TEST_DIR="$quire_profile" npm start
```

Keep `quire_profile` in the same shell to reopen the same test library. A new temporary directory gives you a blank library. The unpackaged app honors `QUIRE_TEST_DIR`. A plain `npm start` uses the author's regular profile and may focus an already-running instance. Model calls from a manual development session use the configured providers and can incur charges.

`npm start` builds once and starts Electron. After source changes, quit the development instance and run it again. Vite writes the renderer to `dist/`. esbuild bundles the main process to `build/main.cjs` and the build script copies the preload to `build/preload.cjs`. Electron loads the built HTML from disk. Edit source under `src/`, `desktop/`, or `skill/`.

## Run the tests

| What you changed | First check |
| --- | --- |
| Draft parsing, editing, export contents, phone sharing, standalone CLI | `node --test test/workflow.test.mjs` |
| Agent tools, outline cascade, rewrite, stale previews or history anchors | `node --test test/agent.test.mjs` |
| Chapter deletion, human confirmation, undo | `node --test test/deletion.test.mjs` |
| Provider payloads, credentials, streams, image calls | `node --test test/router.test.mjs test/abliteration.test.mjs test/compatible.test.mjs` |
| Settings, IPC, renderer interactions, reload recovery, actual export files | Build and run the Electron smoke test below |

`npm test` runs every `test/*.test.mjs` with Node's built-in runner. To isolate a single behavior, use e.g. `node --test --test-name-pattern='stale approvals' test/agent.test.mjs`. The suites use fabricated model output, local HTTP servers and temporary CLI fixtures. No provider account is needed.

Run the desktop walkthrough from `Quire/` on this Mac.

```sh
npm run build
./node_modules/.bin/electron scripts/smoke.cjs --seed="$(cd .. && pwd)"
```

The seed directory must contain `The Clarity Protocol.md` and `The Clarity Protocol - Cover.jpg`. The walkthrough checks specific passages in that manuscript. A blank project or an arbitrary Markdown file cannot substitute for it. On another checkout, pass the actual fixture directory. The Node suite can run independently of those files.

The smoke harness opens a real Electron window with its own temporary profile, stubs provider responses and system credential storage, and redirects save dialogs into that profile. It prints the directory on startup and `PASS` on success. For a failure, inspect the first assertion, the UI text printed at the end, and `failure.png` in that directory. Earlier screenshots show which screen the walkthrough reached. The `proof.*` files let you inspect the actual exports. Treat those artifacts as manuscript material. The harness exercises UI wiring and persistence. A live provider's model availability and the real macOS Keychain are separate checks.

## Trace a request

| Layer | Entry points and responsibility |
| --- | --- |
| Renderer | [app.jsx](src/app.jsx) calls `window.quire.init()` and mounts the shell. [studio.jsx](src/studio.jsx) owns the current book, save operations, jobs, cancellation, and streaming subscriptions. [workspace.jsx](src/workspace.jsx) holds planning, preferences, cover design, and export screens. |
| Reading and editing | [manuscript.jsx](src/manuscript.jsx) owns the reader, TipTap editor and review panels. [reading.mjs](src/reading.mjs) maps rendered text to Markdown offsets. [history.mjs](src/history.mjs) maps historical changes into today's text and scrolls to them. |
| Agent | [focus.mjs](src/focus.mjs) captures the visible workspace and selected passage. [assistant.jsx](src/assistant.jsx) supplies that snapshot to the planner, stages results, checks for concurrent changes, and applies approved actions. [activity.jsx](src/activity.jsx) displays task progress. |
| Shared workflows | [workflow.mjs](skill/quire-novel/workflow.mjs) defines book and chapter constructors, prompts, draft parsing, patches and checkpoints. [story.mjs](skill/quire-novel/story.mjs) applies book operations and reconciles continuity. [agent.mjs](skill/quire-novel/agent.mjs) defines the tool catalog, planner loop and desktop effect validation. |
| Desktop boundary | [preload.cjs](desktop/preload.cjs) exposes named methods and events as `window.quire`. [main.mjs](desktop/main.mjs) registers IPC handlers, owns local files, resolves credentials, invokes providers, and opens native dialogs. The renderer runs with sandboxing, context isolation, and Node integration disabled. |
| External I/O | [providers.mjs](skill/quire-novel/providers.mjs) implements text streams, CLI subprocesses, and image requests. [publish.mjs](desktop/publish.mjs) builds publication formats. [mobile.mjs](desktop/mobile.mjs) serves the temporary phone reader. |

**When streaming stops after the first paragraph.** Start at `beginWriting` in the renderer controller. It calls `writeSeries`, which builds a prompt and asks the controller to send it. The controller subscribes to `stream` and calls `api.generate` with a request ID. The main process selects the role's provider and relays its events with the same ID. The provider's `onText` supplies the **entire text so far**. Returning just the latest token will make the reader appear to lose earlier paragraphs. The completed response goes through `finishChapter` before commit. To narrow the failure, check the adapter's cumulative output, then the chapter parser, then the Electron stream subscription.

## Book state and persistence

The live Mac profile is `~/Library/Application Support/Quire/`. Develop against a temporary profile. If a bug needs an existing project, use a copy and keep related JPEGs with its JSON. The desktop and CLI both write whole-book snapshots. Concurrent edits to the same live file can overwrite each other.

| Within the profile | Contents |
| --- | --- |
| `Manuscripts/<id>.json` and `.json.prev` | Current book and the preceding on-disk save. Saves write a temporary file and rename it into place. Chapter-level undo snapshots live inside the book. |
| `Manuscripts/<id>.partial` | Interrupted draft with chapter index and streamed prose. Startup offers recovery when the index still matches the next chapter. |
| `Manuscripts/<asset-id>.jpg` | Cover bytes. The book stores asset IDs in `cover` and `covers`. |
| `current` and `preferences.json` | Most recently opened book ID and app-wide model settings. Saved API keys use Electron `safeStorage`. Reader font, chapter selection and scroll position use renderer local storage. |

Use `newBook` and `chapter` as the schema references. Each chapter stores Markdown `text`, `summary`, completed beat IDs in `covered`, pending `edits`, `notes`, and `history`. Keep stable IDs when updating existing outline rows. Tool chapter numbers are **one-based**. The renderer's selected chapter index is **zero-based**. Existing books may lack fields introduced after their creation. Apply defaults when reading those fields and preserve unknown fields on save.

## Keep edits, previews and recovery consistent

- **Direct drafting.** The writing protocol returns a chapter followed by `%%STATE%%` and a JSON continuity record. `writeSeries` forwards progressive prose, validates the completed record, and invokes the caller's commit for each finished chapter. Desktop Write saves each commit before requesting the next chapter. A partial draft can be recovered separately. Agent drafting stages completed chapters for review.
- **Passage edits.** Notes and proposals anchor to source Markdown using `before` and `start`. `locate` verifies the offset, then falls back to a unique exact match. `applyEdits` checks for overlaps, replaces from the end backward, updates later anchors and saves a checkpoint. For a wrong highlight, test repeated phrases and Markdown formatting. Compare the source offsets before changing scroll behavior.
- **Outline changes.** Manual changes use `markOutline` to retain the original outline in `outlineBase` when prose already exists. AI revisions use `mergeOutline` to address specific rows by ID. `performAndSync` reconciles affected prose and chapter records for outline operations. Manual changes already saved to the book survive a discarded continuity proposal.
- **Agent approval.** `runAgent` asks the editing model for named tools and dispatches them against a working book. Reads and searches can feed another planning turn. Book changes return a candidate book. Desktop effects such as export or settings changes are queued. The renderer checks the current book reference before staging and again before acceptance. Approval saves the book, then runs queued effects. An effect can fail after the book save. Chapter deletion has a separate confirmation protocol in [deletion.mjs](skill/quire-novel/deletion.mjs).
- **Standalone use.** [cli.mjs](skill/quire-novel/cli.mjs) invokes the shared workflow directly and reads provider configuration from the environment. `propose` and `agent` write a separate preview. `approve` checks the source file hash. Exercise shared workflow changes through the CLI as well as the GUI when they affect both callers.

## Common changes

**Add a book operation.** Implement the transformation in `story.mjs`, give it an entry in the agent tool catalog, and wire the appropriate UI action to the same logic. For a desktop-only effect, extend `validateEffect` and the approval handler in `assistant.jsx`. New native capabilities need a named preload method and corresponding main-process handler. Exercise approval, discard and a stale source with a small synthetic book.

**Add or change a provider.** Trace the provider ID through `Preferences`, main-process settings and key resolution, `providers.mjs`, agent model validation, and the CLI's provider/model selection. [router.mjs](skill/quire-novel/router.mjs) supplies fresh desktop defaults. Existing profiles load saved settings. [fiction.mjs](skill/quire-novel/fiction.mjs) supplies the shared text instructions. Keep credentials in the main process after entry. The Generic OpenAI-Compatible provider scopes encrypted keys to a role and normalized base URL. Fixture tests cover a changed endpoint, keyless local servers, and image downloads. Use provider-designated summaries and progress events for the activity panel. Only manuscript text belongs in `onText`.

**Debug export.** The renderer chooses a format and variant, the main process reads the selected JPEG and opens the save dialog, and `publish.mjs` renders accepted chapter text. PDF goes through Electron's `printToPDF`. For an EPUB cover bug, inspect both the cover-image manifest item in `EPUB/package.opf` and the reading-order spine. Apple and standard editions include a visible cover page when artwork exists. The Kindle variant embeds the JPEG and omits that page.

## Package a Mac build

Build and verify a candidate on this Apple Silicon Mac with the following commands.

```sh
QUIRE_RELEASE_DIR="$PWD/release/Staging.noindex" npm run package
codesign --verify --deep --strict "release/Staging.noindex/Quire-darwin-arm64/Quire.app"
```

[package.mjs](scripts/package.mjs) creates a fresh staging directory, packages the compiled app and signs the bundle locally. The packager overwrites a matching output directory. The current launchable build on this Mac is `release/Quire-darwin-arm64/Quire.app`. Stage and verify a candidate before replacing that copy for a requested release. Prior builds belong under `release/Archives.noindex/` to avoid duplicate launcher entries. The packaged app uses the normal user profile even when `QUIRE_TEST_DIR` is set.
