---
name: file-pr
description: Open a pull request the way this repo expects. Pushes the branch,
  links the issue (per `issue_tracker`, or the skill bound to `issue_linker`),
  writes the body with the skill bound to `pr_body` plus a Decisions section
  that reviewers must respect, opens the PR into `base_branch`, then runs the
  skill bound to `after_open` (for example a review loop). Use whenever you open
  a PR.
---
<!-- skill-solidly:generated begin -->
Read skill-solidly/packages/heyhoomin-skills/skills/file-pr/SKILL.md and follow it. This wrapper only binds its parameters.
Package: file-pr, installed at skill-solidly/packages/heyhoomin-skills/skills/file-pr (paths the skill gives relative to its package start there).

Bindings (resolved by skill-solidly; the skill refers to these by name):
- base_branch: main
- issue_tracker: github
- issue_linker: (none: the skill uses its own default behaviour)
- pr_body: skill-solidly/packages/mattpocock-skills/skills/engineering/pr
- after_open: skill-solidly/packages/heyhoomin-skills/skills/review-loop/start-review
A bound skill reads its own bindings from skill-solidly/resolved.json (bindings → its package) when it runs.
<!-- skill-solidly:generated end -->
<!-- Notes for this repo go below this line; skill-solidly never changes them. -->
