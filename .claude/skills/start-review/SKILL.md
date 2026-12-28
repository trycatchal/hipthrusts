---
name: start-review
description: Start the PR review loop on an open PR. Triggers round 1 (one
  @-mention comment per enabled reviewer), then watches the PR so the
  review-round skill runs when the round comes back. Use right after a PR is
  opened (for example as file-pr's `after_open`), or to put an existing PR
  through the loop.
disable-model-invocation: true
---
<!-- skill-solidly:generated begin -->
Read skill-solidly/packages/heyhoomin-skills/skills/review-loop/start-review/SKILL.md and follow it. This wrapper only binds its parameters.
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
