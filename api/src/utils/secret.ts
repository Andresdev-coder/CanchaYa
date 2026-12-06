import { timingSafeEqual } from "node:crypto";

/** Compara dos secretos sin revelar, por el tiempo que tarda, cuántos caracteres acertó quien los probó. */
export function sameSecret(given: string | undefined, expected: string | undefined) {
  if (!given || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
