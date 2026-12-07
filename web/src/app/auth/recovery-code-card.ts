import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';

/**
 * Muestra un código de recuperación recién creado. No se vuelve a mostrar nunca, así que pide confirmar que se
 * guardó antes de seguir.
 */
@Component({
  selector: 'app-recovery-code-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="rounded-2xl border-2 border-ink bg-white p-5" aria-labelledby="codigo-titulo">
      <h2 id="codigo-titulo" class="text-lg font-extrabold">Guarda tu código de recuperación</h2>
      <p class="mt-1 text-sm text-muted">
        Si olvidas tu contraseña, con este código y tu correo vuelves a entrar. <strong class="text-ink">No lo volveremos a mostrar.</strong>
      </p>

      <p class="mt-4 rounded-xl bg-paper py-4 text-center font-mono text-2xl font-extrabold tracking-widest select-all" data-testid="recovery-code">
        {{ code() }}
      </p>
      <button type="button" class="btn-outline mt-3" (click)="copy()">{{ copied() ? 'Copiado' : 'Copiar código' }}</button>
      <p class="mt-3 text-sm text-muted">Tómale una foto, anótalo en un cuaderno o guárdalo en las notas de tu celular.</p>

      <label class="mt-4 flex items-start gap-3 text-sm font-bold">
        <input type="checkbox" class="mt-0.5 size-5 shrink-0 accent-ink" [checked]="saved()" (change)="saved.set(!saved())" />
        Ya guardé mi código en un lugar seguro
      </label>
      <button type="button" class="btn-primary mt-4" [disabled]="!saved()" (click)="done.emit()">{{ continueLabel() }}</button>
    </section>
  `,
})
export class RecoveryCodeCard {
  readonly code = input.required<string>();
  readonly continueLabel = input('Continuar');
  readonly done = output<void>();

  protected readonly saved = signal(false);
  protected readonly copied = signal(false);

  protected copy() {
    void navigator.clipboard?.writeText(this.code()).then(() => {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    });
  }
}
