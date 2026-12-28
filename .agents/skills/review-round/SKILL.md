---
name: review-round
description: Process one finished round of the PR review loop on a PR you filed,
  and start the next. Waits until every reviewer the round triggered has
  answered or timed out (of the enabled reviewers, those in `first_round_only`,
  by default CodeRabbit, review only the first round of each count, and the rest
  every round), collects every finding, fixes or punts each one with the
  review-address-or-punt skill (asking the developer only when a finding changes
  the premise of a recorded decision), replies on every thread, pushes, posts
  the round summary, and either triggers the next round or stops (converged, or
  `round_cap` rounds counted). New work pushed mid-loop restarts the count, so
  every review fix must be committed with a subject starting `review:`. Use
  after start-review, or whenever a PR's review round has come back.
---
<!-- skill-solidly:generated begin -->
Read skill-solidly/packages/heyhoomin-skills/skills/review-loop/review-round/SKILL.md and follow it. This wrapper only binds its parameters.
Package: review-loop, installed at skill-solidly/packages/heyhoomin-skills/skills/review-loop (paths the skill gives relative to its package start there).

Bindings (resolved by skill-solidly; the skill refers to these by name):
- base_branch: main
- issue_tracker: github
- round_cap: 5
- reviewers: claude, codex, coderabbit
- first_round_only: coderabbit
- defer_nits_from_round: 3
- claude_reviewer: skill-solidly/packages/heyhoomin-skills/skills/reviewer-claude
- extra_patterns: (none: the skill uses its own default behaviour)
- followup_filer: (none: the skill uses its own default behaviour)
- micro_criteria: (none: the skill uses its own default behaviour)
- merge_skill: (none: the skill uses its own default behaviour)
- triage_reference: skill-solidly/packages/michael-denyer-pstack-claude/plugins/pstack/skills/poteto-mode/references/bugbot-triage.md
A bound skill reads its own bindings from skill-solidly/resolved.json (bindings → its package) when it runs.
<!-- skill-solidly:generated end -->
<!-- Notes for this repo go below this line; skill-solidly never changes them. -->
