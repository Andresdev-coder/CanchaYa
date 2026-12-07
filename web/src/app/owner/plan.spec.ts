import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { environment } from '../../environments/environment';
import { AuthService } from '../core/auth';
import type { Plan } from '../core/models';
import { PlanStore } from '../core/plan-store';
import { PlanPage } from './plan';

const api = environment.apiUrl;
let current: ComponentFixture<PlanPage>;

const trial: Plan = {
  state: 'TRIAL',
  activeUntil: '2099-01-10T05:00:00.000Z',
  graceEndsAt: '2099-01-15T05:00:00.000Z',
  daysLeft: 12,
  trialEndsAt: '2099-01-10T05:00:00.000Z',
  paidUntil: null,
  monthlyPrice: 79900,
  warnDaysBefore: 7,
  paymentsEnabled: true,
  subscription: null,
  payments: [],
};

async function setup(plan: Partial<Plan>, query: Record<string, string> = {}) {
  // Ir a Mercado Pago saldría de la página de pruebas: se reemplaza por un espía.
  const assign = vi.spyOn(PlanPage.prototype as unknown as { leaveTo: (url: string) => void }, 'leaveTo').mockImplementation(() => undefined);
  await TestBed.configureTestingModule({
    imports: [PlanPage],
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
    ],
  }).compileComponents();
  TestBed.inject(AuthService).me.set({
    user: { id: 'u1', name: 'Pepe', email: 'pepe@test.com', role: 'OWNER', establishmentId: 'e1' },
    establishment: { id: 'e1', slug: 'los-llanos', name: 'Los Llanos', city: 'Yopal', phone: null, timezone: 'America/Bogota', paymentInstructions: null, address: null, mapsUrl: null, description: null, amenities: [], cancellationPolicy: null },
  });
  current = TestBed.createComponent(PlanPage);
  const http = TestBed.inject(HttpTestingController);
  const req = http.expectOne((r) => r.url === `${api}/billing`);
  const sync = req.request.params.get('sync');
  req.flush({ ...trial, ...plan });
  await current.whenStable();
  const el = current.nativeElement as HTMLElement;
  const press = async (text: string) => {
    const b = Array.from(el.querySelectorAll('button')).find((x) => x.textContent?.includes(text));
    if (!b) throw new Error(`No encontré el botón "${text}"`);
    b.click();
    await current.whenStable();
  };
  return { el, http, press, assign, sync, text: () => el.textContent ?? '' };
}

afterEach(() => vi.restoreAllMocks());

describe('Tu plan', () => {
  it('muestra los días de prueba y suscribirse lleva a Mercado Pago', async () => {
    const { http, assign, text, el } = await setup({});
    expect(text()).toContain('Te quedan 12 días');
    expect(text()).toContain('79.900');
    expect(el.querySelector<HTMLInputElement>('#payer')!.value).toBe('pepe@test.com');

    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await current.whenStable();
    const req = http.expectOne(`${api}/billing/subscribe`);
    expect(req.request.body).toEqual({ payerEmail: 'pepe@test.com' });
    req.flush({ initPoint: 'https://mp.example/checkout/1' });
    expect(assign).toHaveBeenCalledWith('https://mp.example/checkout/1');
  });

  it('sin Mercado Pago configurado no ofrece pagar en línea', async () => {
    const { el, text } = await setup({ paymentsEnabled: false });
    expect(el.querySelector('form')).toBeNull();
    expect(text()).toContain('Los pagos en línea estarán disponibles pronto');
  });

  it('con suscripción activa, cancelar pide confirmación y actualiza el aviso del menú', async () => {
    const sub = { status: 'AUTHORIZED' as const, payerEmail: 'paga@test.com', amount: 79900, nextPaymentDate: '2099-01-10T05:00:00.000Z' };
    const { http, press, text, el } = await setup({ subscription: sub });
    expect(el.querySelector('form')).toBeNull();
    expect(text()).toContain('Activa: se cobra sola cada mes');

    await press('Cancelar suscripción');
    expect(text()).toContain('¿Cancelar? No se harán más cobros');
    await press('Sí, cancelar');
    http.expectOne(`${api}/billing/cancel`).flush({ ...trial, subscription: null });
    await current.whenStable();
    expect(text()).toContain('Suscríbete con Mercado Pago');
    expect(TestBed.inject(PlanStore).plan()?.subscription).toBeNull();
  });

  it('al volver de Mercado Pago consulta el estado real (sync)', async () => {
    const { sync } = await setup({}, { preapproval_id: 'pre-1' });
    expect(sync).toBe('1');
  });

  it('plan pausado: explica que la agenda sigue y que al pagar se reactiva', async () => {
    const { text } = await setup({ state: 'PAUSED', daysLeft: 0 });
    expect(text()).toContain('Plan pausado');
    expect(text()).toContain('al pagar, se reactiva al instante');
  });
});
