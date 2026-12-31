# OSKA Wiki (`ZenOska/Oska-Wiki`)

> **Live Deployment:** [https://oska-wiki.vercel.app/feed/](https://oska-wiki.vercel.app/feed/)
>
> A calm, self-hosted, Git-first engineering knowledge hub, **62-project portfolio**, **live GitHub PR/issue tracker**, **research paper archive**, **Tasks hub**, **Resources Library**, **Pages / Notes** workspace, and **Knowledge Graph** — built on **Astro 5 + TypeScript + zero-dependency Node 22**.

---

## Core Functionality

| Area | Route | What It Does |
| :--- | :--- | :--- |
| **Live GitHub Feed & RBAC PR/Issue Tracker** | `/`, `/feed/` | Default landing tab. Aggregates live events (`Inkesk-Dozing`, `ZenOska`, `eOzkahq`, `Omu-sora`, `Decidenso`) + repo snapshots into KPIs, a 12-week SVG heatmap, velocity bars, and expandable per-repo stacked cards (`Stacked` / `By Repo` / `Flat`). Includes segmented tracker views **`Stream \| By Project \| By Member \| Needs Review`** powered by batched GraphQL (`54/55` active repos, human vs. bot review separation, `stale >= 7d` badges, and `AUTH_REQUIRED` visibility gating). |
| **62-Project Catalog & Lazy Dossiers** | `/home/`, `/projects/<id>/` | Unified portfolio across **Core (10)**, **Anex (8)**, **eOzkahq Projects (17)**, **Omu-Sora (5)**, and **Independent (22)** (`profileO` pinned). Lightweight core index (`~238 KB`) keeps HTML fast while full GFM `*.md` docs, README, architecture Mermaid diagrams, decisions, bugs, session timelines, and Handoff / What's Left load lazily from `/data/projects/<id>.json`. |
| **Research Papers & Inline PDF Viewer** | `/projects/<id>/paper/` | Publication-grade **A4 IEEE/arXiv print/PDF layout** (light serif styling regardless of dark theme, ruled Abstract, booktabs tables, black-on-white Mermaid diagrams), **`.pdf` / `.md` / `.txt` upload** (`papers/<id>/`, 25 MB limit, secret-redacted text extraction), same-origin **inline PDF viewer**, Download, and `.md` export. |
| **Resources Library v2** | `/resources/` | Editable top-level **Categories** (`Skills`, `Research Papers & Refs`, `Tools & Repos`, `Specs & Guides`, `Datasets & Media`), custom groups, academic citation metadata (`authors`, `year`, `venue`, 4 seeded foundational AI papers), copyable usage commands, `#usage-tags`, flat List default, one-click **`Import GitHub Stars`**, and bidirectional cross-links to Projects, Pages / Notes, and related Resources. |
| **Pages / Notes v2** | `/pages/` | Notion-style Markdown note-taking with a lazy-loaded **`@milkdown/crepe`** (MIT) slash-command block editor (`0 KB` cost on `/feed`), **Groups/Folders**, **Topics**, multi-entity links (projects, resources, other notes), automatic **Backlinks**, and Syna-inspired read-only **Lock / Unlock** protection — saving secret-redacted Markdown under `src/data/pages/<id>.md`. |
| **Tasks Hub & Quick Drawer** | `/tasks/`, `/projects/<id>/tasks/` | Google Tasks-style hub with **Smart Focus** (`All Open`, `Starred`, `Today & Overdue`), **List / Kanban Board** toggle, 1-level subtasks, due dates, priority, drag reorder, project-pinned **`Project Tasks`** Overview card, Gmail-style top-bar **Quick Tasks** drawer scoped to your active project, and 1-click **Promote to GitHub Issue**. |
| **Knowledge Graph** | `/graph/` | Interactive node-link canvas of typed cross-project relationships (`depends-on`, `implements`, `related-to`, `uses`, `replaces`, `blocked-by`, `demonstrates`, `documented-by`) paired with an accessible, filterable table mirror (WCAG 2.2 AA). |
| **Self-Editable Sidebar Taxonomy** | Sidebar + **Manage Groups** | Create, rename, reorder, and delete sidebar groups/headers, drag-and-drop projects across groups, pin favorites, and hide/restore entries with Undo toasts — persisted to `src/data/taxonomy.json` (`/api/taxonomy`). |
| **Connectors & GitHub Live Edit Auth** | `/connectors/` | Manage repo/docs/OIDC connectors, Export/Import universal workspace JSON, and connect a **session-only GitHub PAT** (`sessionStorage`) for live metadata Edit-PRs and OSS Triage issue creation. |
| **RBAC & Superadmin Masked PAT Directory** | `/operations/`, `/feed/` → `By Member` → `inkesk` | Salted `scrypt` RBAC (`inkesk` superadmin + `harsh`, `kushagra`, `anveshna`, `vanshika` equal team members), shared handle aliasing (`harsh` → `@Inkesk-Dozing`, `aliasOf: "inkesk"`), forced first-login reset, user disablement, audit log, and **Superadmin-only masked PAT directory** (`GET /api/admin/team-overview`, `POST/DELETE /api/github/pat/verify` — stores `••••last4` metadata only, never raw tokens). |

---

## Methodology & Workflow

1. **Read-Only Discovery with Provenance:**
   - Scripts under `scripts/` (`import-github.mjs`, `scan-all-archives.mjs`, `scan-all-repos-docs.mjs`, `scan-extras-deep.mjs`) inspect authorized GitHub repos, `/docs` trees, `Extras/` folders, and accessible Antigravity transcripts without mutating upstream repos.
   - Missing facts are marked honestly as `Unknown`, `Not yet documented`, or `Needs verification`. Unlisted discoveries go to **`/research/candidates/`** for approval before entering main categories.
2. **Human Context Over Automation (`manualOverrides`):**
   - Editing metadata in the UI or via `PUT /api/projects/:id` records touched fields in `manualOverrides[]`. Subsequent imports skip overridden fields so human edits are never clobbered.
3. **Git-First, Zero-Database Persistence:**
   - Structured data lives as reviewable atomic JSON and redacted Markdown (`src/data/taxonomy.json`, `src/data/resources.json`, `src/data/tasks.json`, `src/data/pages/*.md`, `src/data/projects/*.json`).
   - Runtime credentials, sessions, audit logs, and masked PAT metadata stay strictly outside Git inside `data/auth-runtime/` (`mode: 0o600`).
4. **Governance & Automation Standard:**
   - **Private repos (`ZenOska/Oska-Wiki`):** Follow the OSS Issue, PR & Review Automation standard (CodeAtlas `type:*`/`priority:*`/`area:*`/`phase:*` labels, phase milestones, Conventional Commit PR titles, full Edge + DeepLense templates).
   - **Public repos:** Additionally enforce AgentScan (`@unveil/identity`) guardrails (`>= 2–5 min` between PRs, `>= 5 min` between issue comments and PRs, `>= 3h` rest gap per 24h window). See [`.github/TRIAGE-AND-AGENTSCAN.md`](.github/TRIAGE-AND-AGENTSCAN.md).

---

## Keyboard Shortcuts & Mouse Controls

| Shortcut / Input | Action |
| :--- | :--- |
| **`Ctrl+K` / `Cmd+K`** | Open or close the fuzzy **Command Palette** (jump to projects, views, or actions). |
| **`Ctrl+Shift+T` / `Cmd+Shift+T`** | **Reopen** the last closed workspace tab. |
| **`Ctrl+S` / `Cmd+S`** *(in `Pages / Notes`)* | Save the active Markdown page immediately to disk (`src/data/pages/<id>.md`). |
| **`Escape`** | Close active custom select popover, context menu, Quick Tasks drawer, Command Palette, or modal. |
| **`ArrowUp` / `ArrowDown` / `Home` / `End` / `Enter` / `Tab`** | Navigate options inside the Command Palette and custom floating popover selects. |
| **`Enter` / `Space`** | Expand/collapse stacked repo cards, `By Project` tracker rows, and select `By Member` rows. |
| **`Alt+ArrowLeft` / `Alt+ArrowRight`** | Reorder tabs in the workspace dock controller. |
| **Middle-click on tab** | Close an unpinned tab (autoscroll suppressed). |
| **Right-click on tab** | Open context menu (`Pin/Unpin`, `Reload`, `Add to group`, `New group…`, `Remove from group`, `Close`, `Close others`, `Close to right`, `Reopen closed`). |
| **Drag & Drop** | Reorder tabs/groups in the top tab bar; reorder or move projects between groups in the left sidebar. |

---

## User Guide

### 1. Daily Triage in `/feed`
- Open **`http://127.0.0.1:4321/`** (lands directly on **`/feed/`**).
- Switch between:
  - **`Stream`** — 12-week heatmap, velocity bars, and expandable per-repo stacks (`Stacked` / `By Repo` / `Flat`).
  - **`By Project`** — open/unmerged, unreviewed, reviewed, merged PRs, and open issues per repository; click any row to inspect inline PR/issue items.
  - **`By Member`** — live counts per RBAC member (`inkesk`, `kushagra`, `harsh` [alias of `inkesk`], `anveshna`, `vanshika`), `Mine` shortcut when signed in, toggleable external contributors, and **Team RBAC & PAT Directory** inside **`inkesk`** (Superadmin).
  - **`Needs Review`** — open, non-draft PRs with **zero human peer reviews** (bot comments like Copilot/Dependabot are shown separately and do not clear this queue).
- Click **Refresh** to run a live GitHub sync (`POST /api/feed/refresh`).

### 2. Browsing, Pinning & Organizing Projects
- Click any project in the sidebar (or press **`Ctrl+K`**) to open it as a dedicated tab (re-clicking focuses the existing tab instead of duplicating).
- Use **Sections** (top-right) to navigate `Overview`, `Tasks`, `Research Paper`, `Documentation`, `Architecture`, `Research & Chats`, `Demonstrations`, `Decisions`, `Development`, `Operations`, `Handoff / What's Left`, `Changelog`, and `Related Projects`.
- Drag projects up/down or across groups in the left sidebar, or open **Manage Groups** to add/rename/delete headers and restore hidden entries.
- Click the **Pin** action on any project to keep it inside the top **Pinned** section.

### 3. Research Papers & Inline PDF Viewer
- Open any project → **`Research Paper`** (`/projects/<id>/paper/`).
- Click **Print / Save PDF** for a clean white A4 IEEE/arXiv print layout (even while using dark theme), or **Export `.md`**.
- Click **Upload Paper** to attach a `.pdf`, `.md`, `.markdown`, or `.txt` file (`<= 25 MB`) under `papers/<project-id>/` and preview PDFs inline via `/papers/<project-id>/<file>`.

### 4. Tasks & Quick Drawer
- Click the top-bar **Quick Tasks** button from any project to view/add tasks scoped to that project, check off items, or star priorities.
- Open **`/tasks/`** for the full List/Kanban hub, Smart Focus filters, custom lists, 1-level subtasks, due dates, and **Promote to GitHub Issue**.

### 5. Pages / Notes (`@milkdown/crepe`)
- Open **`/pages/`**, create or select a note, type `/` for slash commands (headings, checklists, tables, code blocks), assign a **Group**, **Topics**, and linked Projects/Resources/Notes.
- Toggle **Lock / Unlock** on finalized notes to keep them read-only. Automatic **Backlinks** appear in the footer of every referenced note. Press **`Ctrl+S`** to save immediately (also debounced autosave).

### 6. Resources Library v2
- Open **`/resources/`** to filter by top-level **Category** (`Skills`, `Research Papers & Refs`, `Tools & Repos`, `Specs & Guides`, `Datasets & Media`), group, `#usage-tag`, or search query.
- Click **Add Resource** / **Categories** / **Groups** to curate entries, attach paper citations (`authors`, `year`, `venue`), link directly to Projects/Notes/Resources, or run **Import GitHub Stars**.

### 7. RBAC Accounts & Connecting a GitHub PAT
- **Bootstrap once** (never committed to Git):
  ```bash
  pnpm rbac:bootstrap
  ```
  Generates salted `scrypt` hashes for `inkesk` (`superadmin`) and `harsh`, `kushagra`, `anveshna`, `vanshika` (`team`). Temporary passwords are printed once and must be rotated on first login (>= 12 chars).
- **Connect a GitHub PAT** (optional): open **`/connectors/`**, paste a fine-grained PAT scoped to `ZenOska/Oska-Wiki` (stored only in browser `sessionStorage`), and click **Connect GitHub**. OSKA Wiki calls `POST /api/github/pat/verify` to record **masked metadata only** (`••••last4`, token type, GitHub login, scopes, expiry, rate limit) visible exclusively to `inkesk` inside `/operations/` and **`By Member` → `inkesk`**. Click **Disconnect** to clear both `sessionStorage` and masked metadata.

---

## Project Categories (62 Unified Projects)

| Group / Header | Count | Highlights |
| :--- | :---: | :--- |
| **Core (Pinned)** | **10** | `Nous-Oska`, `Karion-Oska`, `Monad-Oska`, `Elysian-Oska`, `Lucent-Oska`, `Eunoia-Oska`, `EthOS-Oska`, `KratOS-Oska`, `Vibhu-Oska`, `VOI OSKA` |
| **Anex (Pinned)** | **8** | `Alisa`, `network-parallel`, `vibhu-pilot`, `KarionOska-CE`, `LetheOS`, `ZenOska Web Foundation`, `Edge`, `Decidenso` |
| **eOzkahq Projects** | **17** | `HomeLab-Skill`, `AutoDeploy`, `Lens`, `Decipher`, `Kelvin`, `DevBuildz`, `CodeAtlas`, `Phonix`, `eOzka`, `eOzka Connect`, `eOzka Help Center`, `DevDigest`, `Stress Calculator`, `Vaastu Infrabuild`, `Automation-Description`, `Avenza Aesthetics`, `Xyrun` |
| **Omu-Sora** | **5** | `omu`, `Ania`, `Yomik`, `yomik-parser`, `Move-watt` |
| **Independent** | **22** | `profileO` *(Pinned)*, `AI-trial`, `DIKE`, `entab-D`, `DOSS`, `beam`, `Awaaz`, `Pseudo-OS`, `MindSpace`, `EchoMind`, `N.A.V.R.A.A.H`, `AmiCare`, `Resume & Thread`, `Vinculo`, `eOs`, `PARADIGM_SHIFT`, `TBRLS`, `Origin_AI`, `Imposter Game`, `GitWatcher`, `GitHub Visitor Counter`, `DevTrackr` |

> The separate `devbuildz` catalog remains excluded due to naming collisions.

---

## Run Locally & Self-Host

```bash
pnpm install
pnpm rbac:bootstrap   # One-time: salted scrypt credentials (stored in data/auth-runtime/)
pnpm check            # Astro & TypeScript checks
pnpm build            # Build static assets into dist/ (340 pages)
pnpm test             # Automated auth, RBAC, persistence & security integration suite
pnpm serve            # Start Node 22 server at http://127.0.0.1:4321/
```

**Enforced auth mode:**
```powershell
$env:AUTH_REQUIRED="true"; pnpm serve
```

**Public-only static export** (strips private/team project dossiers and lazy JSON files):
```bash
pnpm build:public
```

**Docker Compose + Caddy:**
```bash
cp .env.example .env   # Configure AUTH_REQUIRED, COOKIE_SECURE, GITHUB_REPO, optional GITHUB_TOKEN
docker compose up --build
```

**Deploy on Vercel (static UI + Serverless Feed/Tracker Functions via [`vercel.json`](vercel.json)):**
1. Import `ZenOska/Oska-Wiki` in **Vercel → Add New Project** (Framework: `Astro`, Root Directory: `.`, Node.js `22.x`).
2. `vercel.json` builds static pages + **`public/data/feed.json`** snapshot and deploys stateless Vercel Functions under `api/`:
   - `GET /api/health`
   - `GET /api/auth/me` *(cleanly signals browser-local mode without `404`s)*
   - `GET /api/feed` & `GET /api/feed/tracker`
   - `POST /api/feed/refresh` *(live REST + GraphQL sync without disk writes, using `GITHUB_TOKEN` env var or caller `X-GitHub-Token`)*
3. Recommended Vercel Environment Variables:
   - **`BUILD_VISIBILITY`**: `public` *(default — 8 public projects)* or `team` *(all 62 projects — **enable Settings → Deployment Protection → Vercel Authentication first!**)*
   - **`GITHUB_TOKEN`**: *(optional, fine-grained read-only PAT)* enables one-click **Refresh** sync on Vercel without pasting a PAT in the browser
   - **`SITE_URL`**: `https://oska-wiki.vercel.app`
4. Or deploy from CLI:
   ```bash
   npm i -g vercel
   vercel login
   vercel link
   vercel --prod
   ```

> **Persistence note on Vercel:** Feed/Tracker snapshots and live refresh work natively on Vercel, while Tasks/Pages/Resources/Taxonomy edits save to browser `localStorage`. For server-persisted RBAC login, shared multi-user writes, and PDF uploads, run **Docker Compose** above (or migrate persistent stores to Neon Postgres + Vercel Blob).

**Refresh local discovery inventories (read-only):**
```bash
node scripts/scan-all-archives.mjs
node scripts/scan-all-repos-docs.mjs
node scripts/scan-extras-deep.mjs
node scripts/build-ide-bundle.mjs
```

---

## Security & Privacy

- **Zero hardcoded passwords or tokens** in Git.
- **`AUTH_REQUIRED=true`** gates private `/data/projects/<id>.json`, `/papers/<id>/*`, `/api/feed`, `/api/feed/tracker`, `/api/pages`, `/api/resources`, `/api/tasks`, and `/api/taxonomy`.
- **Masked PAT metadata only:** raw PATs are never stored on disk, logged, or returned by any API.
- **Secret redaction** automatically scrubs `ghp_`, `github_pat_`, `tskey-`, `sk-`, `AIza`, Bearer tokens, and credential assignments during scanning, paper uploads, and note saves.
- **Fail-closed Superadmin routes:** `/api/admin/*` (including `/api/admin/team-overview`) return `401` unauthenticated and `403` for non-superadmin accounts.
- **HTTP hardening:** strict CSP, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` (`SAMEORIGIN` only on inline PDF streaming), CSRF origin/header checks, login rate limiting, and path-traversal guards.

---

## Key Documentation

- [ABOUT.md](ABOUT.md) — Purpose, principles, category taxonomy, full-archive coverage, and RBAC overview
- [CHANGELOG.md](CHANGELOG.md) — Release history (`v1.0.0` → `v1.6.0`)
- [`.github/TRIAGE-AND-AGENTSCAN.md`](.github/TRIAGE-AND-AGENTSCAN.md) — OSS Issue/PR/Review automation & AgentScan rules
- [`papers/README.md`](papers/README.md) — Research paper upload folder layout

## License

Apache License 2.0 — see [LICENSE](LICENSE).
