# Five-Role Agent Pipeline (`docs/ROLES.md`)

Every milestone (M1–M7) flows strictly sequentially through the five roles below. Each role writes its handoff artifact inside `docs/handoffs/` and **cannot start until the previous role's exit gate is satisfied**.

```text
1. Designer -> 2. Architect -> 3. Developer -> 4. QA -> 5. Deployer
```

## Role Matrix

| Role             | Responsibilities                                                                                                                                 | Required Output (`docs/handoffs/`)                                                              | Tool Scope                                                                                 | Exit Gate                                 |
| :--------------- | :----------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------- | :---------------------------------------- |
| **1. Designer**  | UX flows, editor layout, sidebar & breadcrumbs, UI states (empty, saving, conflict, error, offline), light/dark themes, WCAG 2.2 AA requirements | `design-handoff.md` (wireframes or HTML mock, component list, a11y notes)                       | Read repo, write docs, browser for preview                                                 | **Human approves the design**             |
| **2. Architect** | API contract, DB schema & indexes, SOLID interfaces, abuse threat model, ADRs, milestone implementation plan                                     | `architecture-handoff.md`, updated `DECISIONS.md`, OpenAPI or Zod contract in `packages/shared` | Read repo, write docs & `packages/shared`, read-only docs lookup                           | **Plan reviewed; ADRs written**           |
| **3. Developer** | Implements milestone **tests-first**, small Conventional Commits, updates context                                                                | Application code, unit & integration tests, updated `MEMORY.md`                                 | Repo filesystem, terminal, local Docker DB/Redis, GitHub branch & PR                       | **G0, G1, G2 green**                      |
| **4. QA**        | Writes & runs Playwright E2E, axe a11y, security, and performance checks; exploratory testing trying to break normalization & abuse limits       | `qa-report.md` with real command output & screenshots/recordings                                | Browser tooling (`localhost`/staging only), read/test terminal, edits tests in `e2e/` only | **G3, G4, G5 green; zero open high bugs** |
| **5. Deployer**  | CI/CD, Dockerfile, compose, staging & production config, monitoring, rollback, runbook                                                           | CI/CD pipelines, `deploy-handoff.md`, runbook                                                   | Deploy tooling, staging first                                                              | **G6 green; human approves production**   |

---

## Pipeline Governance Rules

1. **Written bounce-back**: Any role may reject and return work to the previous role with a written blocking reason in `docs/handoffs/`.
2. **Strict code ownership**: **Only the Developer** edits application source code (`apps/web`, `apps/api`).
3. **Strict deploy ownership**: **Only the Deployer** modifies deployment targets and production configs.
4. **QA independence**: QA **never fixes application source findings silently** — QA writes failing tests/evidence and files findings in `qa-report.md` for Developer resolution.
5. **Milestone discipline**: Handoffs are prefixed or archived cleanly per milestone (e.g., `docs/handoffs/m1-design-handoff.md`) so audit history remains intact across M1–M7.
