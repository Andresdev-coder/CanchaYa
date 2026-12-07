import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';
import { provideRouter, withInMemoryScrolling } from '@angular/router';
import { routes } from './app.routes';
import { authInterceptor } from './core/auth.interceptor';
import { internalKeyInterceptor } from './core/internal-key.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withInMemoryScrolling({ scrollPositionRestoration: 'top', anchorScrolling: 'enabled' })),
    // Las peticiones GET del servidor se reutilizan en el navegador: la página no pide dos veces lo mismo.
    provideHttpClient(withFetch(), withInterceptors([authInterceptor, internalKeyInterceptor])),
    provideClientHydration(withEventReplay()),
  ],
};
