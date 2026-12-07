import { Injectable, inject, signal } from '@angular/core';
import type { Plan } from './models';
import { OwnerApi } from './owner-api';

/** El plan del establecimiento, compartido entre el menú (para los avisos) y la página "Tu plan". */
@Injectable({ providedIn: 'root' })
export class PlanStore {
  private readonly api = inject(OwnerApi);
  readonly plan = signal<Plan | null>(null);

  load() {
    // Sin el plan solo faltan los avisos: un error aquí no debe molestar a nadie.
    this.api.plan().subscribe({ next: (p) => this.plan.set(p), error: () => undefined });
  }
}
