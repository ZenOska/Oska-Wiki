# OSKA Engineering Playbook

Type `/` on any empty line to insert headings, checklists, tables, callouts, or code blocks. Every edit saves cleanly as plain Markdown in `src/data/pages/`.

## Daily Workflow

- [x] Start on **Activity Feed (`/feed`)** to review stacked pushes, merged PRs, and repo velocity.
- [ ] Check **Tasks (`/tasks`)** or the top-bar Quick Tasks drawer for today's starred items.
- [ ] Link new agent skills and references in **Resources (`/resources`)** straight to the projects that use them.
- [ ] Record architecture specs and experiment logs here in **Pages (`/pages`)**.

## Governance Quick Reference

| Scope | Policy |
| :--- | :--- |
| Private repositories | Follow the **OSS Triage Skill** (conventional titles, structured issue bodies, zero secrets) |
| Public repositories | Enforce **AgentScan (`@unveil/identity`)** spacing and rate guardrails alongside Triage rules |
| Secrets & credentials | Never paste tokens or keys — automatic secret redaction runs on save |
