# Changelog

All notable changes to **OSKA Wiki** (`ZenOska/info-website`) are documented here.

## [1.6.0] - 2026-12-31

### Added & Improved (RBAC PR/Issue Tracker, De-Boxified Open Canvas, Scroll Fix, Resources v2 Categories & Papers, Pages / Notes v2)
- **RBAC-Aware Project-Wise & Individual-Wise PR/Issue Tracker in `/feed` (`server/feed.mjs`, `server/index.mjs`, `src/lib/feed-renderer.ts`, `src/data/rbac/principals.json`):**
  - Mapped all 5 RBAC accounts to their GitHub logins (`inkesk` → `@Inkesk-Dozing`, `harsh` → `@Inkesk-Dozing` [shared alias with `inkesk`], `kushagra` → `@Kush05Bhardwaj`, `anveshna` → `@anveshna25`, `vanshika` → `@VANSHIKADIXIT16`), preserving `superadmin` primary attribution to avoid double-counting.
  - Added Superadmin-only **`GET /api/admin/team-overview`** plus **`POST/DELETE /api/github/pat/verify`** storing **masked PAT metadata only** (`••••last4`, token type, GitHub login, scopes, expiry, verified timestamp — raw tokens never saved or logged), surfaced inside both **`By Member → inkesk`** and **`/operations`**.
  - Added batched live GraphQL PR & Issue tracking cached in `src/data/generated/github-pr-tracker-cache.json` (partial-batch error rescue for renamed repos; `54/55` repos collected, distinguishing human reviews vs. bot reviewers like Copilot).
  - Exposed `tracker` on `GET /api/feed` plus standalone `GET /api/feed/tracker`, strictly enforcing `AUTH_REQUIRED` visibility gating (`public` repos only when unauthenticated).
  - Added segmented `/feed` tabs: **`Stream` | `By Project` | `By Member` | `Needs Review`**, with inline expandable drill-downs (`Open PRs`, `Not Reviewed`, `Reviewed`, `Merged`, `Open Issues`, pending review requests, age/staleness, GitHub links) and `Mine` shortcut when signed in.
- **Scroll-Position Preservation Fix (`src/lib/ide-app.ts`, `src/styles/ide.css`):** Captured live `old.scrollTop` before replacing `.tab-pane` DOM, added `.no-pane-anim` to prevent `paneFadeIn` reset flash, guarded scroll listener while hidden, and restored scroll synchronously + on `requestAnimationFrame`.
- **Open-Canvas De-Boxified UI (`src/styles/ide.css`):** Replaced nested heavy boxes and shadows across `/feed`, KPI strips, `/tasks`, `/resources`, and `/pages` with calm hairline separators and flat tonal hover surfaces.
- **Resources Library v2 (`server/resources.mjs`, `src/data/resources.json`, `src/lib/resources-renderer.ts`):** Added top-level editable **Categories** (`Skills`, `Research Papers & Refs`, `Tools & Repos`, `Specs & Guides`, `Datasets & Media`), citation metadata (`authors`, `year`, `venue`) with 4 foundational AI papers seeded, flat List default view, and bidirectional cross-connections to Projects, Pages / Notes, and related Resources.
- **Pages / Notes v2 (`server/pages.mjs`, `src/data/pages/index.json`, `src/lib/pages-renderer.ts`, `src/lib/notion-editor.ts`):** Renamed `Pages` → **`Pages / Notes`** with Groups/Folders, Topics, multi-project/resource/note links, automatic Backlinks footer, and Syna-inspired read-only **Lock / Unlock** toggle.

## [1.5.0] - 2026-12-31

### Added (Google Tasks `/tasks`, Project-Pinned Tasks, Quick Tasks Drawer & Notion-Style `/pages`)
- **Google Tasks-Style `/tasks` & Kanban Board (`server/tasks.mjs`, `src/data/tasks.json`, `src/lib/tasks-renderer.ts`):**
  - Full `/tasks` hub with Smart Focus views (`All Open`, `Starred`, `Today & Overdue`), custom color-coded lists, `By Project` rail filter, inline task entry, 1-level subtasks, due dates, priority, assignees, drag-and-drop reorder, List/Board switcher, collapsible `Completed` drawer, and 1-click **Promote to GitHub Issue** (OSS Triage format).
- **Project-Pinned Tasks (`Overview` + `/projects/<id>/tasks/`):**
  - Pinned **`Project Tasks`** quick-action card right at the top of every project's `Overview` (inline add, check-off, star, due date, subtask progress).
  - Added dedicated **`Tasks`** section right under `Overview` in every project's right **Sections** navigation (with live open-task badge) + Gmail/Calendar-style **Quick Tasks** top-bar drawer scoped to the active project.
- **Notion-Style Wiki Pages (`/pages`, `server/pages.mjs`, `src/lib/notion-editor.ts`, `src/lib/pages-renderer.ts`):**
  - Lazy-loaded `@milkdown/crepe` (100% MIT) slash-command block editor (`0 KB` cost on `/feed`) with drag handles, floating toolbar, tables, checklists, CodeMirror blocks, inline Notion-style properties (Title, Linked Project, Tags, Visibility), debounced autosave (`Ctrl+S`), and clean Git-diffable Markdown files under `src/data/pages/<id>.md`.
- **Tests & Docs (`tests/server.test.mjs`, `Dockerfile`, `README.md`):** Added integration tests covering `/api/tasks` and `/api/pages` auth gating, persistence, secret redaction, and Markdown file lifecycle.

## [1.4.0] - 2026-12-31

### Added & Changed (Live `/feed` Default Landing, Decidenso + Edge in Anex, Advanced Resources & Skills Library)
- **Live GitHub Activity Feed as Default Route (`/`, `/feed/`, `server/feed.mjs`, `src/lib/feed-renderer.ts`):**
  - Made **`Feed`** the default landing page and pinned first tab (`Home` / Portfolio moved to `/home/`).
  - Aggregates live GitHub events (`Inkesk-Dozing`, `ZenOska`, `eOzkahq`, `Omu-sora`, `Decidenso`) + historical repo commit/PR/issue/release snapshots into KPI stats, a 12-week SVG activity heatmap, stacked top-repo velocity bars, a dismissible quick push/merge highlight bar, and **click-to-expand per-repo stacked event cards** (`Stacked` / `By Repo` / `Flat`) backed by `GET /api/feed` and `POST /api/feed/refresh`.
- **Catalog Updates (`62` unified projects):**
  - Discovered and added **`Decidenso`** (`https://github.com/Decidenso`: `Deciden` [private], `.github`, `wiki` — *"Decidenso - The Weight Of Choosing"*) into **`Anex`** (`src/data/generated/decidenso-scan.json`, `scripts/build-ide-bundle.mjs`).
  - Moved **`Edge`** from `eOzkahq Projects` into **`Anex`** (`Anex=8`, `eOzkahq Projects=17`).
- **Advanced Resources & Skills Library (`server/resources.mjs`, `src/data/resources.json`, `src/lib/resources-renderer.ts`):**
  - Upgraded `/resources/` into a full GitHub-Stars-style Collections & Skills workbench with custom color-coded groups, short descriptions, copyable usage commands, clickable `#usage-tags`, starred favorites, Cards/List toggle, live **`Import from GitHub Stars`** modal (`GET /api/github/stars`), and **clickable OSKA Wiki project connector chips (`linkedProjectIds`)** that jump straight into any project tab — plus bi-directional **`Linked Skills`** displayed in every project's right Inspector.
  - Seeded 5 curated groups and 24 real starred skills/tools pre-linked to OSKA Wiki projects, persisted via `GET/PUT /api/resources` and covered by automated tests in `tests/server.test.mjs`.

## [1.3.0] - 2026-12-31

### Added & Improved (Linear/Raycast-Grade Menus, Custom Popover Selects, Project Pinning & Catalog Cleanup)
- **Custom Floating Popover Select (`src/lib/custom-select.ts`, `src/styles/ide.css`):** Replaced native OS `<select>` menus with a zero-dependency frosted glass popover listbox featuring smart upward/downward viewport flipping, automatic live search for >7 options, semantic status color dots + checkmarks, and full keyboard navigation + ARIA listbox semantics.
- **Refined Modals, Context Menus & Micro-Interactions (`src/layouts/IdeLayout.astro`, `src/lib/ide-app.ts`, `src/styles/ide.css`):**
  - Removed all-caps transform on sidebar group headers (`Core`, `Anex`, `eOzkahq Projects`, `Omu-Sora`, `Independent`, `Pinned`, `Workspace`, `Library`).
  - Upgraded all modals with blurred dim backdrops, structured headers with `×` close buttons, separated tinted footers, properly muted disabled primary buttons, frosted glass context menus with icons, code-block Copy buttons (`Copy` → `✓ Copied`), floating bottom-right toasts (with `Undo` on sidebar hide), and upgraded `Ctrl+K` Command Palette with icons.
- **Project Pinning (`pinnedProjectIds`):** Added first-class project pinning persisted in `src/data/taxonomy.json` (`/api/taxonomy`), displayed in a top **`Pinned`** sidebar section, a **Pinned Projects** card strip on Home, and a Pin toggle on every project page (`profileO` pinned by default).
- **Catalog Cleanup (`61` unified projects):** Permanently removed `SafeRoute`, `SocialTrace`, `ibyuO`, `CP Loggers Suite`, `EventSphere`, `Flashcard Quiz App`, and `Induction-Program` (and cleaned dangling graph edge); moved `Avenza Aesthetics` and `Xyrun` into `eOzkahq Projects`.

## [1.2.0] - 2026-12-31

### Added & Changed (Self-Editable Dynamic Sidebar Groups, Core / Anex Branding & `/api/taxonomy`)
- **Canonical Taxonomy & Branding (`src/data/taxonomy.json`, `scripts/build-ide-bundle.mjs`):** Replaced fixed 4-category sidebar with a Git-friendly, self-editable taxonomy:
  - **`OSKA` Core (Pinned, 10):** Projects ending in `Oska` / `OSKA` (`Nous-Oska`, `Karion-Oska`, `Monad-Oska`, `Elysian-Oska`, `Lucent-Oska`, `Eunoia-Oska`, `EthOS-Oska`, `KratOS-Oska`, `Vibhu-Oska`, `VOI OSKA`), branded as the `Core` subpart rather than `"OSKA Projects"`.
  - **`OSKA` Anex (Pinned, 6):** OSKA sub-projects & companions (`Alisa`, `network-parallel`, `vibhu-pilot`, `KarionOska-CE`, `LetheOS`, `ZenOska Web Foundation`).
  - **`eOzkahq Projects` (16)**, **`Omu-Sora` (5)**, and **`Independent` (31)**.
- **Full Self-Service Group & Project Management UI (`src/layouts/IdeLayout.astro`, `src/lib/ide-app.ts`, `src/lib/ide-renderers.ts`, `src/styles/ide.css`):**
  - Create new sidebar groups/headers (`+` button in sidebar filter row, `+ New group` footer button, or `Ctrl+K`), edit/rename any header, subpart brand tag, icon, description, or pin state, drag-and-drop reorder groups or projects across groups, rename any project's display label, non-destructively remove/hide projects from the sidebar (with one-click restore), and delete groups with safe project reassignment.
  - Added **Manage Groups, Headers & Hidden Projects** modal (`#taxonomy-manager-backdrop`) and added Display Name + Group selector inside the project **Edit** modal.
- **Server Persistence & Tests (`server/taxonomy.mjs`, `server/index.mjs`, `tests/server.test.mjs`):** Added `GET /api/taxonomy` and `PUT /api/taxonomy` with validation, `AUTH_REQUIRED` gating, atomic writes to `src/data/taxonomy.json`, audit logging, and automated integration test coverage.

## [1.1.0] - 2026-12-31

### Added (Publication-Grade Research Paper Print, Paper Uploads & Inline PDF Viewer)
- **Publication Print / Save PDF (`src/lib/paper-print.ts`, `src/styles/ide.css`):** Replaced raw browser-page printing with a dedicated isolated A4 publication document renderer (pure white paper even from dark mode, centered academic serif title/authors/affiliation header, ruled Abstract & Keywords, numbered sections, booktabs tables, black-on-white `neutral`-theme Mermaid diagrams, and `@page` print rules) plus one-click `.md` Markdown export.
- **Local Research Paper Storage & Academic Extractor (`papers/`, `server/papers.mjs`):** Added per-project local repo storage at `papers/<project-id>/` (`metadata.json` + `<paper-id>.<ext>`) accepting `.pdf` (up to 25 MB, verified `%PDF-` magic header) and `.md`/`.markdown`/`.txt` (up to 5 MB). Automatically extracts title, authors, abstract, keywords, and numbered academic sections (including PDF text/page-count extraction via PyMuPDF/`pypdf` when installed) with strict secret redaction.
- **API & Inline PDF Routes (`server/index.mjs`, `src/pages/[...slug].astro`):** Added `GET/POST /api/projects/:id/papers`, `PATCH/DELETE /api/projects/:id/papers/:paperId`, `GET /api/projects/:id/papers/:paperId/file`, direct inline `GET /papers/:id/:filename` (`X-Frame-Options: SAMEORIGIN` + `frame-ancestors 'self'`, gated by `AUTH_REQUIRED` for private projects), and static deep-link route `/projects/:id/paper/pdf/`.
- **UI & Deployment (`src/layouts/IdeLayout.astro`, `src/lib/ide-renderers.ts`, `src/lib/ide-app.ts`, `Dockerfile`, `docker-compose.yml`):** Added Upload Research Paper modal, source switcher (Auto-Synthesized vs. uploaded papers), **Formatted Paper / View as PDF** toggle with embedded `<iframe class="pdf-viewer-frame">`, Open/Download PDF & Delete controls, Docker `./papers:/app/papers` mount, and full integration test coverage in `tests/server.test.mjs`.

## [1.0.0] - 2026-12-31

### Added (Production Self-Hosted Server, Auth/RBAC, GitHub Issues/PRs & Tests)
- **`server/auth.mjs` & `server/index.mjs`**: Zero-dependency Node 22 production HTTP server serving `dist/` + authenticated `/api/*` endpoints:
  - Salted `scrypt` authentication with `crypto.timingSafeEqual`, login rate limiting, CSRF/Origin checks, `HttpOnly` + `SameSite=Lax` sessions, forced first-login password reset, `sessionVersion` invalidation, and optional `TRUSTED_AUTH_HEADER` (OIDC/Authentik/Keycloak proxy mode).
  - Real `AUTH_REQUIRED=true` gate protecting private `/data/projects/<id>.json` dossiers (`401` unauthenticated, `403` before password reset).
  - Server-persisted project edits (`PUT /api/projects/:id` → `src/data/projects/<id>.json` with `manualOverrides`), per-user workspace persistence (`GET/PUT /api/workspace`), GitHub Issue creation (`POST /api/github/issue`), Edit-PR submission (`POST /api/github/edit-pr`), and Superadmin (`inkesk`-only) account disable/reset + append-only audit log (`/api/admin/users`, `/api/admin/audit`).
  - Strict security headers (`CSP`, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`) and path-traversal protection.
- **UI integration**: Top-bar Account Sign-In / Forced Password Reset modal, **New Issue** modal (OSS Triage Skill Edge format + copy Markdown + GitHub submit), **Save to Server** inside `Edit & PR`, and live Superadmin **Admin Console & Audit Log** inside `/operations/`.
- **Deployment & tests**: Updated multi-stage `Dockerfile` (non-root `node`, `HEALTHCHECK`), `docker-compose.yml` (persistent `oska_wiki_data` volume), `.env.example`, `package.json` (`serve`, `test`), and automated integration test suite `tests/server.test.mjs` (11 assertions passing).

## [0.6.0] - 2026-12-31

### Added (Unified 64-Project Catalog, Companion Merges & Curated Syntheses)
- Approved **Concept A (`Open Book O`)** as the official OSKA Wiki logo (`public/oska-wiki-logo.svg` + inline top-bar `ICONS.logo`).
- Promoted **37 real unlisted projects** from `Extras/` and archive chats into the main wiki categories: **OSKA Projects (14)**, **eOzkahq Projects (16)**, and **Independent Projects (34)** = **64 unified projects**.
- Merged scattered companion directories directly into parent project pages: `stubvi` + `.issues` → `Vibhu-Oska`, `zenoska-browser-blueprint` → `Nous-Oska`, `elysian-oska-plan` + `elysian-oska-org` → `Elysian-Oska`, `AutoDeploy-test-anveshna` → `AutoDeploy`, `mobile-app` ↔ `Stress Calculator`, `da-tum/pseudo-os` ↔ `Pseudo-OS`, and `LeetLogger` + `GFGLogger` + `CodeforcesLogger` → `CP Loggers Suite`.
- Added `src/data/generated/curated-syntheses.json` with clean executive syntheses across 22 core & flagship projects, noise-filtered `Random All Chat` / Mermaid-fragment / boilerplate extraction across all 64 projects, and 28 Knowledge Graph edges (`src/data/graph/relationships.json`).
- **2,719 `*.md` docs discovered (`1,064` rendered in full)** across 64 lazy `/data/projects/<id>.json` dossiers; core index remains lightweight (`~215 KB`).

## [0.5.0] - 2026-12-31

### Added (Full-Archive Intelligence, Uncapped Docs & Lazy JSON Split — ADR-0007)
- **`scripts/scan-all-archives.mjs`**: Zero-truncation streaming scanner covering **all** accessible Gemini archives: `antigravity/brain`, `antigravity-ide/brain`, `antigravity-backup/brain`, `conversation_summaries.db` (494 titles + 90 FTS-only fallbacks), and `recovered_chat_history.md`. Result: **515 / 517 unique conversations scanned** (`296.38 MB`, `149,470` lines, `5,320` user messages, `13,319` assistant messages, `1,037` Markdown artifacts = `4.99 MB`, `2026-05-20 → 2026-12-31`), with strict secret redaction and self-echo exclusion (current session + child browser subagent).
- **`scripts/scan-all-repos-docs.mjs`**: Uncapped `*.md` / `*.mdx` documentation collector across all 27 mapped repos (`15` local clones + `12` recursive GitHub API trees) totaling **1,593 Markdown files**.
- **`scripts/scan-extras-deep.mjs`**: 2-level inventory of `C:\Users\USER\Desktop\Extras` (`49` top-level / `94` nested dirs; `44` unlisted top-level + `67` unlisted nested candidates; `1` excluded collision `devbuildz`; `5` unreadable paths logged honestly).
- **Rich dossiers & tailored Mermaid diagrams**: Added tailored Mermaid architecture diagrams across core projects (`Vibhu-Oska`, `Nous-Oska`, `CodeAtlas`, `AutoDeploy`, `Edge`, `DIKE`, `DOSS`, `HomeLab-Skill`, `Decipher`, `Lens`, `beam`, `Xyrun`), case-normalized technology charts, extracted single-project decisions/milestones/bugs/TODOs, and full `discoveredOrgRepos` + 2-level `Extras/` approval tables.
- **Lazy per-project JSON architecture**: Split `build-ide-bundle.mjs` into lightweight `src/data/generated/ide-bundle.json` + on-demand `public/data/projects/<id>.json` (cleaned on every build so `BUILD_VISIBILITY=public` never leaves private JSON files behind).
- **Enhanced GFM Markdown renderer (`src/lib/workspace-markdown.ts`)**: Added GFM tables, ordered lists, task checklists, safe HTML tag stripping, and automatic ` ```mermaid ` fence hydration inside rendered docs.

### Security & Quality
- Strict secret redaction covering GitHub tokens (`ghp_`, `github_pat_`), Tailscale keys (`tskey-`), API keys, Bearer tokens, and `EOI_API_TOKEN` / `password=` / `secret=` patterns.
- `BUILD_VISIBILITY=public` wipes `public/data/projects/` before emitting only public repo dossiers.

## [0.4.0] - 2026-12-31

### Added & Changed (OSKA Wiki Shell Polish)
- Renamed hub to **OSKA Wiki** with three minimal SVG logo concepts staged at `/logo-concepts/` (Concepts A, B, C) awaiting approval.
- Upgraded tab bar to Chrome-style tabs with collapsible colored tab groups, middle-click close (autoscroll suppressed), right-click context menu, drag-and-drop reorder, and `Ctrl+Shift+T` reopen closed tab.
- Added drag-and-drop project reordering in the left sidebar (within and across categories, persisted in `localStorage`).
- Added **Research Paper** section (`/projects/<id>/paper/`) with print/PDF styling for every project.
- Added **Connectors** (`/connectors/` with session-scoped GitHub Live Edit Auth → Branch → PR workflow + universal workspace JSON Export/Import) and **Resources** (`/resources/`).
- Removed top-bar `Restore`, `Note`, and `Terminal` buttons, restored GitHub icon link, widened reading margins, and placed **Sections** above **Project Metadata** in the right panel.
- Added `.github/TRIAGE-AND-AGENTSCAN.md` combining the OSS Triage Skill (private repos) and AgentScan `@unveil/identity` guardrails (public repos).

## [0.2.0] - 2026-12-31

### Changed (Documentation IDE Redesign — ADR-0006)
- Replaced Starlight chrome + floating dock with custom 5-zone full-viewport Documentation IDE shell (`src/layouts/IdeLayout.astro`, `src/pages/[...slug].astro`).

## [0.1.0] - 2026-12-31

### Added
- Initial Astro 5 + TypeScript scaffold, 27-project GitHub inventory, RBAC principals (`inkesk`, `harsh`, `kushagra`, `anveshna`, `vanshika`), `scrypt` bootstrap script, `import-github.mjs` (`--dry-run`), Knowledge Graph (`cytoscape`), and self-hosting scaffolding (`Dockerfile`, `docker-compose.yml`, `Caddyfile`).
