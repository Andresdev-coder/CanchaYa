import { mergeApplicationConfig, ApplicationConfig } from '@angular/core';
import { provideServerRendering, withRoutes } from '@angular/ssr';
import { appConfig } from './app.config';
import { INTERNAL_API_KEY } from './core/internal-key';
import { serverRoutes } from './app.routes.server';

const serverConfig: ApplicationConfig = {
  providers: [
    provideServerRendering(withRoutes(serverRoutes)),
    // La clave sale de una variable de entorno del servidor. Este archivo no se incluye en lo que descarga el navegador.
    { provide: INTERNAL_API_KEY, useFactory: () => process.env['INTERNAL_API_KEY'] || null },
  ]
};

export const config = mergeApplicationConfig(appConfig, serverConfig);
