---
name: feature-spec-review
description: Clarify feature additions, behavior changes, bug fixes, and refactors in FinalWeb2025 through two debating agents and an independent reviewer, then deliver a specification and implementation plan. Stop before implementation until the user gives a separate coding instruction.
---

# Feature specification and review

Apply automatically to new feature, behavior-change, bug-fix, and refactor requests in FinalWeb2025. Do not apply to greetings, explanation-only questions, or documentation, skill, and workflow maintenance unless the user explicitly requests this process. A continuation of an approved implementation does not restart this workflow.

Communicate with the user in Vietnamese. Read [Graphify and Ponytail](../graphify-ponytail/SKILL.md) for discovery and implementation practices. The main agent owns this process; delegated agents do not launch another copy or spawn more agents.

## 1. Clarify the core need

Before starting the debate, establish the goal, actors, expected behavior, scope, constraints, and acceptance criteria. Use answers already provided; ask only for missing information that affects a decision. A complete brief does not require repeating questions.

For each user question:

- Explain the decision in plain language, with two or three meaningful choices when choices exist.
- Mark the preferred choice **Recommended**, explaining why it fits the project and its main tradeoff. Do not claim a universal best practice without evidence.
- Allow a custom answer. For missing facts, ask directly instead of inventing choices or facts.
- Group related questions into a short batch. Ask further questions only when they affect behavior, scope, or cost; resolve routine implementation details using existing conventions.

Wait for the user's answers to core questions before the debate. Focused read-only discovery may continue while waiting. Neither silence nor an agent's recommendation counts as the user's decision.

## 2. Ground the discussion in the project

Query Graphify before browsing application source, then verify relevant files and callers. Record current behavior, reusable code, affected boundaries, and evidence with file references. Read only the parts needed for the request. Disclose graph or runtime verification limits.

Preserve the feature-owned backend and client layout, Controller → Service → Repository → PostgreSQL, shared HTTP/JWT handling, and API contracts in root `docs/`. Follow Ponytail's smallest complete change; optimization must address the requested feature, not become a system-wide redesign. Database deployment remains a separate action.

## 3. Run two debate rounds

Spawn two agents with the original request, confirmed answers, relevant project instructions, and the evidence collected so far. Both are read-only: no implementation edits, migrations, commits, external mutations, or recursive orchestration.

- **Agent A — design:** propose user behavior, business rules, data flow, contracts, and a minimal design using existing code.
- **Agent B — challenge:** independently assess missing requirements, failure cases, permissions, security, testability, unnecessary complexity, and integration risks within scope.

Have both form an initial assessment before sharing the other's conclusions. They must distinguish confirmed requirements, source-backed facts, proposals, and open questions.

**Round 1:** exchange assessments. A addresses B's objections and updates the draft specification; B checks the response and records remaining disagreements. Each objection identifies its impact and a concrete correction or decision needed.

**Round 2:** give both the updated draft and unresolved points. Have them challenge and revise it again, checking normal behavior, important failure cases, affected callers, and acceptance criteria. Record accepted decisions, rejected alternatives with reasons, and unresolved issues. Agent consensus is a recommendation, not user approval.

Use a **third round only for important remaining issues** affecting correctness, feasibility, security, behavior, scope, or cost. Stop after three rounds. Present unresolved product choices or competing approaches to the user with a recommendation; do not invent agreement or silently choose a material requirement. Resume from the answered decision rather than restarting the whole process.

Keep the user updated on findings and decisions, not the entire debate transcript. Do not turn this focused discussion into a broad audit.

## 4. Obtain an independent third review

After the debate, spawn a distinct third agent with fresh context (for example, `fork_turns: "none"` when supported). Give it the original request, confirmed user decisions, latest spec, relevant instructions, and source evidence. Do not pass the debate transcript or the main agent's preferred verdict into its initial review; do not prime it to approve the chosen design.

It checks requirement coverage, feasibility against current source, internal consistency, meaningful acceptance criteria, and unresolved risks. It separates issues that must be fixed before the spec is ready from optional suggestions, and identifies what it could not verify. Do not present an unverified proposal as existing behavior.

Resolve findings within the agreed scope. Bring behavior, scope, or cost decisions back to the user. Unresolved material findings block a ready-for-approval verdict; list them explicitly rather than cycling through unlimited review rounds. If a resolution materially changes the design, obtain a focused recheck from this reviewer before calling the revised spec ready.

If delegation is unavailable or a required agent fails, disclose the missing stage and try to recover it. Do not label a single-agent simulation as a completed multi-agent review. Ask the user before substituting a reduced process.

## 5. Deliver the specification and detailed plan

The main agent consolidates one final version, with detail proportional to the task. Deliver it in chat; persist a Markdown artifact when requested. Do not write application code during planning.

The **specification** includes:

- Goal, actors, scope, and explicit non-goals.
- Normal flow, relevant failure cases, validation, and permissions.
- Affected data and API contracts, with current behavior distinguished from proposed changes.
- Observable acceptance criteria tied to requirements.
- Chosen approach, reasons and tradeoffs, user decisions, and any remaining questions or limitations.

The **implementation plan** includes:

- Ordered steps and specific files expected to change, each with its responsibility and dependencies. Clearly label proposed new files.
- How the change reaches relevant frontend/backend paths, contracts, data, and callers without inventing unnecessary layers.
- Validation linked to acceptance criteria, including relevant failure and permission cases. For implementation, follow root `AGENTS.md`: `npm test`, `npm run build`, and `npm run test:e2e` with its build/Chromium/disposable-PostgreSQL prerequisites.
- Risks and deployment or migration actions, if any, identified separately from coding authorization. Never run live database migrations as part of planning.
- A final `graphify update .` after implementation changes and checks. Future checks belong to the plan; never report them as already passed.

Include a short review status: two debate rounds completed, whether a third was needed, independent reviewer findings and resolutions, and decisions still requiring user input. Only claim stages actually performed.

## 6. Stop before implementation

Ask the user to review the final spec and plan, then end the planning turn. Even approval of those documents alone does **not** authorize implementation. Wait for a **separate explicit coding instruction** referring to the agreed scope, such as “Bắt đầu code theo spec và plan này”. An initial feature request or ambiguous “OK” is not that separate instruction.

On that later instruction, the main agent implements the agreed plan using Graphify/Ponytail and project checks. Do not repeat clarification, debate, or approval for already settled decisions. If implementation requires a material change to behavior, scope, or cost, explain the concrete change and obtain the user's decision before the dependent work. Routine details remain autonomous.

Explicit later user instructions changing this workflow take precedence; acknowledge the requested change and do not claim skipped stages were completed.
