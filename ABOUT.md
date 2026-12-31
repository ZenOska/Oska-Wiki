# About OSKA Wiki

**OSKA Wiki** (`ZenOska/info-website`) serves as a single, calm, searchable, self-hosted knowledge hub for **OSKA Projects**, **eOzkahq Projects**, and **Independent Projects**.

## Purpose

Provide an engineering wiki, **Research Paper** archive, portfolio, handoff system, progress tracker, demonstration directory, conversation-intelligence archive, and knowledge graph so any authorized team member can immediately see what exists, what state it is in, where work stopped, and what happens next.

## Core Principles

- **No invented facts:** Unknown or unreviewed metadata is marked `Not yet documented`, `Unknown`, or `Needs verification`.
- **Honest evidence labeling:** Every claim is marked `Verified`, `Conversation-derived`, `Conflicting`, `Stale`, or `Needs verification`.
- **Git-first portability:** Documentation, schemas, relationships, and ADRs live as reviewable plain-text files in Git.
- **Human context over automation:** Imported GitHub snapshots never overwrite manually pinned fields (`manualOverrides`).
- **Accessibility & privacy by construction:** WCAG 2.2 AA target with table alternatives for every visual graph, non-color status badges, and build-time visibility filtering (`BUILD_VISIBILITY=public` omits private repos, lazy JSON files, and private edges).

## Category Structure

1. **OSKA Projects (Pinned):** 10 projects whose name contains `Oska` or `OSKA` (case-insensitive).
2. **eOzkahq Projects:** 8 projects including `CodeAtlas` (originating in `Inkesk-Dozing`) and `eOzkahq/DevBuildz` (excluding the separate `devbuildz` catalog).
3. **Independent Projects:** 9 remaining explicitly listed projects.
4. **Candidate Projects for Approval (`/research/candidates/`):** Staged discoveries from accessible conversations, GitHub org/repo references, and 2-level `Extras/` folder scans (`44` unlisted top-level + `67` unlisted nested directories). Nothing enters the three main categories without explicit approval.

## Architecture (Lazy Per-Project JSON Split)

- **Core Index (`src/data/generated/ide-bundle.json`):** Lightweight index containing project summaries, counts, completeness scores, relationships, candidates, `Extras/` discovery, RBAC metadata, and audit counters for fast initial page loads.
- **Lazy Project Dossiers (`public/data/projects/<id>.json`):** Fetched on demand with an in-memory cache when opening a project tab. Contains rendered GFM `*.md` docs, README, full session timelines, artifacts, decisions, milestones, bugs, TODOs, Mermaid architecture diagrams, and curated `Vibhu-Oska` model metrics.
- **Public Build Safety:** `build-ide-bundle.mjs` cleans `public/data/projects/` on every build and writes lazy JSON only for `public` repositories when `BUILD_VISIBILITY=public`.

## Full-Archive Research Coverage (2026-12-31)

- **Conversations scanned:** `515 / 517` unique IDs across `antigravity`, `antigravity-ide`, `antigravity-backup`, `conversation_summaries.db` (`conversations_fts`), and `recovered_chat_history.md` (`296.38 MB` read, `149,470` lines parsed, `5,320` user messages, `13,319` assistant messages, `1,037` Markdown artifacts = `4.99 MB`, date span `2026-05-20 → 2026-12-31`).
- **Exclusions & limitations:** Current conversation and its child browser subagent excluded to prevent self-echo; `2` unique conversation IDs have zero accessible text body; `5` local `Extras/` paths denied access (`Extras/.agents`, `Extras/.notes`, and 3 subfolders inside `Extras/.project-study/`).
- **Repository documentation:** `1,593` `*.md`/`*.mdx` files indexed across all 27 mapped repos (`15` uncapped local clones + `12` recursive GitHub API trees).

## Workspace & Interaction Model

OSKA Wiki uses a Chrome-style tabbed Documentation IDE layout:

- **Top bar:** Official Concept A (`Open Book O`) brand logo, global `Ctrl+K` search/command palette, GitHub icon link, theme toggle, and right-panel toggle.
- **Chrome-style tab bar:** Collapsible colored tab groups, middle-click close (autoscroll suppressed), right-click context menu (`Pin/Unpin`, `Reload`, `Add to group`, `New group…`, `Remove from group`, `Close`, `Close others`, `Close to right`, `Reopen closed` / `Ctrl+Shift+T`), drag-and-drop reorder across tabs/groups, zero duplicate project tabs, and auto-saved `localStorage` persistence with JSON Export/Import in **Connectors**.
- **Left sidebar:** Collapsible category trees with drag-and-drop reordering within and across categories (`OSKA Projects`, `eOzkahq Projects`, `Independent`).
- **Right contextual panel:** **Sections** on top and **Project Metadata** below (zero duplicated metadata grid inside the Overview body).

## RBAC Accounts

- `inkesk` (`superadmin`) — full access.
- `harsh`, `kushagra`, `anveshna`, `vanshika` (`team`) — equal team-member access.
- Zero hardcoded passwords; run `pnpm rbac:bootstrap` for local salted `scrypt` setup (stored outside Git in `data/auth-runtime/`).
