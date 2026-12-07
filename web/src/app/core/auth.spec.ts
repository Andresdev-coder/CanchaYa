import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ActivatedRouteSnapshot, RouterStateSnapshot, UrlTree } from '@angular/router';
import { firstValueFrom, isObservable } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService } from './auth';
import { authGuard, guestGuard, ownerGuard } from './guards';
import type { Me } from './models';

const me: Me = {
  user: { id: 'u1', name: 'Diana', email: 'diana@test.com', role: 'OWNER', establishmentId: 'e1', hasRecoveryCode: true },
  establishment: { id: 'e1', slug: 'los-llanos', name: 'Complejo Los Llanos', city: 'Yopal', phone: null, timezone: 'America/Bogota', paymentInstructions: null, address: null, mapsUrl: null, description: null, amenities: [], cancellationPolicy: null },
};

function setup() {
  TestBed.configureTestingModule({
    providers: [provideRouter([{ path: 'ingresar', children: [] }]), provideHttpClient(), provideHttpClientTesting()],
  });
  return { auth: TestBed.inject(AuthService), http: TestBed.inject(HttpTestingController) };
}

const runGuard = async (guard: typeof authGuard) => {
  const result = TestBed.runInInjectionContext(() => guard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot));
  if (!isObservable(result)) throw new Error('la guarda debía devolver un Observable');
  return (await firstValueFrom(result)) as boolean | UrlTree;
};

const unauthorized = { status: 401, statusText: 'Unauthorized' };

describe('AuthService', () => {
  it('al ingresar carga al usuario; la sesión queda en la cookie que pone la API', async () => {
    const { auth, http } = setup();
    const done = firstValueFrom(auth.login('diana@test.com', '12345678'));

    http.expectOne(`${environment.apiUrl}/auth/login`).flush({ token: 'abc', user: me.user });
    http.expectOne(`${environment.apiUrl}/auth/me`).flush(me);
    await done;

    expect(auth.user()?.name).toBe('Diana');
    expect(auth.establishment()?.slug).toBe('los-llanos');
    expect(auth.isOwner()).toBe(true);
    expect(localStorage.length).toBe(0);
  });

  it('al registrarse deja la sesión iniciada sin pedir nada más', async () => {
    const { auth, http } = setup();
    const done = firstValueFrom(
      auth.register({ establishmentName: 'Complejo Los Llanos', name: 'Diana', email: 'diana@test.com', password: '12345678' }),
    );
    http.expectOne(`${environment.apiUrl}/auth/register`).flush({ token: 'xyz', user: me.user, establishment: me.establishment, recoveryCode: 'X' });
    await done;

    expect(auth.establishment()?.name).toBe('Complejo Los Llanos');
    http.verify();
  });

  it('pregunta a la API si hay sesión, y la segunda vez no vuelve a preguntar', async () => {
    const { auth, http } = setup();
    const first = firstValueFrom(auth.restore());
    http.expectOne(`${environment.apiUrl}/auth/me`).flush(me);
    expect(await first).toBe(true);

    expect(await firstValueFrom(auth.restore())).toBe(true);
    http.verify();
  });

  it('sin cookie o con una vencida, no hay sesión', async () => {
    const { auth, http } = setup();
    const result = firstValueFrom(auth.restore());
    http.expectOne(`${environment.apiUrl}/auth/me`).flush({ message: 'Token requerido' }, unauthorized);
    expect(await result).toBe(false);
    expect(auth.user()).toBeNull();
  });

  it('borra el token que versiones anteriores guardaban en el navegador', () => {
    localStorage.setItem('canchaya_token', 'viejo');
    setup().auth;
    expect(localStorage.getItem('canchaya_token')).toBeNull();
  });

  it('al cerrar sesión pide a la API borrar la cookie y olvida al usuario, aunque la API falle', () => {
    const { auth, http } = setup();
    auth.me.set(me);
    auth.logout();
    http.expectOne(`${environment.apiUrl}/auth/logout`).flush({}, { status: 500, statusText: 'Error' });
    expect(auth.user()).toBeNull();
  });
});

describe('guardas de las rutas', () => {
  /** Sin sesión, la API responde 401 a /auth/me. */
  const noSession = (http: HttpTestingController) =>
    http.expectOne(`${environment.apiUrl}/auth/me`).flush({ message: 'Token requerido' }, unauthorized);

  it('la zona privada manda a ingresar a quien no tiene sesión', async () => {
    const { http } = setup();
    const pending = runGuard(authGuard);
    noSession(http);
    const result = await pending;
    expect(result).not.toBe(true);
    expect((result as UrlTree).toString()).toBe('/ingresar');
  });

  it('la zona privada deja pasar a quien ya tiene sesión', async () => {
    const { auth } = setup();
    auth.me.set(me);
    expect(await runGuard(authGuard)).toBe(true);
  });

  it('ingresar y registrarse mandan a la agenda a quien ya tiene sesión', async () => {
    const { auth } = setup();
    auth.me.set(me);
    expect((await runGuard(guestGuard)) as UrlTree).toBeTruthy();
  });

  it('ingresar y registrarse están abiertas para quien no tiene sesión', async () => {
    const { http } = setup();
    const pending = runGuard(guestGuard);
    noSession(http);
    expect(await pending).toBe(true);
  });

  it('la configuración deja pasar al dueño', async () => {
    const { auth } = setup();
    auth.me.set(me);
    expect(await runGuard(ownerGuard)).toBe(true);
  });

  it('la configuración manda a la agenda al empleado', async () => {
    const { auth } = setup();
    auth.me.set({ ...me, user: { ...me.user, role: 'STAFF' } });
    const result = await runGuard(ownerGuard);
    expect(result).not.toBe(true);
    expect((result as UrlTree).toString()).toBe('/app');
  });
});
