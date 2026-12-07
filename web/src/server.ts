import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import { apiProxy } from './api-proxy';
import { environment } from './environments/environment';

const browserDistFolder = join(import.meta.dirname, '../browser');

const app = express();
const angularApp = new AngularNodeAppEngine();

/**
 * Cuántos proxies hay delante de este servidor (en Render, 3). Sin él, todos los visitantes parecerían venir de la
 * misma IP y compartirían el cupo de intentos de la API.
 */
const trustProxy = Number(process.env['TRUST_PROXY']);
if (Number.isInteger(trustProxy) && trustProxy > 0) app.set('trust proxy', trustProxy);
app.disable('x-powered-by');

/** Cabeceras de seguridad para todas las respuestas. */
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Ningún otro sitio puede mostrar CanchaYa dentro de un marco (evita engañar con clics superpuestos).
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'; base-uri 'self'; object-src 'none'");
  res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

/**
 * Diagnóstico para medir TRUST_PROXY, como el de la API. Solo existe con IP_DEBUG_TOKEN: sin él, o con otro token,
 * responde 404.
 */
app.get('/_debug/ip', (req, res) => {
  const token = process.env['IP_DEBUG_TOKEN'];
  const given = req.get('x-debug-token') ?? '';
  const valid =
    !!token && given.length === token.length && timingSafeEqual(Buffer.from(given), Buffer.from(token));
  if (!valid) {
    res.status(404).send('Not found');
    return;
  }
  const forwarded = (req.get('x-forwarded-for') ?? '').split(',').map((s) => s.trim()).filter(Boolean).reverse();
  const chain = [req.socket.remoteAddress ?? '', ...forwarded].map((ip) => ip.replace(/^::ffff:/, ''));
  res.json({
    trustProxy: app.get('trust proxy') as unknown,
    ipSegunLaConfiguracionActual: req.ip ?? null,
    candidatos: chain.map((ip, hops) => ({ hops, ip })),
  });
});

app.use(
  '/api',
  apiProxy({
    apiUrl: process.env['API_URL'] || environment.apiUrl,
    internalKey: process.env['INTERNAL_API_KEY'] || null,
  }),
);

/**
 * Serve static files from /browser
 */
app.use(
  express.static(browserDistFolder, {
    maxAge: '1y',
    index: false,
    redirect: false,
  }),
);

/**
 * Handle all other requests by rendering the Angular application.
 */
app.use((req, res, next) => {
  angularApp
    .handle(req)
    .then((response) =>
      response ? writeResponseToNodeResponse(response, res) : next(),
    )
    .catch(next);
});

/**
 * Start the server if this module is the main entry point, or it is ran via PM2.
 * The server listens on the port defined by the `PORT` environment variable, or defaults to 4000.
 */
if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = process.env['PORT'] || 4000;
  app.listen(port, (error) => {
    if (error) {
      throw error;
    }

    console.log(`Node Express server listening on http://localhost:${port}`);
  });
}

/**
 * Request handler used by the Angular CLI (for dev-server and during build) or Firebase Cloud Functions.
 */
export const reqHandler = createNodeRequestHandler(app);
