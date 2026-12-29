import { AuthorizeDenial, SyncAuthorizeResult } from './types.js';

export function ExtractAmbient<
  TContextIn extends object,
  TContextOut extends object,
>(projector: (htCtx: TContextIn) => TContextOut) {
  return {
    extractAmbient: projector,
  };
}

export function ExtractInputs<
  TContextIn extends object,
  TContextOut extends object,
>(projector: (htCtx: TContextIn) => TContextOut) {
  return {
    extractInputs: projector,
  };
}

export function SanitizeInputs<
  TContextIn extends object,
  TContextOut extends object,
>(projector: (htCtx: TContextIn) => TContextOut) {
  return {
    sanitizeInputs: projector,
  };
}

// preAuthorize is synchronous: a projector returning a Promise does not
// compile (and fails the request with a 500 at runtime).
export function PreAuthorize<
  TContextIn extends object,
  TContextOut extends SyncAuthorizeResult,
>(projector: (htCtx: TContextIn) => TContextOut) {
  return {
    preAuthorize: projector,
  };
}

export function LoadResources<
  TContextIn extends object,
  TContextOut extends object,
>(projector: (htCtx: TContextIn) => TContextOut) {
  return {
    loadResources: projector,
  };
}

// (Any falsy result denies; an object passes, its keys added to the context.)
export function FinalAuthorize<
  TContextIn extends object,
  TContextOut extends object | boolean | AuthorizeDenial,
>(projector: (htCtx: TContextIn) => TContextOut) {
  return {
    finalAuthorize: projector,
  };
}

export function Execute<TContextIn extends object, TUnsafeResponse>(
  projector: (htCtx: TContextIn) => TUnsafeResponse
) {
  return {
    execute: projector,
  };
}

// The projector may take the final lifecycle context as an optional second
// argument (e.g. to redact by caller role); one-parameter projectors work
// unchanged.
export function RedactResponse<TUnsafeResponse, TResponse, TContext = any>(
  projector: (unsafe: TUnsafeResponse, context?: TContext) => TResponse
) {
  return {
    redactResponse: projector,
  };
}
