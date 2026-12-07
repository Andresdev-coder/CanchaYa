import express, { type Request, type Response, type Router } from 'express';

/**
 * Lo que el navegador manda a /api/... se reenvía a la API desde este servidor. Así, para el navegador la API es
 * del mismo sitio que la página, y la cookie de la sesión funciona en todos los teléfonos (Safari bloquea las
 * cookies entre dominios distintos de onrender.com).
 *
 * Solo pasan las rutas privadas. Lo público (la página de reservas) va directo a la API.
 */
const PRIVATE_ROOTS = new Set(['admin', 'auth', 'billing', 'bookings', 'courts', 'establishment', 'users']);

/** Lo que se copia del navegador a la API, y de la API al navegador. Nada más (por ejemplo, nunca otras cookies). */
const REQUEST_HEADERS = ['accept', 'content-type', 'cookie', 'x-canchaya'];
const RESPONSE_HEADERS = ['content-type', 'retry-after', 'ratelimit', 'ratelimit-policy'];

/** Render apaga la API cuando no se usa, y despertarla puede tardar casi un minuto. */
const TIMEOUT_MS = 90_000;

export interface ApiProxyOptions {
  apiUrl: string;
  /** Con la clave interna, la API cree la IP del visitante que se le manda en X-Client-IP. */
  internalKey: string | null;
}

export function apiProxy({ apiUrl, internalKey }: ApiProxyOptions): Router {
  const router = express.Router();

  router.use(express.raw({ type: () => true, limit: '200kb' }), async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const root = req.path.split('/')[1] ?? '';
    if (!PRIVATE_ROOTS.has(root)) {
      res.status(404).json({ message: 'Ruta no encontrada' });
      return;
    }

    const headers = new Headers();
    for (const name of REQUEST_HEADERS) {
      const value = req.get(name);
      if (value) headers.set(name, value);
    }
    if (internalKey) {
      headers.set('x-internal-key', internalKey);
      if (req.ip) headers.set('x-client-ip', req.ip.replace(/^::ffff:/, ''));
    }

    const hasBody = !['GET', 'HEAD'].includes(req.method) && Buffer.isBuffer(req.body) && req.body.length > 0;
    let upstream: globalThis.Response;
    try {
      upstream = await fetch(`${apiUrl}${req.url}`, {
        method: req.method,
        headers,
        body: hasBody ? new Uint8Array(req.body as Buffer) : undefined,
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      res.status(502).json({ message: 'No pudimos conectar con el servidor. Inténtalo de nuevo en un momento.' });
      return;
    }

    res.status(upstream.status);
    for (const name of RESPONSE_HEADERS) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    const cookies = upstream.headers.getSetCookie();
    if (cookies.length > 0) res.setHeader('set-cookie', cookies);
    res.send(Buffer.from(await upstream.arrayBuffer()));
  });

  return router;
}
