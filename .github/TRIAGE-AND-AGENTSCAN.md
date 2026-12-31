# OSKA Wiki — Issue, PR, Review & AgentScan Governance Policy

## Repository Visibility Rule

- **Private repositories:** Apply the **OSS Issue, PR & Review Triage Standard** (Section 1–3 below).
- **Public repositories (including `ZenOska/info-website`):** Combine the **Triage Standard** with **AgentScan (`@unveil/identity`) public-event guardrails** below before creating pushes, issues, or PRs.

## Exempt Core Maintainers

- `@Kush05Bhardwaj`
- `@anveshna25`
- `@mrinalprakashfsd`
- `@VANSHIKADIXIT16`
- `@Inkesk-Dozing`

## AgentScan Guardrails (`@unveil/identity` — Public Repositories Only)

- **Window:** Last 300 public GitHub events (`GET /users/{username}/events/public`).
- **Thresholds:** `>= 70` organic, `50–69` mixed, `< 50` automation.
- **Account age:** Accounts `< 1000` days old use stricter thresholds (e.g., `RAPID_PR_SPAM_MIN_PRS = 4`).
- **Rules:**
  1. Space PR opens to the same repo by **> 90s** (safe: 2+ min).
  2. Wait **>= 5 minutes** between commenting on an issue and opening a PR in that repo.
  3. Keep public forks **<= 4** per rolling 24h window.
  4. Keep total PR events below **50 / 7d** and **30 / 24h**.
  5. Keep repo creations **< 8 / 24h** and push bursts below **70 pairs / 600s**.
  6. Keep a real **>= 3-hour** rest gap inside every busy 24h window.
  7. Verify locally against `C:\Users\USER\Desktop\Extras\Open_Source\agentscan` when available before large public automation batches.

## Labels

- **Type:** `type:feature`, `type:bug`, `type:task`, `type:security`, `type:performance`, `type:documentation`, `type:refactor`, `type:test`, `type:infra`
- **Priority:** `priority:P0-critical`, `priority:P1-high`, `priority:P2-medium`, `priority:P3-low`
- **Area:** `area:ui`, `area:tabs`, `area:connectors`, `area:research`, `area:auth`, `area:docs`
