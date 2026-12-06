import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, afterNextRender, computed, inject, input, signal } from '@angular/core';
import { concatMap, from, map, switchMap } from 'rxjs';
import { friendlyError } from '../core/api';
import type { OwnerPhoto } from '../core/models';
import { OwnerApi } from '../core/owner-api';

/** Lo mismo que permite la API. */
export const MAX_PHOTOS = 5;
/** El límite de Cloudinary en su plan gratuito. */
const MAX_BYTES = 10 * 1024 * 1024;

/** Las fotos de una cancha: subirlas, ordenarlas y quitarlas. La primera es la que ven primero los jugadores. */
@Component({
  selector: 'app-court-photos',
  host: { class: 'block' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset class="rounded-2xl border border-line p-4">
      <legend class="px-1 text-sm font-bold">Fotos</legend>
      <p class="text-sm text-muted">Hasta {{ max }} fotos. La primera es la que ven primero los jugadores.</p>

      @if (loading()) {
        <p class="py-4 text-center text-sm text-muted" aria-live="polite">Cargando fotos…</p>
      } @else {
        @if (photos().length > 0) {
          <ul class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            @for (p of photos(); track p.id; let i = $index; let last = $last) {
              <li class="overflow-hidden rounded-xl border border-line bg-white">
                <img [src]="p.url" [alt]="'Foto ' + (i + 1)" class="aspect-[4/3] w-full object-cover" loading="lazy" />
                <div class="flex items-center justify-between gap-1 p-1.5">
                  <button type="button" class="chip size-9 min-h-9 px-0" [disabled]="busy() || i === 0" [attr.aria-label]="'Mover la foto ' + (i + 1) + ' antes'" (click)="move(i, -1)">‹</button>
                  <button type="button" class="min-h-9 px-2 text-xs font-bold text-danger" [disabled]="busy()" (click)="remove(p)">Quitar</button>
                  <button type="button" class="chip size-9 min-h-9 px-0" [disabled]="busy() || last" [attr.aria-label]="'Mover la foto ' + (i + 1) + ' después'" (click)="move(i, 1)">›</button>
                </div>
              </li>
            }
          </ul>
        }

        @if (status()) {
          <p class="mt-3 text-center text-sm font-semibold" aria-live="polite">{{ status() }}</p>
        }
        @if (error()) {
          <p role="alert" class="mt-3 rounded-xl bg-soft p-3 text-sm font-semibold text-danger">{{ error() }}</p>
        }

        @if (room() > 0) {
          <label class="btn-outline mt-3 flex cursor-pointer items-center justify-center" [class.opacity-50]="busy()">
            {{ photos().length === 0 ? 'Agregar fotos' : 'Agregar otra foto' }}
            <input
              id="court-photo-input"
              type="file"
              accept="image/*"
              multiple
              class="sr-only"
              [disabled]="busy()"
              (change)="onFiles($event)"
            />
          </label>
        }
      }
    </fieldset>
  `,
})
export class CourtPhotos {
  readonly courtId = input.required<string>();

  private readonly api = inject(OwnerApi);

  protected readonly max = MAX_PHOTOS;
  protected readonly photos = signal<OwnerPhoto[]>([]);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly status = signal('');
  protected readonly error = signal('');
  protected readonly room = computed(() => MAX_PHOTOS - this.photos().length);

  constructor() {
    afterNextRender(() => {
      this.api.photos(this.courtId()).subscribe({
        next: (list) => {
          this.photos.set(list);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.error.set(friendlyError(err).message);
          this.loading.set(false);
        },
      });
    });
  }

  protected onFiles(event: Event) {
    const input = event.target as HTMLInputElement;
    const all = Array.from(input.files ?? []);
    input.value = ''; // para poder elegir la misma foto otra vez
    if (all.length === 0 || this.busy()) return;

    this.error.set('');
    const tooBig = all.filter((f) => f.size > MAX_BYTES);
    const files = all.filter((f) => f.size <= MAX_BYTES).slice(0, this.room());
    if (tooBig.length > 0) this.error.set('Una foto pesa más de 10 MB y no se subió. Prueba con una más liviana.');
    else if (all.length > files.length) this.error.set(`Solo caben ${MAX_PHOTOS} fotos: se subieron las primeras.`);
    if (files.length === 0) return;

    const courtId = this.courtId();
    this.busy.set(true);
    let done = 0;
    this.status.set(files.length === 1 ? 'Subiendo foto…' : `Subiendo fotos (0 de ${files.length})…`);

    // Una a la vez: firma, subida a Cloudinary y registro en la API.
    from(files)
      .pipe(
        concatMap((file) =>
          this.api.photoSignature(courtId).pipe(
            switchMap((sig) => this.api.uploadToCloudinary(sig, file)),
            switchMap((uploaded) => this.api.addPhoto(courtId, uploaded.public_id)),
            map((list) => {
              done++;
              if (files.length > 1) this.status.set(`Subiendo fotos (${done} de ${files.length})…`);
              return list;
            }),
          ),
        ),
      )
      .subscribe({
        next: (list) => this.photos.set(list),
        error: (err: unknown) => {
          this.busy.set(false);
          this.status.set('');
          this.error.set(uploadError(err));
        },
        complete: () => {
          this.busy.set(false);
          this.status.set(files.length === 1 ? 'Foto agregada.' : 'Fotos agregadas.');
        },
      });
  }

  protected move(index: number, step: -1 | 1) {
    const list = [...this.photos()];
    const target = index + step;
    if (target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    this.save(this.api.reorderPhotos(this.courtId(), list.map((p) => p.id)), list);
  }

  protected remove(photo: OwnerPhoto) {
    this.save(this.api.deletePhoto(this.courtId(), photo.id), this.photos().filter((p) => p.id !== photo.id));
  }

  /** Muestra el cambio de una vez y lo confirma con lo que responde la API; si falla, vuelve a como estaba. */
  private save(request: ReturnType<OwnerApi['reorderPhotos']>, optimistic: OwnerPhoto[]) {
    const before = this.photos();
    this.photos.set(optimistic);
    this.busy.set(true);
    this.error.set('');
    this.status.set('');
    request.subscribe({
      next: (list) => {
        this.photos.set(list);
        this.busy.set(false);
      },
      error: (err: unknown) => {
        this.photos.set(before);
        this.busy.set(false);
        this.error.set(friendlyError(err).message);
      },
    });
  }
}

/** Cloudinary responde con su propio formato de error; la API de CanchaYa, con el suyo. */
function uploadError(err: unknown) {
  if (err instanceof HttpErrorResponse && err.url?.startsWith('https://api.cloudinary.com/')) {
    // El motivo que da Cloudinary (nunca incluye el secreto) sirve para saber si falla la foto o la configuración.
    const reason = (err.error as { error?: { message?: string } } | null)?.error?.message;
    const base = 'No se pudo subir la foto. Usa una foto JPG, PNG o HEIC e inténtalo de nuevo.';
    return reason ? `${base} (Detalle: ${reason.slice(0, 160)})` : base;
  }
  return friendlyError(err).message;
}
