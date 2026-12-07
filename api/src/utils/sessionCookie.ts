import type { CookieOptions, Request, Response } from "express";

/**
 * La sesión del dueño o del empleado vive en esta cookie: el JavaScript de la página no la puede leer (HttpOnly),
 * así que un script malicioso no puede robarla. El prefijo __Host- obliga a que sea Secure, de este mismo sitio y
 * para todas sus rutas.
 */
export const SESSION_COOKIE = "__Host-canchaya_sesion";

/** Lo mismo que dura el token. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const OPTIONS: CookieOptions = { httpOnly: true, secure: true, sameSite: "lax", path: "/" };

export function setSessionCookie(res: Response, token: string) {
  res.cookie(SESSION_COOKIE, token, { ...OPTIONS, maxAge: MAX_AGE_MS });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, OPTIONS);
}

/** Lee una cookie de la petición. Express no las interpreta por su cuenta. */
export function readCookie(req: Request, name: string) {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq !== -1 && part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}
