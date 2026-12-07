import { HttpClient } from '@angular/common/http';
import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Router } from '@angular/router';
import { Observable, catchError, finalize, map, of, switchMap, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import type { Establishment, LoginResponse, Me, RegisterBody, RegisterResponse } from './models';
import { clearLegacySession } from './session';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly base = environment.apiUrl;
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly me = signal<Me | null>(null);
  readonly user = computed(() => this.me()?.user ?? null);
  readonly establishment = computed(() => this.me()?.establishment ?? null);
  readonly isOwner = computed(() => this.user()?.role === 'OWNER');

  constructor() {
    if (this.browser) clearLegacySession();
  }

  // Al ingresar, registrarse o recuperar la cuenta, la API deja la sesión en una cookie: aquí no se guarda nada.

  login(email: string, password: string) {
    return this.http.post<LoginResponse>(`${this.base}/auth/login`, { email, password }).pipe(switchMap(() => this.load()));
  }

  register(body: RegisterBody) {
    return this.http.post<RegisterResponse>(`${this.base}/auth/register`, body).pipe(
      tap((r) => this.me.set({ user: r.user, establishment: r.establishment })),
    );
  }

  /** Pide que llegue al correo un código para poner una contraseña nueva. */
  forgotPassword(email: string) {
    return this.http.post<{ message: string }>(`${this.base}/auth/forgot`, { email });
  }

  /** Pone la contraseña nueva con el código del correo y deja la sesión abierta. */
  resetPassword(email: string, code: string, newPassword: string) {
    return this.http
      .post<LoginResponse>(`${this.base}/auth/reset`, { email, code, newPassword })
      .pipe(switchMap(() => this.load()));
  }

  /** Pregunta a la API si hay una sesión abierta. Si ya está cargada no vuelve a preguntar. */
  restore(): Observable<boolean> {
    if (this.me()) return of(true);
    if (!this.browser) return of(false);
    return this.load().pipe(
      map(() => true),
      catchError(() => of(false)),
    );
  }

  /** Después de editar los datos del establecimiento, se actualiza lo que muestra la aplicación. */
  setEstablishment(establishment: Establishment) {
    this.me.update((m) => (m ? { ...m, establishment } : m));
  }

  /** Pide a la API borrar la cookie y luego va a ingresar. Si la API no responde, igual se sale de la aplicación. */
  logout() {
    this.http
      .post<void>(`${this.base}/auth/logout`, {})
      .pipe(
        catchError(() => of(undefined)),
        finalize(() => {
          this.me.set(null);
          void this.router.navigate(['/ingresar']);
        }),
      )
      .subscribe();
  }

  private load() {
    return this.http.get<Me>(`${this.base}/auth/me`).pipe(tap((m) => this.me.set(m)));
  }
}
