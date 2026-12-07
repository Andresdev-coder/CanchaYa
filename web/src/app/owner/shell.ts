import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService } from '../core/auth';
import { PlanStore } from '../core/plan-store';
import { formatDate } from './plan';

/** El marco de la zona privada: menú lateral en computador y barra superior en celular. */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="min-h-dvh lg:flex">
      <header class="flex items-center justify-between bg-ink px-4 py-3 text-white lg:hidden">
        <p class="text-lg font-extrabold">Cancha<span class="ml-0.5 rounded-md bg-lime px-1 text-ink">Ya</span></p>
        <button type="button" class="min-h-11 px-2 text-sm font-bold text-[#c9d4cc]" (click)="auth.logout()">Cerrar sesión</button>
      </header>

      <!-- En celular, nombres cortos repartidos en todo el ancho: ninguna sección queda escondida. -->
      <nav class="grid auto-cols-fr grid-flow-col gap-1 bg-ink px-2 pb-3 lg:hidden" aria-label="Secciones">
        @for (item of mobileNav(); track item.path) {
          <a
            [routerLink]="item.path"
            routerLinkActive="bg-lime text-ink"
            class="grid min-h-11 place-items-center rounded-xl px-0.5 text-center text-[13px] font-bold text-[#c9d4cc]"
            [attr.aria-label]="item.label"
          >{{ item.short }}</a>
        }
      </nav>

      <aside class="hidden w-60 shrink-0 flex-col bg-ink p-4 text-[#c9d4cc] lg:flex">
        <p class="mx-2 mb-8 text-xl font-extrabold text-white">Cancha<span class="ml-0.5 rounded-md bg-lime px-1 text-ink">Ya</span></p>

        <nav class="flex flex-col gap-1">
          @for (item of nav(); track item.path) {
            <a [routerLink]="item.path" routerLinkActive="bg-lime text-ink" class="rounded-xl px-3 py-2.5 font-bold">{{ item.label }}</a>
          }
        </nav>

        <div class="mt-auto space-y-3">
          @if (auth.establishment(); as e) {
            <div class="rounded-xl bg-white/5 p-3">
              <p class="text-xs font-bold tracking-wider text-[#a9bab0] uppercase">Tu página de reservas</p>
              <p class="mt-1 truncate text-sm font-bold text-white">{{ publicUrl() }}</p>
              <button type="button" class="mt-2 min-h-9 rounded-lg bg-lime px-3 text-sm font-extrabold text-ink" (click)="copy()">
                {{ copied() ? 'Copiado' : 'Copiar enlace' }}
              </button>
            </div>
            <div class="px-1 text-sm">
              <p class="truncate font-bold text-white">{{ e.name }}</p>
              <p class="truncate text-[#a9bab0]">{{ auth.user()?.name }} · {{ auth.isOwner() ? 'Dueño' : 'Empleado' }}</p>
            </div>
          }
          <button type="button" class="min-h-11 w-full rounded-xl px-3 text-left text-sm font-bold hover:bg-white/5" (click)="auth.logout()">
            Cerrar sesión
          </button>
        </div>
      </aside>

      <main class="min-w-0 flex-1">
        @if (planNotice(); as n) {
          <div role="alert" class="m-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 p-4 lg:mx-8 lg:mt-8" [class]="n.urgent ? 'border-danger bg-white' : 'border-ink bg-lime-soft'" data-testid="aviso-plan">
            <p class="text-sm font-bold">{{ n.text }}</p>
            @if (n.link) {
              <a routerLink="/app/plan" class="rounded-xl bg-ink px-4 py-2 text-sm font-extrabold text-lime">{{ n.link }}</a>
            }
          </div>
        }
        <router-outlet />
      </main>
    </div>
  `,
})
export class Shell {
  protected readonly auth = inject(AuthService);
  protected readonly copied = signal(false);
  private readonly planStore = inject(PlanStore);
  private readonly router = inject(Router);
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );

  constructor() {
    this.planStore.load();
  }

  /** El aviso del plan arriba de cada página: cuando la prueba está por terminar, venció o está pausado. */
  protected readonly planNotice = computed(() => {
    const p = this.planStore.plan();
    // En "Tu plan" ya está toda la información.
    if (!p || this.url().startsWith('/app/plan')) return null;
    const owner = this.auth.isOwner();
    const tellOwner = owner ? '' : ' Avísale al dueño.';
    if (p.state === 'TRIAL' && p.daysLeft <= p.warnDaysBefore && p.subscription?.status !== 'AUTHORIZED') {
      const days = p.daysLeft === 1 ? '1 día' : `${p.daysLeft} días`;
      return {
        text: `Tu prueba gratis termina en ${days}. ${owner ? 'Suscríbete para seguir recibiendo reservas en línea.' : ''}${tellOwner}`.trim(),
        link: owner ? 'Ver mi plan' : null,
        urgent: false,
      };
    }
    if (p.state === 'GRACE') {
      return {
        text: `Tu plan venció. Paga antes del ${formatDate(p.graceEndsAt)} para que tu página siga recibiendo reservas.${tellOwner}`,
        link: owner ? 'Pagar ahora' : null,
        urgent: true,
      };
    }
    if (p.state === 'PAUSED') {
      return {
        text: `Tu página no está recibiendo reservas en línea porque el plan venció. Tu agenda sigue funcionando.${tellOwner}`,
        link: owner ? 'Pagar ahora' : null,
        urgent: true,
      };
    }
    return null;
  });

  protected readonly nav = computed(() => {
    // `short` es el nombre en la barra del celular, donde no caben los nombres completos.
    const items = [{ path: '/app/agenda', label: 'Agenda', short: 'Agenda' }];
    if (this.auth.isOwner()) {
      items.push(
        { path: '/app/canchas', label: 'Canchas y precios', short: 'Canchas' },
        { path: '/app/equipo', label: 'Equipo', short: 'Equipo' },
        { path: '/app/establecimiento', label: 'Mi establecimiento', short: 'Negocio' },
        { path: '/app/plan', label: 'Mi plan', short: 'Plan' },
      );
    }
    items.push({ path: '/app/cuenta', label: 'Mi cuenta', short: 'Cuenta' });
    // Solo en computador: en el celular se llega desde "Mi cuenta".
    if (this.auth.user()?.isPlatformAdmin) items.push({ path: '/app/admin', label: 'Administrar CanchaYa', short: '' });
    return items;
  });

  protected readonly mobileNav = computed(() => this.nav().filter((i) => i.short));

  protected readonly publicUrl = computed(() => {
    const slug = this.auth.establishment()?.slug ?? '';
    return `${environment.siteUrl.replace(/^https?:\/\//, '')}/${slug}`;
  });

  protected copy() {
    const slug = this.auth.establishment()?.slug ?? '';
    void navigator.clipboard.writeText(`${environment.siteUrl}/${slug}`).then(() => {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    });
  }
}
