import { ChangeDetectionStrategy, Component, RESPONSE_INIT, afterNextRender, computed, inject, linkedSignal, signal } from '@angular/core';
import type { WritableSignal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Meta, Title } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, catchError, map, of, startWith, switchMap } from 'rxjs';
import { environment } from '../../environments/environment';
import { Api, friendlyError } from '../core/api';
import { WEEK } from '../owner/schedule';
import {
  AMENITY_LABEL,
  SPORT_LABEL,
  formatClock,
  formatCOP,
  formatShortDay,
  initials,
  isMobilePhone,
  mapsLink,
  nextDays,
  normalizePhone,
  slotLabel,
  to12h,
  waLink,
} from '../core/format';
import type { PageResult, PaymentChoice, PublicPage, Slot, Sport } from '../core/models';
import { player, type SavedBooking } from '../core/player';

type SlotsState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; slots: Slot[] }
  | { status: 'error'; message: string };

@Component({
  selector: 'app-booking-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="mx-auto w-full max-w-lg px-5 pt-6 lg:max-w-6xl lg:px-10 lg:pt-10" [class.pb-20]="!picked()" [class.pb-36]="picked()">
      @if (page(); as p) {
        <!-- En computador: el nombre a la izquierda y los botones a la derecha. -->
        <div class="lg:flex lg:items-center lg:justify-between lg:gap-8 lg:border-b lg:border-line lg:pb-8">
        <header class="flex items-center gap-3 lg:gap-4">
          <div class="grid size-11 shrink-0 place-items-center rounded-full bg-ink font-extrabold text-lime lg:size-14 lg:text-lg" aria-hidden="true">
            {{ initials(p.establishment.name) }}
          </div>
          <div class="min-w-0">
            <p class="truncate font-extrabold lg:text-2xl">{{ p.establishment.name }}</p>
            <p class="text-sm text-muted">
              @if (p.establishment.address) {
                {{ p.establishment.address }} ·
              }
              {{ p.establishment.city }}
            </p>
          </div>
        </header>

        @if (directions() || whatsapp()) {
          <div class="mt-4 flex gap-2 lg:mt-0 lg:w-96 lg:shrink-0">
            @if (directions(); as url) {
              <a class="chip inline-flex flex-1 items-center justify-center" [href]="url" target="_blank" rel="noopener">Cómo llegar</a>
            }
            @if (whatsapp(); as url) {
              <a class="chip inline-flex flex-1 items-center justify-center" [href]="url" target="_blank" rel="noopener">WhatsApp</a>
            }
          </div>
        }
        </div>

        <!-- En computador, dos columnas: reservar a la izquierda y el lugar a la derecha. -->
        <div class="lg:mt-8 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-12">
        <div class="min-w-0">

        @if (myBookings().length > 0) {
          <section class="mt-6 rounded-2xl border border-line bg-white p-4" aria-labelledby="mis-reservas">
            <h2 id="mis-reservas" class="text-xs font-extrabold tracking-wider text-muted uppercase">Tus reservas aquí</h2>
            <ul class="mt-2 divide-y divide-line">
              @for (b of myBookings(); track b.token) {
                <li>
                  <a [routerLink]="['/r', b.token]" class="flex min-h-12 items-center justify-between gap-3 py-2">
                    <span class="font-bold">{{ shortDay(b.start) }} · {{ clock(b.start) }}</span>
                    <span class="truncate text-sm text-muted">{{ b.court }} ›</span>
                  </a>
                </li>
              }
            </ul>
          </section>
        }

        @if (court(); as c) {
          @if (c.photos.length > 0) {
            <figure class="mt-6" [class.lg:mt-0]="myBookings().length === 0">
              <img
                [src]="c.photos[photoIndex()]?.url ?? c.photos[0].url"
                [alt]="'Foto de ' + c.name"
                class="aspect-video w-full rounded-2xl bg-taken object-cover lg:aspect-[21/9]"
              />
              @if (c.photos.length > 1) {
                <div class="mt-2 flex gap-2 overflow-x-auto pb-1">
                  @for (ph of c.photos; track ph.url; let i = $index) {
                    <button
                      type="button"
                      class="shrink-0 cursor-pointer overflow-hidden rounded-lg border-2"
                      [class.border-ink]="i === photoIndex()"
                      [class.border-transparent]="i !== photoIndex()"
                      [attr.aria-label]="'Ver foto ' + (i + 1) + ' de ' + c.photos.length"
                      [attr.aria-pressed]="i === photoIndex()"
                      (click)="photoIndex.set(i)"
                    >
                      <img [src]="ph.thumbUrl" alt="" class="h-12 w-16 object-cover" loading="lazy" />
                    </button>
                  }
                </div>
              }
              @if (courts().length > 1) {
                <figcaption class="mt-1 text-sm text-muted">{{ c.name }}{{ c.surface ? ' · ' + c.surface : '' }}</figcaption>
              }
            </figure>
          }
        }

        <h1 class="mt-6 text-3xl leading-tight font-extrabold lg:text-4xl" [class.lg:mt-0]="myBookings().length === 0 && !courtHasPhotos()">Reserva tu cancha</h1>

        @if (p.courts.length === 0) {
          <p class="mt-8 rounded-2xl bg-white p-5 text-muted">
            Este establecimiento todavía no tiene canchas disponibles para reservar.
          </p>
        } @else if (!p.establishment.acceptingBookings) {
          <!-- Plan pausado por falta de pago: la página se ve, pero no recibe reservas en línea. -->
          <div class="mt-8 rounded-2xl bg-white p-5" data-testid="sin-reservas">
            <p class="font-extrabold">Por ahora no estamos recibiendo reservas en línea.</p>
            <p class="mt-1 text-muted">Escríbenos para reservar.</p>
            @if (whatsapp(); as wa) {
              <a class="btn-primary mt-4 grid place-items-center" [href]="wa" target="_blank" rel="noopener">
                Escribir por WhatsApp
              </a>
            }
          </div>
        } @else {
          @if (sports().length > 1) {
            <h2 class="label">Deporte</h2>
            <div class="flex flex-wrap gap-2">
              @for (s of sports(); track s) {
                <button type="button" class="chip" [attr.aria-pressed]="s === sport()" (click)="chooseSport(s)">
                  {{ sportLabel[s] }}
                </button>
              }
            </div>
          }

          <h2 class="label">Fecha</h2>
          <div class="grid grid-cols-7 gap-1.5 lg:gap-2">
            @for (d of days; track d.value) {
              <button
                type="button"
                class="chip h-16 px-0 leading-tight"
                [attr.aria-pressed]="d.value === date()"
                (click)="chooseDate(d.value)"
              >
                <span class="block text-xs font-semibold">{{ d.weekday }}</span>
                <span class="block text-lg">{{ d.day }}</span>
              </button>
            }
          </div>

          @if (courts().length > 1) {
            <h2 class="label">Cancha</h2>
            <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
              @for (c of courts(); track c.id) {
                <button type="button" class="chip py-2" [attr.aria-pressed]="c.id === court()?.id" (click)="chooseCourt(c.id)">
                  {{ c.name }}
                  @if (c.surface) {
                    <span class="block text-xs font-semibold text-muted">{{ c.surface }}</span>
                  }
                </button>
              }
            </div>
          }

          <h2 class="label">
            Horarios
            @if (court(); as c) {
              <span class="ml-1.5 font-semibold tracking-normal normal-case">· turnos de {{ slotLabel(c.slotMinutes) }}</span>
            }
          </h2>
          @if (notice()) {
            <p role="alert" class="mb-3 rounded-xl bg-white p-3 text-sm font-semibold text-danger">{{ notice() }}</p>
          }
          @if (loading()) {
            <p class="py-6 text-center text-muted" aria-live="polite">Buscando horarios…</p>
          } @else if (slotsError()) {
            <p role="alert" class="rounded-xl bg-white p-4 text-sm text-danger">{{ slotsError() }}</p>
            <button type="button" class="btn-outline mt-3" (click)="refresh()">Intentar de nuevo</button>
          } @else if (ready() && slots().length === 0) {
            <p class="rounded-2xl bg-white p-5 text-center text-muted">No hay horarios este día. Prueba con otra fecha.</p>
          } @else {
            <div class="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-5">
              @for (s of slots(); track s.start) {
                <button
                  type="button"
                  class="chip min-h-14 px-1 py-1"
                  [disabled]="!s.available"
                  [attr.aria-pressed]="picked()?.start === s.start"
                  (click)="pick(s)"
                >
                  <span class="block">{{ to12h(s.startTime) }}</span>
                  <span class="block text-xs font-semibold text-muted no-underline">{{ cop(s.price) }}</span>
                </button>
              }
            </div>
          }

          @if (picked(); as slot) {
            <form id="datos" class="mt-8 rounded-2xl border border-line bg-white p-5" (submit)="$event.preventDefault(); submit()">
              <p class="font-extrabold">{{ to12h(slot.startTime) }} a {{ to12h(slot.endTime) }} · {{ cop(slot.price) }}</p>

              <h2 class="label mt-5">¿Cómo quieres pagar?</h2>
              <div class="grid grid-cols-3 gap-1.5">
                @for (o of payOptions(); track o.value) {
                  <button
                    type="button"
                    class="chip px-1 text-[13px] leading-tight"
                    [attr.aria-pressed]="o.value === effectiveChoice()"
                    (click)="choice.set(o.value)"
                  >
                    {{ o.label }}
                  </button>
                }
              </div>

              @if (p.establishment.cancellationPolicy) {
                <p class="mt-5 rounded-xl bg-paper p-3 text-sm">
                  <span class="font-bold">Si necesitas cancelar:</span> {{ p.establishment.cancellationPolicy }}
                </p>
              }

              @if (knownPlayer()) {
                <div class="mt-5 flex items-center justify-between gap-3 rounded-xl bg-paper p-3">
                  <p class="min-w-0 text-sm">
                    Reservas como <span class="font-extrabold">{{ name() }}</span>
                    <span class="block text-muted">{{ phone() }}</span>
                  </p>
                  <button type="button" class="shrink-0 text-sm font-bold underline" (click)="notMe()">No soy yo</button>
                </div>
              } @else {
                <label class="label mt-5 block" for="name">Tu nombre</label>
                <input id="name" class="field" autocomplete="name" [value]="name()" (input)="onInput(name, $event)" />
                @if (fieldErrors()['name']) {
                  <p class="mt-1 text-sm text-danger">{{ fieldErrors()['name'] }}</p>
                }

                <label class="label mt-5 block" for="phone">Tu celular (WhatsApp)</label>
                <input
                  id="phone"
                  class="field"
                  type="tel"
                  inputmode="numeric"
                  autocomplete="tel"
                  placeholder="310 123 4567"
                  [value]="phone()"
                  (input)="onInput(phone, $event)"
                />
                @if (fieldErrors()['phone']) {
                  <p class="mt-1 text-sm text-danger">{{ fieldErrors()['phone'] }}</p>
                } @else if (phone() && !phoneOk()) {
                  <p class="mt-1 text-sm text-muted">Escribe un celular de 10 dígitos.</p>
                }
                <p class="mt-3 text-xs text-muted">Guardamos tu nombre y celular en este teléfono para la próxima vez.</p>
              }

              @if (formError()) {
                <p role="alert" class="mt-4 rounded-xl bg-paper p-3 text-sm font-semibold text-danger">{{ formError() }}</p>
              }
              <p class="mt-4 text-center text-xs text-muted">
                El establecimiento la confirma por WhatsApp. Pagar por adelantado es opcional.
              </p>
            </form>

            <!-- Siempre a la vista: qué se va a reservar, cuánto cuesta y el botón para pedirlo. -->
            <div class="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-white/95 backdrop-blur">
              <div class="mx-auto flex w-full max-w-lg items-center gap-3 px-5 py-3 lg:max-w-6xl lg:px-10">
                <div class="min-w-0 flex-1">
                  <p class="truncate font-extrabold">{{ shortDay(slot.start) }} · {{ to12h(slot.startTime) }}</p>
                  <p class="text-sm text-muted">Total {{ cop(slot.price) }}</p>
                </div>
                <button type="submit" form="datos" class="btn-primary w-auto shrink-0 px-6" [disabled]="submitting()">
                  {{ submitting() ? 'Enviando…' : 'Solicitar reserva' }}
                </button>
              </div>
            </div>
          }
        }

        </div>

        @if (hasAbout()) {
          <aside class="lg:sticky lg:top-6">
          <section class="mt-12 lg:mt-0 lg:rounded-2xl lg:border lg:border-line lg:bg-white lg:p-6" aria-labelledby="sobre-el-lugar">
            <h2 id="sobre-el-lugar" class="text-xl font-extrabold">Sobre el lugar</h2>
            @if (p.establishment.description) {
              <p class="mt-2 whitespace-pre-line text-muted">{{ p.establishment.description }}</p>
            }
            @if (p.establishment.amenities.length > 0) {
              <ul class="mt-4 flex flex-wrap gap-2" aria-label="Servicios">
                @for (a of p.establishment.amenities; track a) {
                  <li class="rounded-full border border-line bg-white px-3 py-1.5 text-sm font-bold">{{ amenityLabel[a] }}</li>
                }
              </ul>
            }
            @if (schedule().length > 0) {
              <h3 class="label">Horario de atención</h3>
              <dl class="rounded-2xl border border-line bg-white px-4 py-1">
                @for (d of schedule(); track d.label) {
                  <div class="flex justify-between gap-4 border-b border-line py-2.5 text-sm last:border-0">
                    <dt class="font-bold">{{ d.label }}</dt>
                    <dd [class.text-muted]="!d.hours">{{ d.hours ?? 'Cerrado' }}</dd>
                  </div>
                }
              </dl>
            }
            @if (p.establishment.cancellationPolicy) {
              <h3 class="label">Cancelaciones</h3>
              <p class="text-sm">{{ p.establishment.cancellationPolicy }}</p>
            }
          </section>
          </aside>
        }
        </div>
      } @else {
        <div class="py-24 text-center">
          <h1 class="text-2xl font-extrabold">
            {{ unavailable() ? 'No pudimos cargar esta página' : 'No encontramos este establecimiento' }}
          </h1>
          <p class="mt-3 text-muted">
            {{ unavailable() ? 'Inténtalo de nuevo en un momento.' : 'Revisa que el enlace esté bien escrito.' }}
          </p>
          <a routerLink="/" class="mt-6 inline-block font-bold underline">Ir al inicio</a>
        </div>
      }
    </main>
  `,
})
export class BookingPage {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly responseInit = inject(RESPONSE_INIT, { optional: true });
  private readonly slug = this.route.snapshot.paramMap.get('slug') ?? '';

  protected readonly sportLabel = SPORT_LABEL;
  protected readonly amenityLabel = AMENITY_LABEL;
  protected readonly initials = initials;
  protected readonly to12h = to12h;
  protected readonly slotLabel = slotLabel;
  protected readonly cop = formatCOP;
  protected readonly shortDay = formatShortDay;
  protected readonly clock = formatClock;
  protected readonly days = nextDays(14);

  private readonly result = toSignal(this.route.data.pipe(map((d) => d['page'] as PageResult)), { requireSync: true });
  protected readonly page = computed(() => {
    const r = this.result();
    return 'page' in r ? r.page : null;
  });
  protected readonly unavailable = computed(() => {
    const r = this.result();
    return 'error' in r && r.error === 'unavailable';
  });

  protected readonly directions = computed(() => {
    const e = this.page()?.establishment;
    return e ? mapsLink(e) : null;
  });
  protected readonly whatsapp = computed(() => {
    const e = this.page()?.establishment;
    return e ? waLink(e.phone, `Hola, vi la página de reservas de ${e.name}.`) : null;
  });
  /** El horario de lunes a domingo. Si el lugar no tiene ninguno configurado, no se muestra. */
  protected readonly schedule = computed(() => {
    const hours = this.page()?.establishment.hours ?? [];
    if (hours.length === 0) return [];
    return WEEK.map((d) => {
      const h = hours.find((x) => x.weekday === d.value);
      return { label: d.long, hours: h ? `${to12h(h.opens)} a ${to12h(h.closes)}` : null };
    });
  });
  protected readonly hasAbout = computed(() => {
    const e = this.page()?.establishment;
    return !!e && (!!e.description || e.amenities.length > 0 || e.hours.length > 0 || !!e.cancellationPolicy);
  });

  // Lo que la persona eligió. Lo que se usa de verdad (deporte, cancha) se calcula a partir de esto.
  private readonly pickedSport = signal<Sport | null>(null);
  private readonly pickedCourt = signal<string | null>(null);
  protected readonly date = signal(this.days[0].value);
  protected readonly picked = signal<Slot | null>(null);
  protected readonly choice = signal<PaymentChoice>('AT_COURT');

  protected readonly sports = computed(() => [...new Set((this.page()?.courts ?? []).map((c) => c.sport))]);
  protected readonly sport = computed(() => {
    const all = this.sports();
    const chosen = this.pickedSport();
    return chosen && all.includes(chosen) ? chosen : (all[0] ?? null);
  });
  protected readonly courts = computed(() => (this.page()?.courts ?? []).filter((c) => c.sport === this.sport()));
  protected readonly court = computed(() => {
    const all = this.courts();
    return all.find((c) => c.id === this.pickedCourt()) ?? all[0] ?? null;
  });

  /** La foto que se ve de la cancha elegida. Vuelve a la primera al cambiar de cancha. */
  protected readonly photoIndex = linkedSignal({ source: () => this.court()?.id, computation: () => 0 });
  protected readonly courtHasPhotos = computed(() => (this.court()?.photos.length ?? 0) > 0);

  private readonly slotsState = signal<SlotsState>({ status: 'idle' });
  protected readonly loading = computed(() => this.slotsState().status === 'loading');
  protected readonly ready = computed(() => this.slotsState().status === 'ready');
  protected readonly slots = computed(() => {
    const s = this.slotsState();
    return s.status === 'ready' ? s.slots : [];
  });
  protected readonly slotsError = computed(() => {
    const s = this.slotsState();
    return s.status === 'error' ? s.message : '';
  });
  protected readonly notice = signal('');

  protected readonly payOptions = computed(() => {
    const court = this.court();
    const slot = this.picked();
    if (!court || !slot) return [];
    const options: { value: PaymentChoice; label: string }[] = [{ value: 'AT_COURT', label: 'En la cancha' }];
    if (court.allowDeposit && court.depositAmount !== null) {
      options.push({ value: 'DEPOSIT', label: `Abono ${formatCOP(Math.min(court.depositAmount, slot.price))}` });
    }
    if (court.allowFullPayment) options.push({ value: 'FULL', label: `Todo ${formatCOP(slot.price)}` });
    return options;
  });
  protected readonly effectiveChoice = computed(() =>
    this.payOptions().some((o) => o.value === this.choice()) ? this.choice() : 'AT_COURT',
  );

  protected readonly name = signal('');
  protected readonly phone = signal('');
  protected readonly submitting = signal(false);
  protected readonly formError = signal('');
  protected readonly fieldErrors = signal<Record<string, string>>({});
  protected readonly phoneOk = computed(() => isMobilePhone(this.phone()));
  /** Si ya reservó desde este teléfono, no se le vuelven a pedir el nombre y el celular. */
  protected readonly knownPlayer = signal(false);
  /** Sus reservas en este establecimiento, guardadas en este teléfono. */
  protected readonly myBookings = signal<SavedBooking[]>([]);

  private readonly reload = new Subject<void>();

  constructor() {
    const result = this.result();
    if ('page' in result) {
      this.setMeta(result.page);
    } else {
      this.title.setTitle('Establecimiento no encontrado · CanchaYa');
      if (this.responseInit) this.responseInit.status = result.error === 'not-found' ? 404 : 503;
    }

    this.reload
      .pipe(
        switchMap(() => {
          const court = this.court();
          if (!court) return of<SlotsState>({ status: 'idle' });
          return this.api.availability(this.slug, court.id, this.date()).pipe(
            map((a): SlotsState => ({ status: 'ready', slots: a.slots })),
            startWith<SlotsState>({ status: 'loading' }),
            catchError((err: unknown) => of<SlotsState>({ status: 'error', message: friendlyError(err).message })),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.slotsState.set(state));

    // Los horarios dependen de la hora actual, así que se piden desde el navegador y no desde el servidor.
    // Lo guardado en el teléfono, igual: el servidor no lo conoce.
    afterNextRender(() => {
      this.loadPlayer();
      this.reload.next();
    });
  }

  private setMeta(p: PublicPage) {
    const title = `${p.establishment.name} · Reserva tu cancha`;
    const description = `Reserva tu cancha en ${p.establishment.name}, ${p.establishment.city}. Elige deporte, fecha y hora.`;
    this.title.setTitle(title);
    this.meta.updateTag({ name: 'description', content: description });
    this.meta.updateTag({ property: 'og:type', content: 'website' });
    this.meta.updateTag({ property: 'og:site_name', content: 'CanchaYa' });
    this.meta.updateTag({ property: 'og:title', content: title });
    this.meta.updateTag({ property: 'og:description', content: description });
    this.meta.updateTag({ property: 'og:url', content: `${environment.siteUrl}/${p.establishment.slug}` });
    // Si el lugar tiene fotos, WhatsApp muestra la primera; si no, la imagen de CanchaYa.
    // El ?v= cambia al cambiar la imagen por defecto: WhatsApp guarda la anterior.
    const photo = p.courts.find((c) => c.photos.length > 0)?.photos[0]?.url;
    this.meta.updateTag({ property: 'og:image', content: photo ?? `${environment.siteUrl}/og-default.png?v=2` });
    this.meta.updateTag({ name: 'twitter:card', content: 'summary_large_image' });
  }

  private loadPlayer() {
    const saved = player.get();
    if (saved.name.trim().length >= 2 && isMobilePhone(saved.phone)) {
      this.name.set(saved.name);
      this.phone.set(saved.phone);
      this.knownPlayer.set(true);
    }
    this.myBookings.set(player.upcoming(this.slug));
  }

  protected notMe() {
    player.forgetIdentity();
    this.name.set('');
    this.phone.set('');
    this.knownPlayer.set(false);
    setTimeout(() => document.getElementById('name')?.focus());
  }

  /** Marca lo que falta y lleva al primer campo con problema. Devuelve si se puede enviar. */
  private validate() {
    const errors: Record<string, string> = {};
    if (this.name().trim().length < 2) errors['name'] = 'Escribe tu nombre.';
    if (!this.phoneOk()) errors['phone'] = 'Escribe un celular de 10 dígitos.';
    this.fieldErrors.set(errors);
    const first = Object.keys(errors)[0];
    if (first) {
      this.knownPlayer.set(false);
      setTimeout(() => document.getElementById(first)?.focus());
    }
    return !first;
  }

  protected refresh() {
    this.picked.set(null);
    this.reload.next();
  }

  protected chooseSport(sport: Sport) {
    this.pickedSport.set(sport);
    this.pickedCourt.set(null);
    this.notice.set('');
    this.refresh();
  }

  protected chooseCourt(id: string) {
    this.pickedCourt.set(id);
    this.notice.set('');
    this.refresh();
  }

  protected chooseDate(date: string) {
    this.date.set(date);
    this.notice.set('');
    this.refresh();
  }

  protected pick(slot: Slot) {
    this.picked.set(slot);
    this.formError.set('');
    this.fieldErrors.set({});
    setTimeout(() => document.getElementById('datos')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }

  protected onInput(target: WritableSignal<string>, event: Event) {
    target.set((event.target as HTMLInputElement).value);
  }

  protected submit() {
    const court = this.court();
    const slot = this.picked();
    if (!court || !slot || this.submitting() || !this.validate()) return;
    const name = this.name().trim();
    const phone = normalizePhone(this.phone());

    this.submitting.set(true);
    this.formError.set('');
    this.fieldErrors.set({});
    this.api
      .book(this.slug, {
        courtId: court.id,
        start: slot.start,
        name,
        phone,
        paymentChoice: this.effectiveChoice(),
      })
      .subscribe({
        next: (booking) => {
          player.remember(name, phone, {
            token: booking.publicToken,
            slug: this.slug,
            court: court.name,
            start: booking.start,
            end: booking.end,
          });
          void this.router.navigate(['/r', booking.publicToken]);
        },
        error: (err: unknown) => {
          const e = friendlyError(err);
          this.submitting.set(false);
          if (e.status === 409 && /horario/i.test(e.message)) {
            // Alguien tomó el turno justo antes: se actualiza la lista y se avisa.
            this.notice.set(e.message);
            this.refresh();
          } else {
            this.formError.set(e.message);
            this.fieldErrors.set(e.fields);
            // Si la API objeta el nombre o el celular guardados, se muestran los campos para corregirlos.
            if (Object.keys(e.fields).length > 0) this.knownPlayer.set(false);
          }
        },
      });
  }
}
