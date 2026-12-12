// The result package's ok and err, for the modules keel-unlink and the bins' launcher run on. keel-link
// can replace the installed @keel-kit/result with a checkout that does not load, and keel-unlink must
// still run to put it back, so these modules import the result package for its types only (erased at
// run time) and build the same plain objects here.

import type { Err, FailureBase, Ok } from "@keel-kit/result";

export function ok<T>(value: T): Ok<T> {
  return { ok: true, value };
}

export function err<E extends FailureBase>(error: E): Err<E> {
  return { ok: false, error };
}
