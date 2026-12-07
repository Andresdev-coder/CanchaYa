import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { catchError, throwError } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService } from './auth';

/** Por aquí el servidor de la web reenvía a la API lo privado (ver src/api-proxy.ts). */
export const PRIVATE_API = '/api';

/** Rutas de la sesión misma: un 401 en ellas no significa que una sesión abierta se venció. */
const SESSION_ROUTES = /\/auth\/(login|register|recover|logout|me)$/;

/**
 * Lo privado (todo menos /public) va por el servidor de la web, que lleva la cookie de la sesión. El token nunca
 * pasa por el JavaScript de la página. Si la API dice que la sesión ya no sirve, se cierra.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const api = environment.apiUrl;
  const isPrivate = req.url.startsWith(`${api}/`) && !req.url.startsWith(`${api}/public/`);
  // En el servidor no hay sesión que mandar (las páginas privadas solo se arman en el navegador).
  if (!isPrivate || !isPlatformBrowser(inject(PLATFORM_ID))) return next(req);

  const auth = inject(AuthService);
  const request = req.clone({
    url: PRIVATE_API + req.url.slice(api.length),
    // Prueba ante la API de que la petición viene de esta aplicación y no de un formulario de otro sitio.
    setHeaders: { 'X-CanchaYa': '1' },
  });

  return next(request).pipe(
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse && err.status === 401 && auth.me() && !SESSION_ROUTES.test(req.url)) {
        auth.logout();
      }
      return throwError(() => err);
    }),
  );
};
