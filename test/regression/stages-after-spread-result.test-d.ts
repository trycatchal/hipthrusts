// An HTPipe result spread into stagesAfter's / HTPipeWithInfer's /
// finishPipe's stages: its phantom state is not a typo, and its stages are
// checked as HTPipe checks them.
import { describe, expectTypeOf, it } from 'vitest';
import {
  HTPipe,
  HTPipeWithInfer,
  RedactResponse,
  finishPipe,
  stagesAfter,
} from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

type User = { id: string };
const Base = HTPipe(
  {
    sanitizeInputs: (u: { params: { id?: unknown } }) => ({
      id: String(u.params.id),
    }),
  },
  {
    preAuthorize: (c: { inputs: { id: string } }) => ({
      principal: { id: c.inputs.id } as User,
    }),
  }
);
const ShowDoc = HTPipe(
  { execute: (c: { principal: User }) => ({ id: c.principal.id, s: 1 }) },
  RedactResponse((u: { id: string }) => ({ id: u.id }))
);
toExpressHandler(
  finishPipe(Base, { finalAuthorize: (c) => !!c.principal.id, ...ShowDoc })
);
toExpressHandler(
  HTPipe(
    Base,
    stagesAfter(Base, { finalAuthorize: (c) => !!c.principal.id, ...ShowDoc })
  )
);
toExpressHandler(
  HTPipeWithInfer(Base, { finalAuthorize: (c) => !!c.principal.id, ...ShowDoc })
);
const BadDoc = HTPipe(
  { execute: (c: { nope: User }) => ({ id: c.nope.id }) },
  RedactResponse((u: { id: string }) => ({ id: u.id }))
);
toExpressHandler(
  // @ts-expect-error - execute reads ctx.nope, but no stage that runs before execute provides it
  HTPipe(
    Base,
    stagesAfter(Base, { finalAuthorize: (c) => !!c.principal.id, ...BadDoc })
  )
);
toExpressHandler(
  // @ts-expect-error - execute reads ctx.nope, but no stage that runs before execute provides it
  HTPipeWithInfer(Base, { finalAuthorize: (c) => !!c.principal.id, ...BadDoc })
);

describe('stages-after-spread-result', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
