<div align="center">
  <img src="assets/darklune-logo.png" width="560" alt="DarkLune" />
  <p><strong>A team of AI bots that runs on your own computer.</strong></p>
</div>

DarkLune (this repository is still called NIGHT, its first name) is a personal AI workspace. You talk to one main bot, **Dr. Lune**, by text or voice. It handles the request itself or hands parts of it to specialist bots, follows their work and brings back the result.

It runs on the Claude Code and Codex command-line tools you are already signed in to, so it does not need a separate paid API key. Conversations, memory and files stay in a database on your machine. What you ask is still processed by Claude or Codex.

> **Status:** in active development, with no public release yet. The interface is in Portuguese and English.

## What it does

- **One conversation, many bots.** Dr. Lune splits larger jobs between bots that work in parallel, and settles it when two of them disagree.
- **Bots you can read and edit.** Each one is a `BOT.md` file with its role, its skills, what counts as done and what it must never do. New bots can be created from a description.
- **Memory that learns.** Corrections are kept and applied to later work, and past conversations and files are searchable.
- **Your approval first.** Spending, publishing, sending something out, deleting and installing wait for a yes.
- **Code in isolation.** Coding tasks run in a separate git worktree. One agent writes, the other reviews, and nothing is merged before approval.
- **Routines and boards.** Scheduled jobs, triggers, a task board, documents and usage per bot.
- **Local voice.** Speech recognition and text-to-speech can run on the computer.

## What I built

- **The bot runtime:** a registry that reads each `BOT.md`, one consistent way to run Claude and Codex, and a record of every run.
- **Orchestration:** parallel delegation, messages between bots, limits that stop loops, and jobs that resume after the app is closed.
- **Checks before "done":** a bot has to show what it did, and incomplete work goes back to it.
- **A tool layer over MCP,** so bots can use outside apps, each with its own access.
- **The desktop app:** server, database and bots in one Windows installer, with no need to install Node or PostgreSQL.

## What I improved

- Moved from voice commands that forwarded requests to a full team of bots with its own web interface.
- Removed the local language model, so nothing heavy has to be downloaded just to chat.
- Added an embedded database next to PostgreSQL, which made the one-file installer possible.

## Tech stack

| Part | Technologies |
|---|---|
| Core | TypeScript, Node.js 22 |
| Data | PostgreSQL, or PGlite embedded in the desktop app |
| AI | Claude Code, Codex, Model Context Protocol (MCP) |
| Voice | Python, Kokoro, faster-whisper |
| Browser automation | Playwright |
| Desktop | Electron, electron-builder |
| CI | GitHub Actions, including a real Windows build |

## Run it

You need Node.js 22.13 or newer, pnpm, and Claude Code or Codex signed in.

**Desktop app** (database included):

```bash
git clone https://github.com/JoelSantos-JS/NIGHT.git
cd NIGHT
pnpm install
cd desktop
npm install
npm start
```

**From the terminal** on Windows, with PostgreSQL 18 on port 5433:

```powershell
pnpm install
.\scripts\setup-db.ps1   # creates the database, asks for the postgres password
pnpm seed
pnpm night               # text
pnpm night:servidor      # web interface at http://127.0.0.1:4517
```

For local voice, follow [`services/speech/README.md`](services/speech/README.md) and run `pnpm night:voz`. Use `pnpm test` to run the tests.

## Project layout

| Folder | What is inside |
|---|---|
| `src/bots`, `src/casa` | bot runtime, orchestration, conversations, routines, approvals |
| `src/agents`, `src/workspaces` | Claude and Codex runners, code tasks in worktrees |
| `src/memory` | database access and migrations |
| `src/speech`, `services/speech` | voice |
| `bots`, `skills` | the bots and what they know how to do |
| `desktop`, `deploy` | desktop app and server setup (the server setup is still experimental) |

The detailed docs in `docs/` are in Portuguese.

## Credits

Some skills in `openbot/skills` come from other open-source projects. Their sources and licenses are listed in [`TERCEIROS.md`](openbot/skills/TERCEIROS.md).

---

Built by [Joel Santos](https://github.com/JoelSantos-JS) · [LinkedIn](https://www.linkedin.com/in/joel-santos-js)
