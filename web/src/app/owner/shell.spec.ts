import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../core/auth';
import type { Plan, Role } from '../core/models';
import { Shell } from './shell';

async function setup(role: Role, plan?: Partial<Plan>, isPlatformAdmin = false) {
  await TestBed.configureTestingModule({
    imports: [Shell],
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
  }).compileComponents();
  TestBed.inject(AuthService).me.set({
    user: { id: 'u1', name: 'Pepe', email: 'p@test.com', role, establishmentId: 'e1', isPlatformAdmin },
    establishment: { id: 'e1', slug: 'los-llanos', name: 'Los Llanos', city: 'Yopal', phone: null, timezone: 'America/Bogota', paymentInstructions: null, address: null, mapsUrl: null, description: null, amenities: [], cancellationPolicy: null },
  });
  const fixture = TestBed.createComponent(Shell);
  await fixture.whenStable();
  if (plan) {
    const base: Plan = { state: 'TRIAL', activeUntil: '2099-01-10T05:00:00.000Z', graceEndsAt: '2099-01-15T05:00:00.000Z', daysLeft: 20, trialEndsAt: '2099-01-10T05:00:00.000Z', paidUntil: null, monthlyPrice: 79900, warnDaysBefore: 7, subscription: null };
    TestBed.inject(HttpTestingController).expectOne((r) => r.url.endsWith('/billing')).flush({ ...base, ...plan });
    await fixture.whenStable();
  }
  const el = fixture.nativeElement as HTMLElement;
  // El menú aparece dos veces: con nombres completos en computador y cortos en celular.
  const links = Array.from(el.querySelectorAll('aside nav a')).map((a) => a.textContent?.trim());
  const short = Array.from(el.querySelectorAll('nav a')).filter((a) => !a.closest('aside')).map((a) => a.textContent?.trim());
  return { links, short, el };
}

describe('Menú', () => {
  it('el dueño ve toda la configuración', async () => {
    const { links, short } = await setup('OWNER');
    expect(links).toEqual(['Agenda', 'Canchas y precios', 'Equipo', 'Mi establecimiento', 'Mi plan', 'Mi cuenta']);
    expect(short).toEqual(['Agenda', 'Canchas', 'Equipo', 'Negocio', 'Plan', 'Cuenta']);
  });

  it('el empleado solo ve la agenda y su cuenta', async () => {
    const { links } = await setup('STAFF');
    expect(links).toEqual(['Agenda', 'Mi cuenta']);
  });

  it('muestra el rol de quien tiene la sesión', async () => {
    expect((await setup('STAFF')).el.textContent).toContain('Empleado');
  });

  it('quien administra CanchaYa ve el panel solo en el menú de computador', async () => {
    const { links, short } = await setup('OWNER', undefined, true);
    expect(links.at(-1)).toBe('Administrar CanchaYa');
    expect(short).not.toContain('');
  });
});

describe('Aviso del plan', () => {
  const notice = (el: HTMLElement) => el.querySelector('[data-testid="aviso-plan"]');

  it('sin aviso cuando a la prueba le quedan muchos días', async () => {
    expect(notice((await setup('OWNER', { daysLeft: 20 })).el)).toBeNull();
  });

  it('avisa al dueño cuando la prueba está por terminar', async () => {
    const n = notice((await setup('OWNER', { daysLeft: 3 })).el)!;
    expect(n.textContent).toContain('Tu prueba gratis termina en 3 días');
    expect(n.querySelector('a')!.getAttribute('href')).toBe('/app/plan');
  });

  it('si ya se suscribió, no avisa del fin de la prueba', async () => {
    const sub = { status: 'AUTHORIZED' as const, payerEmail: 'p@test.com', amount: 79900, nextPaymentDate: null };
    expect(notice((await setup('OWNER', { daysLeft: 3, subscription: sub })).el)).toBeNull();
  });

  it('con el plan pausado, al empleado le pide avisarle al dueño (sin botón de pagar)', async () => {
    const n = notice((await setup('STAFF', { state: 'PAUSED', daysLeft: 0 })).el)!;
    expect(n.textContent).toContain('no está recibiendo reservas en línea');
    expect(n.textContent).toContain('Avísale al dueño');
    expect(n.querySelector('a')).toBeNull();
  });
});
