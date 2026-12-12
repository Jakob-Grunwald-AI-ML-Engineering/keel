import { InvariantError } from "@keel-kit/result";
import { ownScope } from "./own-scope.ts";

// The default scope is the scope of this package's own name. The workspace check holds every keel
// package name to the scope in dev-config's keel.json, so this reads that fact without a runtime
// dependency on dev-config.
function keelScope(): string {
  const scope = ownScope();
  if (scope === undefined)
    throw new InvariantError("consumer-check: its own package name carries no scope");
  return scope;
}

/** The npm scope keel publishes under, for example "@keel-kit". */
export const KEEL_SCOPE: string = keelScope();

/** The package name in the scope, for "result" or "@keel-kit/result" alike. */
export function scopedName(name: string, scope: string = KEEL_SCOPE): string {
  return name.startsWith("@") ? name : `${scope}/${name}`;
}

export function inScopes(name: string, scopes: readonly string[]): boolean {
  return scopes.some((s) => name.startsWith(`${s}/`));
}
