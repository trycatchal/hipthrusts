# HipThrusTS: notes for coding agents and AI reviewers

HipThrusTS is a TypeScript library of secure-by-default request handlers for
Node.js APIs (Express, Fastify, Hono, Next.js App Router, tRPC; Zod and
Mongoose helpers). Its whole purpose, per [`SECURITY.md`](./SECURITY.md), is
that an insecure handler **fails to compile**, and that anything the type
system can't catch **fails closed** at run time.

## Commands

pnpm only (via corepack), Node >= 20.

| Command | What it does |
| ------- | ------------ |
| `pnpm install --frozen-lockfile` | install |
| `pnpm typecheck` | type-check src, tests and examples (includes the `*.test-d.ts` type-level tests) |
| `pnpm test` | vitest suite |
| `pnpm lint` / `pnpm format:check` | ESLint / Prettier |
| `pnpm build` | dual ESM + CJS build to `dist/` via tshy |
| `pnpm check:exports` / `pnpm smoke` | exports resolve; every subpath loads from the build |

CI (`.github/workflows/ci.yml`) runs all of these. More in
[`CONTRIBUTING.md`](./CONTRIBUTING.md); architecture in [`docs/`](./docs).

## Layout

- `src/index.ts`: `HTPipe` overloads and the lifecycle-stage helpers.
- `src/types.ts` and the type modules it and `src/index.ts` import: the type
  machinery, which is the product.
- `src/core.ts`, `src/finish-pipe.ts`, `src/lifecycle-functions.ts`: runtime pipeline.
- `src/errors.ts`: `HipError` and its subclasses; adapters map them to HTTP.
- `src/http-adapter.ts` plus one file per framework (`express.ts`, `fastify.ts`,
  `hono.ts`, `next.ts`, `trpc.ts`), and per ODM/validator (`mongoose.ts`, `zod.ts`).
- `test/*.test.ts` run under vitest; `test/*.test-d.ts` are compile-time tests
  (`@ts-expect-error` marks what must NOT compile).

## Rules for changes

- Keep the required-stage guarantee: nothing may make a handler runnable
  without `sanitizeInputs`, `preAuthorize`, `finalAuthorize`, `execute` and
  `redactResponse`.
- Changes to the type machinery or the `HTPipe` overloads need type-level
  tests, including negative ones (`@ts-expect-error`).
- New adapters: own `src/<name>.ts`, a subpath in `tshy.exports`, an optional
  peer dependency, tests, and an example in `examples/`.
- Relative imports in `src/` use explicit `.js` extensions.
- Security reports go through `SECURITY.md`, never public issues or PR comments.

## Merging

- Squash-merge PRs into `main` by default: one commit per PR, titled like
  the PR, with its number.
- Use another merge method only for a specific reason, and say why in the
  PR. The usual one is a merge commit that syncs a long-lived feature
  branch with upstream changes, where its own commits should survive.
- To bring `main` into a PR branch, merge it in rather than rebasing, so
  review threads keep pointing at commits that exist.

## Agent skills

Shared agent skills are packages managed by
[skill-solidly](https://github.com/heyhoomin/skill-solidly): `skill-solidly.yml`
lists them and chooses which skills agents see. The packages are checked out
as submodules under `skill-solidly/packages/` (never edit those), and
`skill-solidly sync` writes the wrappers in `.claude/skills/` and
`.agents/skills/`, and the vendored workflows `skill-solidly.yml` maps
(`.github/workflows/review-loop-claude-review.yml`): never edit those by
hand either. Run `skill-solidly sync --frozen` to fetch them. Open PRs
with the `file-pr` skill, which starts the review loop; handle review rounds
with `review-round`.

## Code Review Rules

Every AI reviewer reads this section: the Claude reviewer (reviewer-claude in
heyhoomin/skills, run by `.github/workflows/claude-review.yml`) and Codex (`@codex review`).

**Focus: correctness and security.** A missed security bug matters more here
than in most code, because users rely on this library to make security
review mechanical.

- **Review only what the PR introduces or touches.** Label a real bug the PR
  didn't cause as pre-existing; it never blocks.
- **Blocking** means one of these:
  - a **lifecycle bypass**: a handler that compiles, or runs, without one of
    the required stages actually executing, or with a stage's result ignored
    (for example an authorizer's `false` or a thrown error not stopping the
    request, or a falsy-but-not-`false` value treated as allowed);
  - a **fail-open path**: an error, a rejected promise, a missing value or an
    unexpected type that lets the request continue instead of failing closed;
  - **unvalidated data** reaching `ctx.inputs` or a query: a Zod or Mongoose
    helper letting through unknown keys, operator objects (`$where`, `$ne`, …),
    prototype keys (`__proto__`, `constructor`) or the wrong type;
  - **redaction gaps**: a response, error body or header that can carry
    fields `redactResponse` didn't produce, or internal details (stack
    traces, messages of non-`HipError` errors) leaking to the client;
  - a **type-level hole**: a change to the type machinery or the `HTPipe`
    overloads that widens what compiles (a missing required stage, or an
    unmet dependency, no longer an error) without a test proving it still
    fails. What matters is that the code is rejected, not the error's
    wording or type name: a change may replace `HipDepNotMet` and similar
    marker types with plain-English messages;
  - a **correctness bug** in runtime behavior, a broken public API or
    subpath export, or a CJS/ESM build break CI wouldn't catch.
- Everything else is a nit. Post at most five nits.
- **Skip what CI enforces:** formatting, lint, type errors, failing tests.
- **Cite `path:line` and evidence** for every finding: the code, or the
  handler or input that breaks it. A short snippet that compiles when it
  shouldn't is the best evidence for a type-level finding.
- **Report a bug class once, listing every instance in the PR.**
- **Don't repeat** a finding already raised on the PR, by you or another
  reviewer, open or resolved, unless a later commit brought the defect back.
- **Not findings:** use of `any` / `{}` at inference boundaries (allowed by the
  ESLint config on purpose); escape hatches the docs already warn about
  (`NoopPreAuth`, `NoopFinalAuth`) used where the docs allow them; missing
  tests for docs-only or workflow-only changes.
- Never put exploit details for an unreleased vulnerability in a public
  comment beyond what is needed to fix it; point to `SECURITY.md` instead.
