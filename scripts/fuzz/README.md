# Type-checker-vs-runtime fuzzer

Generates small handlers, type-checks each against a hipthrusts checkout,
and runs it through the express adapter on that checkout's runtime. It
records what every stage actually gets and compares that with the type the
stage declares. If a handler is accepted but a stage gets something its
type doesn't allow, the handler is **unsound**. It is a **fail-open** when
an authorizer that got such a value passed. If a handler is rejected but no
combination of its values gives any stage a disallowed value, that is a
**false-rejection** candidate. Known refusals (the sentences listed in
`classify.mjs`) are classed apart.

```sh
pnpm fuzz --target <checkout> [--baseline <checkout>] [--seed N] [--count M] \
  [--time <s>] [--only <feature>] [--out <dir>] [--shrink-max N] [--no-shrink] \
  [--predict-refusals]
pnpm fuzz:smoke   # fixed seed, 400 cases, no shrinking; exit 1 on any unsound case
```

- `--target`: a checkout with `src/` and `node_modules` (default `.`). Its
  types come from `src/`. Its runtime is `dist/esm` if that is newer than
  `src`; otherwise `src/*.ts` is transpiled into a temp dir. The API is
  detected: `finishPipe`, or `extendPipe` when `src/extend-pipe.ts` exists.
- `--baseline`: each shrunk finding is also run on this checkout and
  reported as pre-existing or as a regression.
- `--only <feature>`: generate only cases with that grammar feature (see
  `FEATURES` in `grammar.mjs`), for example `to-union-var`, `zod-du`,
  `composed-extractor` or `res-pattern-index`.
- `--predict-refusals`: classify every case with one of five shapes as
  `refused-predicted:<shape>`, whatever the target's verdict: a stage that
  may be undefined, a union of functions, a union of fragments, a context
  parameter typed as a union, a stage typed `any`, in an HTPipe call and
  as the types see them (`flag ? Const : {}` is typed `{}`, so neither it
  nor its stages are predicted; nor is `responseMeta`; see `predict.mjs`). For
  a campaign on a checkout that doesn't refuse them yet. findings.md counts
  them by shape, by verdict, and by the class they would otherwise have had.
- Output: `findings.md`, `findings.json`, and `repros/NNN-*.ts` (the shrunk
  case, importing `hipthrusts`) with `NNN-*.mjs` (a standalone runtime demo
  that runs it with the branch choices that show the problem).

Case ids are `<seed>-<index>`, plus `.<attempt>` for `--only` picks. The
same id always generates the same case, so a run's ids can be re-run
against another checkout.

Files: `grammar.mjs` (the generator), `types.mjs` (the type model:
rendered as TS, as runtime inhabitants, as guards, and as zod), `render.mjs`,
`check.mjs` (the type verdicts: worker threads, many cases per program),
`run.mjs` (the runtime oracle), `classify.mjs`, `predict.mjs`, `shrink.mjs`, `report.mjs`
and `cli.mjs`.

What the oracle can't see:

- Values outside each type's small set of inhabitants.
- Combinations past the cap. Above it, combinations are sampled; findings
  are confirmed with a larger cap.
- An index-signature key's values when the key is one the reader also
  names. Each index signature is checked over the other keys only.
- Problems no stage observes.
- The first sanitizer's input when no `extractInputs` ran. That is the
  request, which the types don't check, as documented.

## The ratchet

```sh
pnpm fuzz:ratchet --target <checkout>            # compare with the baseline
pnpm fuzz:ratchet --target <checkout> --record   # write the baseline
```

A fixed set of ids (`SEEDS` × `COUNT` in `ratchet.mjs`: seeds 4242, 777,
31337 and 2026, 2500 ids each), each classified as a campaign classifies
it, with the target's own verdicts (no `--predict-refusals`) and no
shrinking. `ratchet-baseline.json` records each id's class and each
finding's root-cause group (its pre-shrink group: the class, the check
that made it, the kind of stage that got the bad value, and the case's
provider / reader / slot features). The run fails if an id is now
unsound or accepted-fault and was neither (or is now the worse of the
two, or a fail-open), or a finding is in a group the baseline doesn't
have, unless every id in that group came from a worse class (an unsound
case that now fails with a 500 forms a new accepted-fault group). It
prints the ids that improved and the other changes. It takes about 7
minutes.
