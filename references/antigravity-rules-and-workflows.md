Source URL(s): https://antigravity.google/docs/rules.md , https://antigravity.google/docs/skills.md , local Antigravity built-in skill docs (`~/.gemini/antigravity/builtin/skills/agy-customizations/SKILL.md`, `docs/rules.md`, `docs/skills.md`, `antigravity_guide/references/app.md`)
Retrieval date: 2026-12-15
Library / Spec version: Antigravity 2.x (verified locally on Windows runtime)
Verified: yes

# Antigravity Rules, Workflows, and Skills Loading

## 1. How Antigravity Loads Project Rules (`AGENTS.md`)

Verified directly from Antigravity's built-in `agy-customizations` docs and `antigravity.google`:

- **Automatic hierarchical discovery**: Antigravity walks upward from the current working directory to the repository root (the directory containing `.git`) and loads `AGENTS.md` (and `GEMINI.md`) files automatically.
- **Additional workspace rule paths**: Antigravity also scans `<repo-root>/.agents/AGENTS.md`, `<repo-root>/.agents/rules/*.md` (and `.agents/rules.json`), as well as legacy `.agent/`.
- **Always active & deduplicated**: Standalone `AGENTS.md` files at the workspace root are always active for the entire repository scope and are automatically deduplicated by resolved file path.
- **Context budget limits**:
  - Per-file limit: `24 KB` (`24,000` bytes) after include expansion.
  - Aggregate always-on rules budget: `20,000` tokens (over-budget rules demote to file-path pointers).
  - **Action for NoteBook**: Keep `AGENTS.md` at the repo root concise (well under `24 KB`) and do **not** duplicate `AGENTS.md` into `.agents/rules/` so rules budget isn't wasted.

## 2. Skills (`SKILL.md`)

- Workspace-scoped skills live in `<repo-root>/.agents/skills/<skill-name>/SKILL.md` with YAML frontmatter (`name`, `description`) and load via **progressive disclosure** (only name + description injected upfront; body loaded on demand).
- Built-in/global skills live under `~/.gemini/antigravity/builtin/skills/` and `~/.gemini/config/`.

## 3. Workflows (Deprecated Static `.md` vs Dynamic Workflows)

- Legacy single-file `.md` workflows (slash-command prompt files) are **deprecated** in Antigravity 2.x in favor of **Skills** (`SKILL.md`) and **Dynamic Workflows** (`run_workflow`).
- NoteBook documents human/agent engineering pipelines in `WORKFLOWS.md` (repo root) and role gates in `docs/ROLES.md`, which agents consult alongside `AGENTS.md`.
