import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import type { WritableSignal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { friendlyError } from '../core/api';
import { AuthService } from '../core/auth';
import { AuthShell } from './auth-shell';

/** Segundos de espera antes de poder pedir otro código. */
const RESEND_SECONDS = 60;

/**
 * ¿Olvidaste tu contraseña? Primero el correo, al que llega un código de 6 dígitos; después el código y la
 * contraseña nueva. Sirve para dueños y empleados.
 */
@Component({
  selector: 'app-recover',
  imports: [AuthShell, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-auth-shell>
      <h1 class="text-2xl font-extrabold">Recuperar tu cuenta</h1>

      @if (step() === 'email') {
        <p class="mt-2 text-sm text-muted">Escribe el correo con el que ingresas y te enviaremos un código.</p>
        <form class="mt-2" (submit)="$event.preventDefault(); sendCode()">
          <label class="label block" for="email">Correo</label>
          <input id="email" class="field" type="email" autocomplete="email" [value]="email()" (input)="onInput(email, $event)" />

          @if (error()) {
            <p role="alert" class="mt-4 rounded-xl bg-white p-3 text-sm font-semibold text-danger">{{ error() }}</p>
          }
          <button type="submit" class="btn-primary mt-6" [disabled]="busy() || !emailOk()">
            {{ busy() ? 'Enviando…' : 'Enviarme el código' }}
          </button>
        </form>
      } @else {
        <p class="mt-2 text-sm text-muted" role="status">
          Si <strong class="text-ink">{{ cleanEmail() }}</strong> tiene una cuenta, te llegó un código de 6 dígitos.
          Revisa también la carpeta de spam. Vence en 15 minutos.
        </p>
        <form class="mt-2" (submit)="$event.preventDefault(); reset()">
          <label class="label block" for="code">Código</label>
          <input
            id="code"
            class="field text-center font-mono text-2xl tracking-[0.5em]"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="7"
            placeholder="000000"
            [value]="code()"
            (input)="onInput(code, $event)"
          />

          <label class="label block" for="password">Contraseña nueva (mínimo 8)</label>
          <input id="password" class="field" type="password" autocomplete="new-password" [value]="password()" (input)="onInput(password, $event)" />

          <label class="label block" for="again">Repite la contraseña nueva</label>
          <input id="again" class="field" type="password" autocomplete="new-password" [value]="again()" (input)="onInput(again, $event)" />

          @if (error()) {
            <p role="alert" class="mt-4 rounded-xl bg-white p-3 text-sm font-semibold text-danger">{{ error() }}</p>
          }
          <button type="submit" class="btn-primary mt-6" [disabled]="busy() || !!problem()">
            {{ busy() ? 'Guardando…' : 'Cambiar contraseña y entrar' }}
          </button>
          @if (problem(); as p) {
            <p class="mt-2 text-center text-sm text-muted">{{ p }}</p>
          }

          <div class="mt-5 flex flex-wrap justify-center gap-x-4 gap-y-2 text-sm">
            <button type="button" class="font-bold underline disabled:no-underline disabled:opacity-60" [disabled]="busy() || wait() > 0" (click)="sendCode()">
              {{ wait() > 0 ? 'Reenviar código en ' + wait() + ' s' : 'Reenviar código' }}
            </button>
            <button type="button" class="font-bold text-muted underline" (click)="changeEmail()">Usar otro correo</button>
          </div>
        </form>
      }

      <p class="mt-6 text-center text-sm text-muted">
        ¿Te acordaste? <a routerLink="/ingresar" class="font-bold text-ink underline">Ingresar</a>
      </p>
    </app-auth-shell>
  `,
})
export class Recover {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly step = signal<'email' | 'code'>('email');
  protected readonly email = signal('');
  protected readonly code = signal('');
  protected readonly password = signal('');
  protected readonly again = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  /** Segundos que faltan para poder pedir otro código. */
  protected readonly wait = signal(0);

  protected readonly cleanEmail = computed(() => this.email().trim().toLowerCase());
  protected readonly emailOk = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.cleanEmail()));
  private readonly digits = computed(() => this.code().replace(/\D/g, ''));

  protected readonly problem = computed(() => {
    if (this.digits().length !== 6) return 'Escribe el código de 6 dígitos.';
    if (this.password().length < 8) return 'La contraseña nueva debe tener al menos 8 caracteres.';
    if (this.password() !== this.again()) return 'Las dos contraseñas no coinciden.';
    return null;
  });

  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopTimer());
  }

  protected onInput(target: WritableSignal<string>, event: Event) {
    target.set((event.target as HTMLInputElement).value);
  }

  protected sendCode() {
    if (this.busy() || !this.emailOk() || this.wait() > 0) return;
    this.busy.set(true);
    this.error.set('');
    this.auth.forgotPassword(this.cleanEmail()).subscribe({
      next: () => {
        this.busy.set(false);
        this.step.set('code');
        this.startTimer();
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.error.set(friendlyError(err).message);
      },
    });
  }

  protected changeEmail() {
    this.step.set('email');
    this.code.set('');
    this.error.set('');
    this.stopTimer();
    this.wait.set(0);
  }

  protected reset() {
    if (this.busy() || this.problem()) return;
    this.busy.set(true);
    this.error.set('');
    this.auth.resetPassword(this.cleanEmail(), this.digits(), this.password()).subscribe({
      next: () => void this.router.navigate(['/app']),
      error: (err: unknown) => {
        this.busy.set(false);
        this.error.set(friendlyError(err).message);
      },
    });
  }

  private startTimer() {
    this.stopTimer();
    this.wait.set(RESEND_SECONDS);
    this.timer = setInterval(() => {
      this.wait.update((s) => s - 1);
      if (this.wait() <= 0) this.stopTimer();
    }, 1000);
  }

  private stopTimer() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
