// The sync stage helpers that store a value under a key, and a way to run
// one. Built from a given copy of the library: the fallback tests load a
// fresh one, and the replaced-global fixture loads it in a child process.
type Hip = typeof import('../../src/index.js');

export type StoredValueSite = {
  name: string;
  stage:
    | 'extractAmbient'
    | 'extractInputs'
    | 'sanitizeInputs'
    | 'redactResponse';
  build: (projector: (value: any) => any) => any;
  // The 500's detail.reason when the projector returns a Promise.
  reason: string;
};

export function storedValueSites(hip: Hip): StoredValueSite[] {
  const projector = (
    name: string,
    stage: StoredValueSite['stage'],
    build: StoredValueSite['build']
  ): StoredValueSite => ({
    name,
    stage,
    build,
    reason: `${stage} projector returned a Promise (${name}); projectors must be synchronous`,
  });
  const slice = (
    name: string,
    build: StoredValueSite['build']
  ): StoredValueSite => ({
    name,
    stage: 'sanitizeInputs',
    build,
    reason:
      'sanitizeInputs slice "body" returned a Promise; slices must be synchronous',
  });
  return [
    projector('ExtractAmbientTo', 'extractAmbient', (p) =>
      hip.ExtractAmbientTo(p, 'out')
    ),
    projector('ExtractAmbientFromTo', 'extractAmbient', (p) =>
      hip.ExtractAmbientFromTo('x', p, 'out')
    ),
    projector('ExtractInputsTo', 'extractInputs', (p) =>
      hip.ExtractInputsTo(p, 'out')
    ),
    projector('ExtractInputsFromTo', 'extractInputs', (p) =>
      hip.ExtractInputsFromTo('x', p, 'out')
    ),
    projector('SanitizeInputsTo', 'sanitizeInputs', (p) =>
      hip.SanitizeInputsTo(p, 'out')
    ),
    projector('SanitizeInputsFromTo', 'sanitizeInputs', (p) =>
      hip.SanitizeInputsFromTo('x', p, 'out')
    ),
    slice('SanitizeInputsSlices (only slice)', (p) =>
      hip.SanitizeInputsSlices({ body: p })
    ),
    slice('SanitizeInputsSlices (one of two slices)', (p) =>
      hip.SanitizeInputsSlices({ query: (q: any) => q, body: p })
    ),
    projector('RedactResponseTo', 'redactResponse', (p) =>
      hip.RedactResponseTo(p, 'out')
    ),
    projector('RedactResponseFromTo', 'redactResponse', (p) =>
      hip.RedactResponseFromTo('x', p, 'out')
    ),
  ];
}

// Runs a handler whose site stage is the helper built around `projector`.
// Returns the lifecycle's error, or the value the helper stored (wrapped,
// since an async function resolving to a thenable would call its `then`)
// and whether execute ran.
export async function runSite(
  hip: Hip,
  site: StoredValueSite,
  projector: (value: any) => any
): Promise<{ error?: unknown; stored?: unknown; executed: boolean }> {
  let seen: any;
  let executed = false;
  const handler = hip.HTPipe(site.build(projector), {
    sanitizeInputs: (unsafe: any) => unsafe,
    preAuthorize: () => true,
    finalAuthorize: () => true,
    execute: (ctx: any) => {
      executed = true;
      seen = ctx;
      return { secret: 'payload' };
    },
    redactResponse: (unsafe: any) => unsafe,
    [site.stage]: undefined,
  } as any);
  let result: any;
  try {
    result = await hip.executeHipthrustable(
      hip.withDefaultImplementations(handler as any),
      {}
    );
  } catch (error) {
    return { error, executed };
  }
  const key = site.name.startsWith('SanitizeInputsSlices') ? 'body' : 'out';
  // execute sees ambient under `ambient` and sanitized inputs under
  // `inputs`; a redactor's output is the response.
  const holder =
    site.stage === 'redactResponse'
      ? result.response
      : site.stage === 'extractAmbient'
        ? seen.ambient
        : seen.inputs;
  return { stored: holder[key], executed };
}
