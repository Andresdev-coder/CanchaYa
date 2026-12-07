import { randomInt } from "node:crypto";

/** Sin 0/O, 1/I/L: letras y números que no se confunden al copiarlos a mano. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const LENGTH = 12;

/**
 * Un código de recuperación nuevo, en grupos de 4: "K7QM-3XRA-9PWD". Con 31 símbolos y 12 posiciones hay unas
 * 10^17 combinaciones; con el límite de intentos, adivinarlo no es posible en la práctica.
 */
export function generateRecoveryCode() {
  const chars = Array.from({ length: LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]);
  return [0, 4, 8].map((i) => chars.slice(i, i + 4).join("")).join("-");
}

/** Como lo escriba la persona: con o sin guiones, espacios o minúsculas, se compara igual. */
export function normalizeRecoveryCode(text: string) {
  return text.toUpperCase().replace(/[^A-Z0-9]/g, "");
}
