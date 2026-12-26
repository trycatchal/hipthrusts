# Spike: HTPipe only assembles; a thin helper does the inference

Branch `claude/split-assembly-x7k2`, forked from the rebuild branch
`claude/elegant-ritchie-lklscd` at `c7c38ee`. It reuses that branch's
`pipe-state.ts` (the state fold, the context computation, the sentences)
unchanged, except for additions.

## Recommendation

Take the split. On the same tests:
- It fails open nowhere: 0 of 1,804 matrix cases, and none of the
  regression expectations.
- It needs no changes in the private app that uses hipthrusts.
- It removes the 16 generated overloads and `finish-pipe.ts`: 28% less code
  in the typing modules, before deleting the union and maybe-stage machinery
  the refusals made dead.
- Its errors are as good or better, and always sit on the argument that
  causes them.

Its cost:
- Type checking costs more, but not grossly: about 1.1 to 1.7× the rebuild,
  and linear in the number of arguments.
- An unannotated inline stage inside `HTPipe` is now an error that says to
  use `extendPipe`. The private app has no such stage.

## What the spike is

```ts
// HTPipe: assembly only. Fragments with declared stage types, partial or
// complete; one variadic signature (no overloads); all the checking.
const Base = HTPipe(Auth, San);

// extendPipe: types the stages from the pipe (and from each other, in
// lifecycle order), checks nothing, returns HTPipe(pipe, stages).
const endpoint = extendPipe(Base, {
  loadResources: async (c) => ({ doc: await getDoc(c.inputs.id) }),
  finalAuthorize: (c) => c.doc.ownerId === c.principal.id,
  execute: (c) => c.doc,
  ...RedactWith(schema),
  responseMeta: { status: 200 },
});

// stagesAfter: the same typing, but returns only the typed fragment.
const LoadDoc = stagesAfter(Base, { loadResources: async (c) => ({ doc: … }) });
HTPipe(Base, LoadDoc, RequireOwner, Exec, Redact);

// ContextAt: the context a stage of that kind gets after the pipe.
const load = async (c: ContextAt<typeof Base, 'loadResources'>) => …;

// finishPipe: deprecated alias of extendPipe.
// PipeContext<P>: deprecated alias of ContextAt<P, 'finalAuthorize'>.
```

The names are working names; the terminology discussion is still open.

**Refused, each with a sentence that says what to write instead:**
- a stage that may be undefined (`?:`, `Partial`, `| undefined`,
  `flag ? f : undefined`);
- a stage typed as a union of functions;
- a union-typed fragment argument;
- an index-signature fragment;
- a stage typed `any`;
- a context parameter typed optional or as a union.

The union-return idiom `{ doc } | {}` is kept.

**Files:**
- `src/index.ts`: `HTPipe`'s one signature.
- `src/extend-pipe.ts`: the helpers.
- `src/pipe-state.ts`: added `Refused`, `StatesBefore`, `ArgErrAt`,
  `ArgChecks` and `AssembledPipe`.
- `test/split/split.test-d.ts`: the split's own tests (`pnpm typecheck:split`).

## Correctness

### Stage-shape matrix

These are the rebuild branch's 1,804 cases, checked under both srcs
(`scripts/matrix-verdicts.mjs`).

| outcome | cases |
|---|---|
| same sentence | 370 |
| both reject, with different wording | 138 |
| both reject; the sentence here is a refusal | 773 |
| refused here; the rebuild compiles it | 179 |
| stricter here (the rebuild's own `known:` gaps) | 3 |
| both compile | 341 |
| **fails open here** | **0** |

- **Refused here; the rebuild compiles it (179):** the control rows of the
  refused shapes. Also the rebuild's `dep-opt`, `dep-undef` and `dep-union`
  rows (a context parameter typed `c?:`, `| undefined` or as a union), and
  `any`-typed stages.
- **Stricter here (3):** a trailing stage typed `never` or `any`, which the
  rebuild lists as a known hole.
- **Both reject, with different wording (138):** mostly the same meaning
  said more precisely here. For example, the rebuild says "reads
  ctx.valueOf, but no stage provides it with a compatible type"; the spike
  says "context parameter is not typed as an object". Some rows differ only
  in "this preAuthorize" vs "a preAuthorize stage".

### Regression tests

These are the rebuild branch's 129 test files at `c7c38ee`, against this
src (`scripts/compare-upstream.mjs`). The baseline is each file against the
rebuild's own src.
- 61 files behave as on the rebuild.
- Every expected error that is now missing is accounted for. None fails
  open:
  - **Reported at the adapter instead of at the `finishPipe` call:** a
    reserved `defer`, an async `preAuthorize`, an `etag` returning a number,
    a functional `responseMeta` returning a bad status, a trailing redactor
    that doesn't fit, and a union stage in the trailing handler. The helper
    checks nothing by design. I checked each one at the adapter.
  - **Allowed by design:** `sanitizeInputs` in the stages after a pipe,
    because `stagesAfter` serves middle positions too.
  - **The spike is more precise:** two trailing-stage cases the rebuild
    rejected although nothing reads the key, and one false TS2339 in a
    generic helper.
  - **Edge cases:** a lone argument typed `never` is reported at the adapter.
    `HTPipe.bind(null)` gets no message.
  - **By design:** inline-stage tests expected TS7006 where the spike reports
    its own sentence plus TS7006.
- **New errors:**
  - refusals: 267;
  - inline stages in `HTPipe`, a design choice: 169;
  - the remaining 23: tests that name the rebuild's internals, such as
    `typeof HTPipe<T>` and 2 exports that were removed; inline reads after
    a refused union pipe; and the holes below;
  - two holes in the rebuild that are now closed. In one, a spread over an
    array-spread result, which the rebuild's own test marks as
    "compiles (hole)", is now rejected.
- **Runtime:** vitest passes 1224 of 1224. The runtime is unchanged.

## Error messages, side by side

The same 12 defects under both srcs.

| defect | rebuild | spike |
|---|---|---|
| a declared stage reads a key nothing provides | "finalAuthorize reads ctx.doc, but no stage … provides it" | same |
| a trailing inline stage reads a key that doesn't exist | TS2339 on the property | same |
| async preAuthorize in the trailing handler | sentence at the call (twice: TS2345 + TS2684) | the same sentence, once, at the adapter |
| no finalAuthorize | sentence at the adapter | same |
| execute's output doesn't fit the redactor | tsc's own "Argument of type …" | "redactResponse takes unsafe as an object, but execute returns number" |
| reserved `defer` | sentence at the call (twice) | sentence once, at the adapter |
| optional stage | accepted | refusal sentence, on the argument |
| union-typed fragment | accepted | refusal sentence, on the argument |
| unannotated inline stage in HTPipe | inferred | "a stage in this HTPipe call has an unannotated parameter … use extendPipe(pipe, { … }) or stagesAfter …" + TS7006 |
| typo in the trailing handler | TS2561, which names a 300-character internal type | "exectue is not a stage or responseMeta, so it would be ignored; check its spelling (the stages: …)" |
| a re-provided key with an incompatible type | sentence, on the argument | same, on the argument |
| a stage with an extra required parameter | sentence, on the argument | same, on the argument |

The spike doesn't yet suggest a correction ("Did you mean …?") for a typo.

## The private app

I read it and type-checked it locally; nothing from it is in this repo.
- It needs no changes. All its `HTPipe` arguments are named fragments or
  factory calls, and none is an inline object. Every `finishPipe` call is
  `(pipe, { inline stages, ...redactor, responseMeta })`.
- With the spike's build in place of 1.4.0, `tsc` reports exactly the same
  errors as with 1.4.0 and with the rebuild: 96 errors, all from generated
  modules that aren't present, unrelated to hipthrusts.
- I compiled a probe file against the app's real shared fragments. It
  compiled the three valid shapes (`finishPipe`, `extendPipe`, and
  `stagesAfter` + `HTPipe`). It rejected five defects, each with its
  sentence: a phantom key, a missing finalAuthorize, an async preAuthorize,
  an execute/redactor mismatch, and a shared gate reading params that
  nothing sanitizes.

## Performance (tsc instantiations)

| | 1.4.0 (main) | rebuild | spike |
|---|---|---|---|
| private app, whole project | 2.41M | 3.16M | 3.49M |
| bench: 10 endpoints | 95k | 453k | 345k |
| bench: 70 endpoints | 473k | 810k | 964k |
| per added endpoint | ~6k | ~6k | ~10k |
| one HTPipe call, 4 / 8 / 16 / 32 arguments | (fails past 8) | 375k / 384k / 375k / 416k | 229k / 238k / 257k / 303k |

- The cost is linear in the argument count. A first version was quadratic;
  the states before each argument are now folded once per call.
- Check time is within noise on the app: 17 to 21 s for all three.
- Run `pnpm bench:types --src <src dir> --label <name>`.

## Code size (lines)

| | rebuild | spike |
|---|---|---|
| index.ts | 1,629 | 857 |
| pipe-state.ts | 2,030 | 2,152 |
| finish-pipe.ts / extend-pipe.ts | 772 | 232 |
| gen-htpipe-overload.mjs | 80 | none |
| **total** | **4,511** | **3,241** |

`pipe-state.ts` still carries the union-combination cap, the maybe-stage
tracking, and part of the union fold. The refusals made them unreachable, but
I haven't deleted them yet: by estimate, several hundred more lines can go.

## Gaps

- `HTPipe(neverFragment)` alone, and `HTPipe.bind(…)`, are reported only at
  the adapter.
- Overloaded stages are checked against their last signature, as tsc infers
  them. They aren't refused: tsc can't tell one signature from several
  reliably.
- An unannotated inline stage in `HTPipe` loses its context entirely, so tsc
  also reports TS7006 next to the sentence. A per-argument check that
  depends on earlier arguments stops tsc from inferring the tuple.
- The rebuild's tests that name its internals (`HipTrailingDepNotMet`,
  `typeof HTPipe<T>`, the over-16-arguments type) don't apply.

## Following the rebuild branch

```sh
pnpm compare:upstream   # fetch the rebuild branch, run its tests against this src,
                        # write .upstream/report.md (by file) and .upstream/matrix.md
node scripts/compare-upstream.mjs --ref <any ref>   # another branch or commit
node scripts/compare-upstream.mjs --ref HEAD --absolute --tests test/split  # this branch's own sentences
```

## Update: against the rebuild at `6a1bd32`

Since the first version of this write-up, the spike has had these changes:
- **Ported from the rebuild:** its `Need` fix (strips `null | undefined`)
  and its `ResultOf` fix. Without the `Need` fix, 72 full-matrix cases were
  accepted here but rejected there: a stage replaced on a pipe result whose
  context is `c?:` or `| undefined`.
- **`extendPipe` now reports at its call** what `HTPipe` would report at an
  argument: a chain or same-kind clash, a stage that isn't a function, an
  arity problem. It also reports an async `preAuthorize`, a contribution
  named like a reserved key, and a functional `responseMeta` that returns no
  response metadata. These reuse HTPipe's checks; the helper adds none of
  its own.
- **After a failed `extendPipe` call,** the adapter says the call failed.
  Before, it claimed that stages were missing.

### Full matrix

`gen-stage-shape-matrix.mjs --check-against <main src>` on all 7,170 cases,
for both trailing targets:

| | rebuild, finishPipe | spike, finishPipe | rebuild, HTPipe | spike, HTPipe |
|---|---|---|---|---|
| rejected by 1.x, accepted here (a check lost) | 0 | 0 | 0 | 0 |
| defect cases the rebuild rejects and the spike accepts | | 0 | | 0 |
| defect cases the spike rejects and the rebuild accepts | | 248 | | 205 |
| controls that don't compile | 0 | 245 | 0 | 245 |

- **Defect cases only the spike rejects** are all of the `dep-union`
  defect: a context parameter typed as a union of objects, which the spike
  refuses.
- **The 245 failing controls** are all controls of the refused shapes:
  maybe-undefined (`or-undef`, `optional`, `partial`, `cond-undef`,
  `nested-optional`, and the `+maybe` combinations), index signatures, union
  of functions combined with union returns, and a union-typed trailing
  handler that may be undefined. None is a control of any other shape.
- **Sentence mismatches:** 3,786 cases don't have the rebuild's EXPECT
  sentence. All but 13 are cases of a refused shape or a refused defect
  (`any`/`unknown` value, optional or union context). Those 13 are
  overloaded stages: still rejected, with a different first message.

### Regression tests at `6a1bd32`

130 files; 68 behave as on the rebuild.

**Valid code the rebuild compiles that the spike rejects:**
- 105 refusals;
- 157 unannotated inline stages in `HTPipe`;
- 181 refused shapes in the matrix files;
- 16 others, all consequences of those two choices or tests of internals.
  Examples: a `finishPipe` stage that reads a key after a refused or
  inline-broken pipe, and `typeof HTPipe<T>`.

Two "others" are holes the rebuild's own tests mark ("compiles (hole)",
"EXPECT error") and that the spike closes.

**Expected errors the spike lacks (8):**
- **Allowed by design:** `extractAmbient`, `extractInputs` and
  `sanitizeInputs` in the stages after a pipe (×4).
- **Edge cases:** a lone argument typed `never` is reported at the adapter;
  `HTPipe.bind(null)` gets no message.
- **Fixed since that run:** a functional `responseMeta` with a bad status
  (×2) is now reported at the call.

### Where errors appear (finishPipe, same code on both)

| mistake | rebuild (6a1bd32) | spike |
|---|---|---|
| a shared fragment's unmet dep, in a partial pipe or spread into the handler | at the adapter: "finalAuthorize reads ctx.doc, but no stage that runs before finalAuthorize provides it" | same, same place |
| a trailing inline etag returns a number | at the handler object: "etag returns number, but an etag stage must return …"; at the adapter: "this finishPipe call has a type error (reported at the call) …" | same at the handler object; at the adapter: "this extendPipe call has a type error (reported at the call) …" |
| a trailing inline execute doesn't fit the redactor | at the adapter: "redactResponse reads unsafe.id as string, but execute returns it as number" | same, same place |
| async preAuthorize | at the handler object: "preAuthorize must be synchronous …"; follow-on at the adapter | same |
| typo'd stage key | at the key: TS2561 naming `FinishTpl<…>`; at the adapter: "no finalAuthorize stage" | at the key: "finalAuthorise is not a stage or responseMeta, so it would be ignored; check its spelling (the stages: …)"; adapter same |

### Performance at `6a1bd32`

| | rebuild | spike |
|---|---|---|
| private app, whole project | 3.51M | 3.54M |
| bench: 10 / 70 endpoints | 312k / 866k | 355k / 1,017k |
| per added endpoint | ~9.2k | ~11.0k |
| one HTPipe call, 4 / 8 / 16 / 32 arguments | 231k / 240k / 249k / 290k | 230k / 239k / 258k / 305k |

Both are linear, and the spike costs about 1.2× per endpoint.

The private app still needs no changes: the same 96 pre-existing errors
with either build.
