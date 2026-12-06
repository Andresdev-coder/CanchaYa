import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { environment } from '../../environments/environment';
import { INTERNAL_API_KEY } from './internal-key';

/** En el servidor, identifica al frontend ante la API. Solo para peticiones a la API, nunca a otros sitios. */
export const internalKeyInterceptor: HttpInterceptorFn = (req, next) => {
  const key = inject(INTERNAL_API_KEY);
  if (!key || !req.url.startsWith(environment.apiUrl)) return next(req);
  return next(req.clone({ setHeaders: { 'X-Internal-Key': key } }));
};
