import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { environment } from '../../environments/environment';
import { AuthService } from '../core/auth';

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
        @for (item of nav(); track item.path) {
          <a
            [routerLink]="item.path"
            routerLinkActive="bg-lime text-ink"
            class="grid min-h-11 place-items-center rounded-xl px-1 text-center text-sm font-bold text-[#c9d4cc]"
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
        <!-- Los dueños que se registraron antes del código de recuperación no lo tienen: se les recuerda crearlo. -->
        @if (auth.isOwner() && auth.user()?.hasRecoveryCode === false) {
          <div role="alert" class="m-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-ink bg-lime-soft p-4 lg:mx-8 lg:mt-8">
            <p class="text-sm font-bold">Crea tu código de recuperación: sin él, si olvidas tu contraseña no podrás volver a entrar.</p>
            <a routerLink="/app/cuenta" fragment="codigo-recuperacion" class="rounded-xl bg-ink px-4 py-2 text-sm font-extrabold text-lime">Crear ahora</a>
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

  protected readonly nav = computed(() => {
    // `short` es el nombre en la barra del celular, donde no caben los nombres completos.
    const items = [{ path: '/app/agenda', label: 'Agenda', short: 'Agenda' }];
    if (this.auth.isOwner()) {
      items.push(
        { path: '/app/canchas', label: 'Canchas y precios', short: 'Canchas' },
        { path: '/app/equipo', label: 'Equipo', short: 'Equipo' },
        { path: '/app/establecimiento', label: 'Mi establecimiento', short: 'Negocio' },
      );
    }
    items.push({ path: '/app/cuenta', label: 'Mi cuenta', short: 'Cuenta' });
    return items;
  });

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
