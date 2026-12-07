import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../environments/environment';
import { AuthService } from '../core/auth';
import type { Role } from '../core/models';
import { Account } from './account';

const api = environment.apiUrl;

async function setup(role: Role, hasRecoveryCode: boolean) {
  await TestBed.configureTestingModule({
    imports: [Account],
    providers: [provideHttpClient(), provideHttpClientTesting()],
  }).compileComponents();
  const auth = TestBed.inject(AuthService);
  auth.me.set({
    user: { id: 'u1', name: 'Dueña', email: 'duena@test.com', role, establishmentId: 'e1', hasRecoveryCode },
    establishment: { id: 'e1', slug: 'los-llanos', name: 'Los Llanos', city: 'Yopal', phone: null, timezone: 'America/Bogota', paymentInstructions: null, address: null, mapsUrl: null, description: null, amenities: [], cancellationPolicy: null },
  });
  const fixture = TestBed.createComponent(Account);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, auth, http: TestBed.inject(HttpTestingController), text: () => el.textContent ?? '' };
}

describe('Account: código de recuperación', () => {
  it('el empleado no ve la sección', async () => {
    const { el } = await setup('STAFF', false);
    expect(el.querySelector('#codigo-recuperacion')).toBeNull();
  });

  it('al dueño sin código le avisa, y al crearlo lo muestra una vez', async () => {
    const { fixture, el, auth, http, text } = await setup('OWNER', false);
    expect(text()).toContain('Aún no tienes código');

    const input = el.querySelector<HTMLInputElement>('#code-password')!;
    input.value = 'mi-clave-123';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    el.querySelector('#codigo-recuperacion')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await fixture.whenStable();

    const req = http.expectOne(`${api}/auth/recovery-code`);
    expect(req.request.body).toEqual({ password: 'mi-clave-123' });
    req.flush({ recoveryCode: 'ABCD-EFGH-JKMN' });
    await fixture.whenStable();

    expect(el.querySelector('[data-testid="recovery-code"]')?.textContent?.trim()).toBe('ABCD-EFGH-JKMN');
    expect(auth.user()?.hasRecoveryCode).toBe(true);
  });

  it('con la contraseña equivocada muestra el motivo', async () => {
    const { fixture, el, http, text } = await setup('OWNER', true);
    expect(text()).toContain('Ya tienes un código');
    const input = el.querySelector<HTMLInputElement>('#code-password')!;
    input.value = 'mala';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    el.querySelector('#codigo-recuperacion')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await fixture.whenStable();
    http.expectOne(`${api}/auth/recovery-code`).flush({ message: 'La contraseña no es correcta' }, { status: 400, statusText: 'Bad Request' });
    await fixture.whenStable();
    expect(text()).toContain('La contraseña no es correcta');
    expect(el.querySelector('[data-testid="recovery-code"]')).toBeNull();
  });
});
