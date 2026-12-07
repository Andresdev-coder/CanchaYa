import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { environment } from '../../environments/environment';
import type { Me } from '../core/models';
import { Recover } from './recover';

const api = environment.apiUrl;
const me: Me = {
  user: { id: 'u1', name: 'Dueña', email: 'duena@test.com', role: 'OWNER', establishmentId: 'e1' },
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
  const submit = async () => {
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await fixture.whenStable();
  };
  const button = (label: string) => Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes(label))!;
  const http = TestBed.inject(HttpTestingController);

  /** Paso 1: pedir el código. */
  const askCode = async () => {
    await type('email', ' Duena@Test.com ');
    await submit();
    const req = http.expectOne(`${api}/auth/forgot`);
    expect(req.request.body).toEqual({ email: 'duena@test.com' });
    req.flush({ message: 'Si ese correo tiene una cuenta, te enviamos un código.' });
    await fixture.whenStable();
  };
  return { fixture, el, type, submit, button, http, askCode, text: () => el.textContent ?? '' };
}

afterEach(() => vi.useRealTimers());

describe('Recover', () => {
  it('pide el correo y, al enviarlo, pasa a pedir el código', async () => {
    const { el, text, askCode, button } = await setup();
    expect(button('Enviarme el código').disabled).toBe(true);
    await askCode();
    expect(text()).toContain('duena@test.com');
    expect(text()).toContain('Revisa también la carpeta de spam');
    expect(el.querySelector<HTMLInputElement>('#code')!.autocomplete).toBe('one-time-code');
  });

  it('con el código y la contraseña nueva, cambia la contraseña, carga la sesión y entra a la agenda', async () => {
    const { fixture, type, submit, http, askCode } = await setup();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    await askCode();
    await type('code', '123 456');
    await type('password', 'clave-nueva-1');
    await type('again', 'clave-nueva-1');
    await submit();

    const req = http.expectOne(`${api}/auth/reset`);
    expect(req.request.body).toEqual({ email: 'duena@test.com', code: '123456', newPassword: 'clave-nueva-1' });
    req.flush({ token: 't', user: me.user });
    http.expectOne(`${api}/auth/me`).flush(me);
    await fixture.whenStable();
    expect(navigate).toHaveBeenCalledWith(['/app']);
  });

  it('no deja enviar sin el código completo o con contraseñas distintas', async () => {
    const { type, text, button, askCode } = await setup();
    await askCode();
    await type('code', '1234');
    expect(text()).toContain('Escribe el código de 6 dígitos.');
    await type('code', '123456');
    await type('password', 'clave-nueva-1');
    await type('again', 'otra-cosa-22');
    expect(text()).toContain('no coinciden');
    expect(button('Cambiar contraseña y entrar').disabled).toBe(true);
  });

  it('si el código no sirve, lo explica', async () => {
    const { fixture, type, submit, http, text, askCode } = await setup();
    await askCode();
    await type('code', '000000');
    await type('password', 'clave-nueva-1');
    await type('again', 'clave-nueva-1');
    await submit();
    http
      .expectOne(`${api}/auth/reset`)
      .flush({ message: 'El código no es correcto o ya venció. Pide uno nuevo.' }, { status: 400, statusText: 'Bad Request' });
    await fixture.whenStable();
    expect(text()).toContain('El código no es correcto o ya venció');
    http.expectNone(`${api}/auth/me`);
  });

  it('reenviar el código espera 60 segundos', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { fixture, button, http, askCode } = await setup();
    await askCode();
    expect(button('Reenviar código').disabled).toBe(true);
    expect(button('Reenviar código').textContent).toContain('60 s');

    vi.advanceTimersByTime(60_000);
    await fixture.whenStable();
    expect(button('Reenviar código').disabled).toBe(false);
    button('Reenviar código').click();
    http.expectOne(`${api}/auth/forgot`);
  });

  it('si el envío de correos no está configurado, muestra el motivo', async () => {
    const { fixture, type, submit, http, text } = await setup();
    await type('email', 'duena@test.com');
    await submit();
    http.expectOne(`${api}/auth/forgot`).flush({ message: 'Por ahora no podemos enviar correos.' }, { status: 503, statusText: 'Unavailable' });
    await fixture.whenStable();
    expect(text()).toContain('Por ahora no podemos enviar correos.');
  });
});
