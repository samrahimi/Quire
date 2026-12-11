---
name: quire-novel
description: Plan original novels, generate loglines and beat-based outlines, draft one chapter or a complete manuscript with continuity tracking, review exact passages, apply approved revisions and prepare Markdown with Quire. Use for human-led fiction workflows in Codex or Claude, with or without the Quire desktop app.
---

# Quire novel studio

Keep the author in control of premise, structure and changes. Work on a copy in the author's workspace. Keep original sources intact. Use the task's requested degree of autonomy. Ask only when a consequential choice is missing. Never send material to another provider or publish it without authorization.

## Shared workflow

Use the shared fiction guidance in `fiction.mjs` for every text task, including when writing or editing directly. The provider adapters and exported CLI prompts already include it. Apply it within the requested edit scope and preserve deliberately repeated language.

Read `workflow.mjs` beside this file for the actual base prompts, state schema, chapter protocol, completion logic, and patch checks. Quire's GUI and `cli.mjs` use these same functions. The CLI needs only Node 22+ and its sibling modules. Run `node /path/to/quire-novel/cli.mjs help` for syntax. The examples below use `Q` for that absolute path to `cli.mjs` and a writable project file in the current directory.

```sh
node "$Q" init book.json "Working title" "Pen name"
node "$Q" prompt book.json loglines
node "$Q" ingest book.json loglines reply.json
node "$Q" prompt book.json outline
node "$Q" ingest book.json outline outline.json
node "$Q" prompt book.json write input.json
node "$Q" ingest book.json write chapter.txt input.json
node "$Q" prompt book.json review review-input.json
node "$Q" ingest book.json review suggestions.json review-input.json
node "$Q" markdown book.json > manuscript.md
```

`prompt` renders a task and the relevant project context locally. Perform it yourself and write only the specified reply to the indicated response file. `ingest` validates that response and updates the project. `complete` and `expand` emit suggestions for the author to inspect. Keep the project unchanged between each prompt and ingest. A successful save retains the preceding file in `.prev`. Never run simultaneous writers on a project. To move prose to the desktop app, import the resulting Markdown. To keep all planning data, work on a copy of the Quire JSON and preserve its ID and any referenced JPEGs.

## Creative process

1. Set `genres` and `influences` as arrays of strings. Put the author's prose in `sample`, directions for voice and audience in `style`, and the premise in `idea`. Omit optional material if absent. Draw on broad literary techniques and write fresh language. Avoid promising a premise has never been explored.
2. If the premise is open, run `loglines` and offer the five alternatives. Save the author's choice or revision as `idea`. Skip this stage when the author supplied a premise.
3. Use `outline` for a synopsis through the ending, a full cast with character sheets, and causal narrative beats. Validate each reversal and consequence. Let the author revise the structure. Preserve existing beat IDs when amending a draft. Generating another outline replaces it, so keep the original and reconcile coverage when prose already exists.
4. Set `target` to approximate words per chapter. Supply `{"steering":"..."}` in `input.json` if needed. Generate one complete chapter per request. Let scene logic determine the boundary. Return a heading, the prose, then a line with `%%STATE%%` and JSON containing `summary`, `covered` (completed beat IDs), and `finished`. Track irreversible choices, chronology and unresolved promises. End only when all required beats have landed. For automatic writing, save each valid response before prompting again. Respect steering for the next chapter only. Stop on completion, interruption, repeated lack of progress, or the requested limit.
5. Use `{"chapterNumber":1,"guidance":"..."}` for review. `review` proposes local edits only. For `notes`, attach objects with `id`, `before`, zero-based UTF-16 `start` and `body` to that chapter's `notes`. Restrict each change to its exact selection. For `expand` and `complete` include `prefix`, `before` and `suffix` around the cursor or selection.
6. Present the before/after and reason for each proposal. To amend one, edit just its `after` field in the project. Run `node "$Q" accept book.json 1 EDIT_ID` or `node "$Q" reject book.json 1 EDIT_ID`. Accept only authorized edits. Pass `"auto":true` in review input only if the author requests automatic application. Stale, ambiguous, or overlapping targets need fresh review.
7. Recheck the final text for continuity and resolve any pending author notes. Export Markdown. For publication, confirm byline, rights, title lettering and cover legibility. Use Quire's export screen for EPUB, DOCX or PDF. Keep publication and distribution separate from creating files.

## Optional provider automation

Use `run` in place of `prompt` plus `ingest` when the author wants provider calls. This sends project context to the configured provider. It uses the environment, independently of desktop preferences. With `OPENROUTER_API_KEY` set, the CLI defaults to OpenRouter and `google/gemini-4-neon` for both roles. To choose a different OpenRouter model, set `QUIRE_PROVIDER=openrouter` and supply its full ID through `QUIRE_MODEL`. Set `QUIRE_PROVIDER=abliteration` to use Abliteration.ai for text with `ABLITERATION_API_KEY`. This defaults to `abliterated-model-large-v2` for writing and `abliterated-model-large-flash` for editing. For a generic Chat Completions server, set `QUIRE_PROVIDER=compatible`, `QUIRE_BASE_URL` (including any version prefix), and `QUIRE_MODEL`. Supply `QUIRE_API_KEY` if the server requires authentication. Set `QUIRE_PROVIDER=gemini` to use Gemini directly. Gemini reads `GEMINI_API_KEY` or `GOOGLE_API_KEY`. Override defaults with `QUIRE_PROVIDER`, `QUIRE_MODEL` and `QUIRE_REASONING`. For CLI providers, set both provider and model, and use an existing CLI login. Avoid recursively launching the current agent. Prefer local prompt/ingest in an agent session.

```sh
node "$Q" run book.json outline
node "$Q" run book.json write input.json
node "$Q" run book.json review review-input.json
```

For serial generation set `{"all":true,"limit":20,"steering":"..."}` in the writing input. A single chapter is the default. Ctrl-C stops generation. Completed work is saved after each chapter. Check the last saved chapter and any partial terminal output before resuming.


## Updating a manuscript

Use `story.mjs` for deterministic outline patching and the revision protocols. Use `agent.mjs` for the planning and tool loop. All chapter numbers are one-based. For a local session, read the requested portions, work on a copy, and use the same shape as the objects in `perform`. Keep IDs when revising characters and beats. Trace the change through each chapter, checking consequences and earlier foreshadowing. Use exact, unique, disjoint patches. Recalculate each summary and completed beat list against the new outline. Restore the previous state if any check fails. Regenerate an entire chapter only when explicitly requested.

For authorized provider runs, create a JSON operation such as `{"tool":"revise_outline","target":"character named Eva","direction":"Make her the captain and resolve related contradictions."}` or `{"tool":"rewrite","chapter":2,"direction":"Reduce jargon without losing the reveal."}`. The first operation automatically checks all completed chapters. For preexisting manual edits, use `{"tool":"cascade","direction":"Describe the changes and the intended outcome."}`. Use `continuity` to edit records alone. The additional environment variables `QUIRE_WRITING_MODEL` and `QUIRE_EDITING_MODEL` override model selection by role.

```sh
node "$Q" propose book.json operation.json preview.json
node "$Q" agent book.json "Check the timeline and propose fixes throughout" alternate.json
```

Either command creates a separate proposal. Inspect the changes, show the author the actual differences, and run `node "$Q" approve book.json preview.json` only for the selected proposal. Approval rejects a changed source project. The CLI handles book work. Use the desktop app for covers, file dialogs, reading preferences and exports other than Markdown.

### Deleting chapters

For an explicit request to delete chapters, use the agent tool `delete_chapter` with a one-based `chapter` or a list of `chapters`. Keep deletion separate from other operations. Present the generated question with the exact numbers and titles to the author and wait for a separate affirmative reply. If unclear, cancel. Never supply confirmation yourself. Only after the author confirms, pass their reply as the last argument to `node "$Q" approve book.json preview.json "yes"`. If the project changed, generate a new proposal and ask again.
