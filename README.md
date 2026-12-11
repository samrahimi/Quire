# Quire · AI novel writing studio

Quire is a local-first desktop app for writing and editing fiction with AI. Build a beat outline, steer the next chapter, and review proposed edits passage by passage. When the manuscript is ready, design the cover and export the book.

![Quire manuscript editor showing a highlighted sentence and a proposed revision the author can accept, edit, or reject](docs/images/quire-manuscript-review.png)

## From outline to finished book

- **Plan around story beats.** Start with a premise or generate loglines. Build a synopsis and character sheets, then let chapter boundaries emerge as you draft.
- **Steer a chapter at a time.** Give the writer a direction for the next chapter or let it continue through the arc. Read new prose as it streams. Each completed chapter gets a summary and a record of the beats it covers.
- **Revise across chapters.** Select a line and tell the agent what feels wrong. It can see the passage you're reading, find related scenes, and propose exact edits. Change a character in the outline and review the consequences throughout the draft.
- **Make a reading copy or a publication file.** Upload or generate cover art, then export EPUB for Kindle or Apple Books, PDF, DOCX, or Markdown. You can also read over a local network on your phone and send passage notes back to the desktop.

## Run Quire

To start on macOS, install Node.js 24, npm, and Git, then run these commands.

```sh
git clone https://github.com/samrahimi/Quire.git
cd Quire
npm ci
npm start
```

Try it with a chapter you already have. Open the library, import Markdown or plain text, and highlight a passage to add a note. Reading, writing, manual editing, and export work offline.

For AI assistance, open **Settings** and choose models for writing, editing, and cover artwork independently. Text options include Gemini, OpenRouter, Abliteration.ai, Codex CLI, Claude CLI, and OpenAI-compatible servers. You can point Quire at a local inference server or bring your own provider key. Manuscripts are stored on your computer. Each AI request sends the relevant material to the provider you select.

## Use the writing workflow in Codex or Claude Code

The standalone skill shares the desktop app's prompts, drafting logic, continuity checks, and revision tools. Use it from an agent session to plan a book, draft chapters, or prepare edits for approval. It includes a Node CLI you can run independently of Electron. [Skill and CLI examples](skill/quire-novel/SKILL.md)

## Explore the project

- [User guide](docs/user-guide.md) — provider setup, review modes, cover design, and export options.
- [Engineering guide](AGENTS.md) — architecture, isolated profiles, tests, and macOS packaging.
- [GitHub issues](https://github.com/samrahimi/Quire/issues) — report a bug or describe a writing workflow you'd like Quire to support.

If Quire helps you get a manuscript into shape, a GitHub star helps other writers find it.
