import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { friendlyError } from '../core/api';
import { formatCOP, moneyDigits } from '../core/format';
import type { AdminEstablishment } from '../core/models';
import { OwnerApi } from '../core/owner-api';
import { STATE_LABEL, formatDate } from './plan';

const MONTHLY_PRICE = 79_900;

/** Para quien administra CanchaYa: todos los establecimientos, su plan, y registrar pagos por Nequi o efectivo. */
@Component({
  selector: 'app-admin',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="max-w-4xl space-y-6 p-4 lg:p-8">
      <div>
        <h1 class="text-2xl font-extrabold">Administrar CanchaYa</h1>
        <p class="mt-1 text-sm text-muted">{{ summary() }}</p>
      </div>

      @if (error()) {
        <p role="alert" class="rounded-xl bg-white p-3 text-sm font-semibold text-danger">{{ error() }}</p>
      }
      @if (done()) {
        <p role="status" class="rounded-xl bg-lime-soft p-3 text-sm font-bold">{{ done() }}</p>
      }

      <ul class="space-y-3">
        @for (e of list(); track e.id) {
          <li class="rounded-2xl border border-line bg-white p-4" [attr.data-id]="e.id">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="font-extrabold">{{ e.name }} <span class="font-normal text-muted">/{{ e.slug }}</span></p>
                <p class="truncate text-sm text-muted">{{ e.owner ? e.owner.name + ' · ' + e.owner.email : 'Sin dueño' }}</p>
              </div>
              <span class="rounded-lg px-2 py-1 text-xs font-extrabold" [class]="chipClass[e.state]">{{ stateLabel[e.state] }}</span>
            </div>
            <p class="mt-2 text-sm">
              {{ e.state === 'GRACE' || e.state === 'PAUSED' ? 'Venció' : 'Vence' }} el <strong>{{ date(e.activeUntil) }}</strong>
              · Mercado Pago: {{ e.subscriptionStatus ? subLabel[e.subscriptionStatus] : 'sin suscripción' }}
              @if (e.lastPayment; as lp) {
                · Último pago: {{ cop(lp.amount) }} el {{ date(lp.paidAt) }}
              }
            </p>

            @if (open() === e.id) {
              <form class="mt-3 grid gap-2 rounded-xl bg-paper p-3 sm:grid-cols-[auto_1fr_1fr_auto] sm:items-end" (submit)="$event.preventDefault(); save(e)">
                <label class="text-sm font-bold">Meses
                  <select class="field mt-1 min-h-11" [value]="months()" (change)="setMonths($event)">
                    @for (m of monthOptions; track m) {
                      <option [value]="m" [selected]="m === months()">{{ m }}</option>
                    }
                  </select>
                </label>
                <label class="text-sm font-bold">Valor recibido
                  <input class="field mt-1" inputmode="numeric" autocomplete="off" [value]="amount()" (input)="amount.set(digits($event))" />
                </label>
                <label class="text-sm font-bold">Nota
                  <input class="field mt-1" placeholder="Nequi, efectivo…" maxlength="200" [value]="note()" (input)="note.set(text($event))" />
                </label>
                <div class="flex gap-2">
                  <button type="button" class="btn-outline" (click)="open.set(null)">Cerrar</button>
                  <button type="submit" class="btn-primary" [disabled]="busy() || amount() === ''">Registrar</button>
                </div>
              </form>
            } @else {
              <button type="button" class="mt-3 text-sm font-bold underline" (click)="start(e.id)">Registrar pago manual</button>
            }
          </li>
        } @empty {
          @if (!loading()) {
            <li class="rounded-2xl bg-white p-5 text-muted">Todavía no hay establecimientos.</li>
          }
        }
      </ul>
    </section>
  `,
})
export class AdminPage {
  private readonly api = inject(OwnerApi);

  protected readonly list = signal<AdminEstablishment[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly done = signal('');
  protected readonly busy = signal(false);
  protected readonly open = signal<string | null>(null);
  protected readonly months = signal(1);
  protected readonly amount = signal(String(MONTHLY_PRICE));
  protected readonly note = signal('');

  protected readonly monthOptions = [1, 2, 3, 6, 12];
  protected readonly cop = formatCOP;
  protected readonly date = formatDate;
  protected readonly stateLabel = STATE_LABEL;
  protected readonly subLabel = { PENDING: 'sin terminar', AUTHORIZED: 'activa', PAUSED: 'en pausa', CANCELLED: 'cancelada' };
  protected readonly chipClass = {
    TRIAL: 'bg-soft',
    ACTIVE: 'bg-lime-soft',
    GRACE: 'bg-[#fde9c8]',
    PAUSED: 'bg-danger text-white',
  };

  protected readonly summary = computed(() => {
    const l = this.list();
    const count = (s: string) => l.filter((e) => e.state === s).length;
    return `${l.length} establecimientos · ${count('ACTIVE')} pagando · ${count('TRIAL')} en prueba · ${count('GRACE') + count('PAUSED')} vencidos`;
  });

  constructor() {
    this.load();
  }

  protected start(id: string) {
    this.open.set(id);
    this.months.set(1);
    this.amount.set(String(MONTHLY_PRICE));
    this.note.set('');
    this.done.set('');
  }

  protected setMonths(event: Event) {
    const months = Number((event.target as HTMLSelectElement).value);
    this.months.set(months);
    this.amount.set(String(months * MONTHLY_PRICE));
  }

  protected digits(event: Event) {
    const input = event.target as HTMLInputElement;
    input.value = moneyDigits(input.value);
    return input.value;
  }

  protected text(event: Event) {
    return (event.target as HTMLInputElement).value;
  }

  protected save(e: AdminEstablishment) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    const body = { months: this.months(), amount: Number(this.amount()), note: this.note().trim() || undefined };
    this.api.recordManualPayment(e.id, body).subscribe({
      next: (plan) => {
        this.busy.set(false);
        this.open.set(null);
        this.done.set(`Pago registrado: ${e.name} queda pagado hasta el ${formatDate(plan.activeUntil)}.`);
        this.load();
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.error.set(friendlyError(err).message);
      },
    });
  }

  private load() {
    this.api.adminEstablishments().subscribe({
      next: (list) => {
        this.list.set(list);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(friendlyError(err).message);
      },
    });
  }
}
