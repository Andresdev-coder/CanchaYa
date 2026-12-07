/** El código para poner una contraseña nueva, que llega al correo. */
export const PASSWORD_RESET = {
  /** Cuánto sirve el código desde que se pide. */
  codeMinutes: 15,
  /** Intentos fallidos con un mismo código antes de que deje de servir. */
  maxAttempts: 5,
};
