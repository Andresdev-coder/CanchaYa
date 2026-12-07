import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { WritableSignal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { friendlyError } from '../core/api';
import { AuthService } from '../core/auth';
import { AuthShell } from './auth-shell';
import { RecoveryCodeCard } from './recovery-code-card';

/** El dueño que olvidó su contraseña entra con su correo y su código de recuperación, y pone una nueva. */
@Component({
  selector: 'app-recover',
  imports: [AuthShell, RecoveryCodeCard, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-auth-shell>
      @if (newCode(); as code) {
        <p class="mb-4 font-extrabold">Listo, ya tienes contraseña nueva.</p>
        <p class="mb-4 text-sm text-muted">El código que usaste ya no sirve. Este es tu código nuevo:</p>
        <app-recovery-code-card [code]="code" continueLabel="Ir a mi agenda" (done)="goToApp()" />
      } @else {
        <h1 class="text-2xl font-extrabold">Recuperar tu cuenta</h1>
        <p class="mt-2 text-sm text-muted">
          Usa el código de recuperación que guardaste al crear tu cuenta. Si eres empleado, pídele al dueño que te
          restablezca la contraseña desde «Equipo».
        </p>

        <form class="mt-2" (submit)="$event.preventDefault(); submit()">
          <label class="label block" for="email">Correo</label>
          <input id="email" class="field" type="email" autocomplete="email" [value]="email()" (input)="onInput(email, $event)" />

          <label class="label block" for="code">Código de recuperación</label>
          <input
            id="code"
            class="field font-mono tracking-widest uppercase"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            placeholder="XXXX-XXXX-XXXX"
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
            {{ busy() ? 'Recuperando…' : 'Recuperar mi cuenta' }}
          </button>
          @if (problem(); as p) {
            <p class="mt-2 text-center text-sm text-muted">{{ p }}</p>
          }
          <p class="mt-5 text-center text-sm text-muted">
            ¿Te acordaste? <a routerLink="/ingresar" class="font-bold text-ink underline">Ingresar</a>
          </p>
        </form>
      }
    </app-auth-shell>
  `,
})
export class Recover {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly email = signal('');
  protected readonly code = signal('');
  protected readonly password = signal('');
  protected readonly again = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly newCode = signal<string | null>(null);

  protected readonly problem = computed(() => {
    if (!this.email().includes('@')) return 'Escribe tu correo.';
    if (this.code().replace(/[^a-z0-9]/gi, '').length < 12) return 'Escribe tu código de recuperación completo.';
    if (this.password().length < 8) return 'La contraseña nueva debe tener al menos 8 caracteres.';
    if (this.password() !== this.again()) return 'Las dos contraseñas no coinciden.';
    return null;
  });

  protected onInput(target: WritableSignal<string>, event: Event) {
    target.set((event.target as HTMLInputElement).value);
  }

  protected goToApp() {
    void this.router.navigate(['/app']);
  }

  protected submit() {
    if (this.busy() || this.problem()) return;
    this.busy.set(true);
    this.error.set('');
    this.auth.recover(this.email().trim().toLowerCase(), this.code().trim(), this.password()).subscribe({
      next: (newCode) => {
        this.busy.set(false);
        this.newCode.set(newCode);
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.error.set(friendlyError(err).message);
      },
    });
  }
}
