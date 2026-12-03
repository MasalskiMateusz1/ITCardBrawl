import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { routes } from './app.routes';
import { authInterceptor } from './auth.interceptor';
import { MatchTransport } from './game/match-transport';
import { StompMatchTransport } from './game/stomp-match-transport';
import { languageInterceptor } from './i18n/language.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withInterceptors([languageInterceptor, authInterceptor])),
    provideRouter(routes),
    { provide: MatchTransport, useClass: StompMatchTransport },
  ],
};
