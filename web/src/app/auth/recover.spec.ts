import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { environment } from '../../environments/environment';
import type { Me } from '../core/models';
import { session } from '../core/session';
import { Recover } from './recover';

const api = environment.apiUrl;
const me: Me = {
  user: { id: 'u1', name: 'Dueña', email: 'duena@test.com', role: 'OWNER', establishmentId: 'e1', hasRecoveryCode: true },
  establishment: { id: 'e1', slug: 'los-llanos', name: 'Los Llanos', city: 'Yopal', phone: null, timezone: 'America/Bogota', paymentInstructions: null, address: null, mapsUrl: null, description: null, amenities: [], cancellationPolicy: null },
};

async function setup() {
  await TestBed.configureTestingModule({
    imports: [Recover],
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
  }).compileComponents();
  const fixture = TestBed.createComponent(Recover);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const type = async (id: string, value: string) => {
    const input = el.querySelector<HTMLInputElement>(`#${id}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };
  const fill = async (code = 'k7qm 3xra 9pwd', password = 'clave-nueva-1', again = password) => {
    await type('email', ' Duena@Test.com ');
    await type('code', code);
    await type('password', password);
    await type('again', again);
  };
  const submit = async () => {
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await fixture.whenStable();
  };
  const button = (label: string) => Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes(label))!;
  return { fixture, el, fill, submit, button, http: TestBed.inject(HttpTestingController), text: () => el.textContent ?? '' };
}

afterEach(() => session.clear());

describe('Recover', () => {
  it('no deja enviar hasta tener correo, código completo y contraseñas iguales', async () => {
    const { fill, button, text } = await setup();
    await fill('K7QM-3XRA');
    expect(text()).toContain('código de recuperación completo');
    expect(button('Recuperar mi cuenta').disabled).toBe(true);

    await fill('K7QM-3XRA-9PWD', 'clave-nueva-1', 'otra-cosa-22');
    expect(text()).toContain('no coinciden');
    await fill();
    expect(button('Recuperar mi cuenta').disabled).toBe(false);
  });

  it('recupera la cuenta, guarda la sesión y muestra el código nuevo antes de entrar', async () => {
    const { fixture, fill, submit, button, http, el } = await setup();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    await fill();
    await submit();

    const req = http.expectOne(`${api}/auth/recover`);
    expect(req.request.body).toEqual({ email: 'duena@test.com', code: 'k7qm 3xra 9pwd', newPassword: 'clave-nueva-1' });
    req.flush({ token: 'sesion-nueva', user: me.user, recoveryCode: 'NUEV-OCOD-IGO2' });
    await fixture.whenStable();
    expect(session.get()).toBe('sesion-nueva');
    http.expectOne(`${api}/auth/me`).flush(me);
    await fixture.whenStable();

    expect(el.querySelector('[data-testid="recovery-code"]')?.textContent?.trim()).toBe('NUEV-OCOD-IGO2');
    // Sin confirmar que lo guardó, no sigue.
    expect(button('Ir a mi agenda').disabled).toBe(true);
    el.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    await fixture.whenStable();
    button('Ir a mi agenda').click();
    expect(navigate).toHaveBeenCalledWith(['/app']);
  });

  it('si el código no sirve, muestra el motivo y no guarda sesión', async () => {
    const { fixture, fill, submit, http, text } = await setup();
    await fill();
    await submit();
    http
      .expectOne(`${api}/auth/recover`)
      .flush({ message: 'El correo o el código de recuperación no son correctos' }, { status: 400, statusText: 'Bad Request' });
    await fixture.whenStable();
    expect(text()).toContain('El correo o el código de recuperación no son correctos');
    expect(session.get()).toBeNull();
  });
});
