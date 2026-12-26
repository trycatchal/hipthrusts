---
name: review-round
description: Process one finished round of the PR review loop on a PR you filed,
  and start the next. Waits until every enabled reviewer (CodeRabbit, Claude,
  Codex) has answered the round's @-mention triggers or timed out, collects
  every finding, fixes or punts each one with the review-address-or-punt skill
  (asking the developer only when a finding changes the premise of a recorded
  decision), replies on every thread, pushes, posts the round summary, and
  either triggers the next round or stops (converged, or the `round_cap` cap).
  Use after start-review, or whenever a PR's review round has come back.
---
<!-- skill-solidly:generated begin -->
Read skill-solidly/packages/heyhoomin-skills/skills/review-loop/review-round/SKILL.md and follow it. This wrapper only binds its parameters.
Package: review-loop, installed at skill-solidly/packages/heyhoomin-skills/skills/review-loop (paths the skill gives relative to its package start there).

Bindings (resolved by skill-solidly; the skill refers to these by name):
- base_branch: main
- issue_tracker: github
- round_cap: 5
- reviewers: claude, codex, coderabbit
- claude_reviewer: skill-solidly/packages/heyhoomin-skills/skills/reviewer-claude
- extra_patterns: (none: the skill uses its own default behaviour)
- triage_reference: skill-solidly/packages/michael-denyer-pstack-claude/plugins/pstack/skills/poteto-mode/references/bugbot-triage.md
A bound skill reads its own bindings from skill-solidly/resolved.json (bindings → its package) when it runs.
<!-- skill-solidly:generated end -->
<!-- Notes for this repo go below this line; skill-solidly never changes them. -->
