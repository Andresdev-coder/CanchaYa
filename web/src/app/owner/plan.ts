import { ChangeDetectionStrategy, Component, DOCUMENT, computed, inject, signal } from '@angular/core';
import type { WritableSignal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { friendlyError } from '../core/api';
import { AuthService } from '../core/auth';
import { formatCOP } from '../core/format';
import type { AccessState, Plan } from '../core/models';
import { OwnerApi } from '../core/owner-api';
import { PlanStore } from '../core/plan-store';

/** "6 de enero de 2027". */
export function formatDate(iso: string) {
  return new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Bogota' }).format(
    new Date(iso),
  );
}

export const STATE_LABEL: Record<AccessState, string> = {
  TRIAL: 'Prueba gratis',
  ACTIVE: 'Plan activo',
  GRACE: 'Plan vencido',
  PAUSED: 'Plan pausado',
};

/** El plan de CanchaYa del establecimiento: prueba, suscripción con Mercado Pago y pagos. Solo el dueño. */
@Component({
  selector: 'app-plan',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="max-w-xl space-y-6 p-4 lg:p-8">
      <h1 class="text-2xl font-extrabold">Tu plan</h1>

      @if (confirming()) {
        <p role="status" class="rounded-2xl bg-lime-soft p-4 text-sm font-bold">Estamos confirmando tu suscripción con Mercado Pago…</p>
      }
      @if (error()) {
        <p role="alert" class="rounded-xl bg-white p-3 text-sm font-semibold text-danger">{{ error() }}</p>
      }

      @if (plan(); as p) {
        <div class="rounded-2xl border border-line bg-white p-5" data-testid="estado">
          <p class="text-sm font-bold tracking-wider text-muted uppercase">{{ stateLabel[p.state] }}</p>
          <p class="mt-1 text-xl font-extrabold">{{ headline() }}</p>
          @if (p.state === 'GRACE' || p.state === 'PAUSED') {
            <p class="mt-2 text-sm text-danger">{{ warning() }}</p>
          }
          <p class="mt-4 text-sm text-muted">Plan mensual: <strong class="text-ink">{{ cop(p.monthlyPrice) }}</strong> al mes.</p>
        </div>

        @if (p.subscription; as s) {
          <div class="rounded-2xl border border-line bg-white p-5" data-testid="suscripcion">
            @if (s.status === 'PENDING') {
              <h2 class="text-lg font-extrabold">Suscripción sin terminar</h2>
              <p class="mt-1 text-sm text-muted">
                Empezaste a suscribirte pero Mercado Pago todavía no la confirma. Si no terminaste el pago, vuelve a intentarlo abajo.
              </p>
            } @else {
              <h2 class="text-lg font-extrabold">Suscripción con Mercado Pago</h2>
              <p class="mt-1 text-sm text-muted">
                {{ s.status === 'PAUSED' ? 'En pausa en Mercado Pago.' : 'Activa: se cobra sola cada mes.' }}
                Cuenta: {{ s.payerEmail }}.
                @if (s.nextPaymentDate) {
                  Próximo cobro: {{ date(s.nextPaymentDate) }}.
                }
              </p>
              @if (confirmCancel()) {
                <p class="mt-4 text-sm font-bold">¿Cancelar? No se harán más cobros. Lo que ya pagaste sigue funcionando hasta {{ date(p.activeUntil) }}.</p>
                <div class="mt-3 flex gap-2">
                  <button type="button" class="btn-outline flex-1" [disabled]="busy()" (click)="confirmCancel.set(false)">No, seguir</button>
                  <button type="button" class="btn-primary flex-1 bg-danger" [disabled]="busy()" (click)="cancel()">Sí, cancelar</button>
                </div>
              } @else {
                <button type="button" class="mt-4 text-sm font-bold text-danger underline" (click)="confirmCancel.set(true)">Cancelar suscripción</button>
              }
            }
          </div>
        }

        @if (!p.subscription || p.subscription.status === 'PENDING') {
          @if (p.paymentsEnabled) {
            <form class="rounded-2xl border-2 border-ink bg-white p-5" (submit)="$event.preventDefault(); subscribe()">
              <h2 class="text-lg font-extrabold">Suscríbete con Mercado Pago</h2>
              <p class="mt-1 text-sm text-muted">
                Pagas con tarjeta de crédito o débito, o con tu saldo de Mercado Pago. {{ firstCharge() }} Puedes cancelar cuando quieras.
              </p>
              <label class="mt-4 block text-sm font-bold" for="payer">Correo de tu cuenta de Mercado Pago</label>
              <input id="payer" class="field mt-1" type="email" autocomplete="email" [value]="payerEmail()" (input)="onInput(payerEmail, $event)" />
              <p class="mt-1 text-xs text-muted">Si no tienes cuenta, Mercado Pago te deja crearla al pagar.</p>
              <button type="submit" class="btn-primary mt-5" [disabled]="busy() || !payerEmail().includes('@')">
                {{ busy() ? 'Abriendo Mercado Pago…' : 'Suscribirme por ' + cop(p.monthlyPrice) + ' al mes' }}
              </button>
            </form>
          } @else {
            <p class="rounded-2xl bg-white p-5 text-sm text-muted">
              Los pagos en línea estarán disponibles pronto. Mientras tanto, escríbele a CanchaYa para pagar por Nequi o transferencia.
            </p>
          }
        }

        @if (p.payments?.length) {
          <div class="rounded-2xl border border-line bg-white px-5 py-2">
            <h2 class="pt-3 text-lg font-extrabold">Pagos</h2>
            <ul class="divide-y divide-line">
              @for (pay of p.payments; track pay.id) {
                <li class="flex justify-between gap-4 py-3 text-sm">
                  <span>
                    <strong>{{ date(pay.paidAt) }}</strong>
                    <span class="block text-muted">{{ pay.method === 'MANUAL' ? 'Pago manual' : 'Mercado Pago' }} · {{ pay.months }} {{ pay.months === 1 ? 'mes' : 'meses' }}</span>
                  </span>
                  <span class="text-right font-bold">{{ cop(pay.amount) }}<span class="block font-normal text-muted">hasta {{ date(pay.coversUntil) }}</span></span>
                </li>
              }
            </ul>
          </div>
        }
      } @else if (!error()) {
        <p class="py-10 text-center text-muted" aria-live="polite">Cargando tu plan…</p>
      }
    </section>
  `,
})
export class PlanPage {
  private readonly api = inject(OwnerApi);
  private readonly auth = inject(AuthService);
  private readonly document = inject(DOCUMENT);
  private readonly store = inject(PlanStore);

  protected readonly plan = signal<Plan | null>(null);
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected readonly confirmCancel = signal(false);
  protected readonly payerEmail = signal(this.auth.user()?.email ?? '');
  /** Al volver de Mercado Pago, mientras se confirma la suscripción. */
  protected readonly confirming = signal(false);

  protected readonly cop = formatCOP;
  protected readonly date = formatDate;
  protected readonly stateLabel: Record<AccessState, string> = STATE_LABEL;

  protected readonly headline = computed(() => {
    const p = this.plan();
    if (!p) return '';
    if (p.state === 'TRIAL') return `Te quedan ${p.daysLeft} ${p.daysLeft === 1 ? 'día' : 'días'} (hasta el ${formatDate(p.activeUntil)})`;
    if (p.state === 'ACTIVE') return `Pagado hasta el ${formatDate(p.activeUntil)}`;
    return `Venció el ${formatDate(p.activeUntil)}`;
  });

  protected readonly warning = computed(() => {
    const p = this.plan();
    if (p?.state === 'GRACE') return `Paga antes del ${formatDate(p.graceEndsAt)} para que tu página siga recibiendo reservas.`;
    if (p?.state === 'PAUSED') return 'Tu página no está recibiendo reservas en línea. Tu agenda y tus datos siguen aquí: al pagar, se reactiva al instante.';
    return '';
  });

  protected readonly firstCharge = computed(() => {
    const p = this.plan();
    if (!p) return '';
    const later = new Date(p.activeUntil).getTime() - Date.now() > 60 * 60 * 1000;
    return later ? `El primer cobro es el ${formatDate(p.activeUntil)}, cuando se acaba lo que ya tienes; después, cada mes.` : 'El primer cobro es hoy; después, cada mes.';
  });

  constructor() {
    // Mercado Pago devuelve al dueño a esta página con ?preapproval_id=… al terminar.
    const back = inject(ActivatedRoute).snapshot.queryParamMap.has('preapproval_id');
    this.confirming.set(back);
    this.load(back);
  }

  protected onInput(target: WritableSignal<string>, event: Event) {
    target.set((event.target as HTMLInputElement).value);
  }

  protected subscribe() {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.api.subscribe(this.payerEmail().trim()).subscribe({
      // El pago se hace en la página de Mercado Pago; al terminar, vuelve aquí.
      next: ({ initPoint }) => this.leaveTo(initPoint),
      error: (err: unknown) => {
        this.busy.set(false);
        this.error.set(friendlyError(err).message);
      },
    });
  }

  protected cancel() {
    this.busy.set(true);
    this.error.set('');
    this.api.cancelSubscription().subscribe({
      next: (p) => {
        this.plan.set(p);
        this.store.plan.set(p);
        this.busy.set(false);
        this.confirmCancel.set(false);
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.error.set(friendlyError(err).message);
      },
    });
  }

  /** Sale de CanchaYa hacia otra página (Mercado Pago). */
  protected leaveTo(url: string) {
    this.document.location.assign(url);
  }

  private load(sync: boolean) {
    this.api.plan(sync).subscribe({
      next: (p) => {
        this.plan.set(p);
        this.store.plan.set(p);
        this.confirming.set(false);
        if (sync && p.subscription?.status === 'PENDING') {
          this.error.set('Mercado Pago todavía no confirma tu suscripción. Puede tardar unos minutos: vuelve a abrir esta página más tarde.');
        }
      },
      error: (err: unknown) => {
        this.confirming.set(false);
        this.error.set(friendlyError(err).message);
      },
    });
  }
}
