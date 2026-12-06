import { InjectionToken } from '@angular/core';

/**
 * La clave que el servidor del frontend le manda a la API para que sus peticiones no gasten el límite por IP.
 *
 * Solo se define en `app.config.server.ts`, que únicamente se compila para el servidor. En el navegador vale `null`,
 * así que la clave nunca llega al código que descargan los visitantes.
 */
export const INTERNAL_API_KEY = new InjectionToken<string | null>('INTERNAL_API_KEY', {
  providedIn: 'root',
  factory: () => null,
});
