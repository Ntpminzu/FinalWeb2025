## Required project workflow

Project layout: Express/JavaScript lives in `backend/src/modules/<feature>/`, with routes, controllers, services, repositories, domain models, DTOs and input schemas owned by each feature. Shared infrastructure is in `backend/src/common/`; runtime configuration is in `backend/src/config/`. Controller → Service → Repository → PostgreSQL remains required. React/Vite lives in `client/src/features/`; HTTP/JWT is shared in `client/src/lib/http.js`. Run root `npm test` for backend and client unit/integration tests, `npm run build` for React, and `npm run test:e2e` for browser flows using disposable PostgreSQL (requires a current build and Chromium). Root `npm run dev` starts both apps; `npm run dev:demo` never connects to Supabase. See `docs/frontend.md`. Run Graphify commands from repository root. API contracts remain in root `docs/`. Supabase migrations are a separate deployment action; frontend implementation does not authorize running pending migrations on the live database.

For new feature additions, behavior changes, bug fixes, and refactors in FinalWeb2025, read and apply [.agents/skills/feature-spec-review/SKILL.md](.agents/skills/feature-spec-review/SKILL.md) automatically. Clarify the core need first, giving choices with a Recommended option and its reason/tradeoff. Use two read-only sub-agents for two debate rounds (a third debate round only for important unresolved issues), then a distinct third agent for independent review. Consolidate a specification and detailed implementation plan, present them to the user, and stop. Approval of the spec/plan alone is not authorization to code: wait for a separate explicit implementation instruction. Do not restart this process for a continuation of an agreed implementation. Greetings, explanation-only questions, and documentation/skill/workflow maintenance do not trigger the debate unless explicitly requested. Later explicit user instructions changing this workflow take precedence.

For each coding task, also read and apply [.agents/skills/graphify-ponytail/SKILL.md](.agents/skills/graphify-ponytail/SKILL.md). Query Graphify before browsing source, apply [.agents/skills/ponytail/SKILL.md](.agents/skills/ponytail/SKILL.md) while coding, and run `graphify update .` after the final code changes and checks. Clarify unresolved requirements before editing; reuse answers and authorization already given for the current task. This is an agent workflow, not a background file watcher. Skip it for greetings and unrelated text tasks. Do not spawn agents beyond those required by the applicable workflow unless the user or another applicable skill explicitly authorizes them.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
