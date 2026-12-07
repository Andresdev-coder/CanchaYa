/** Donde antes se guardaba el token de la sesión. Ahora la sesión vive en una cookie que el JavaScript no puede leer. */
const LEGACY_KEY = 'canchaya_token';

/** Borra el token que versiones anteriores dejaban en el navegador. */
export function clearLegacySession() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(LEGACY_KEY);
  } catch {
    /* sin almacenamiento disponible: nada que borrar */
  }
}
