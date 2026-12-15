## Summary

- Milestone: <!-- e.g. M1 / M2 -->
- Role handoffs completed in `docs/handoffs/`:
  - [ ] Designer (`design-handoff.md` — human approved)
  - [ ] Architect (`architecture-handoff.md` — ADRs written)
  - [ ] Developer (tests first, `MEMORY.md` updated)
  - [ ] QA (`qa-report.md` — G3/G4/G5 green)

## Quality Gates Checklist

- [ ] **G0 Static**: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `gitleaks` — zero errors, zero secrets
- [ ] **G1 Tests**: Vitest unit & integration suites pass (`>= 80%` overall, `>= 90%` on `PathNormalizer`, `PadRepository`, ZIP export, `RateLimiter`)
- [ ] **G2 Security**: `pnpm audit`, Semgrep OWASP rules, headers, Zip-Slip, LIKE-escape (`_`), 512 KB cap, rate limits
- [ ] **G3 Accessibility**: `@axe-core/playwright` WCAG 2.2 AA (`0` serious/critical), keyboard walkthrough, 4.5:1 contrast, 200% zoom
- [ ] **G4 E2E**: Playwright user journeys green on Chromium
- [ ] **G5 Performance**: Initial JS `<= 120 KB` gzipped; Lighthouse Performance & Accessibility `>= 95`

## Governance & Docs

- [ ] New packages/tools audited in `docs/SKILLS_MCP_AUDIT.md` before installation
- [ ] ADRs updated in `DECISIONS.md` (if architectural decisions were made)
- [ ] `MEMORY.md` updated (`< 300` lines, facts only)
