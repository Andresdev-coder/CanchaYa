import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../environments/environment';
import { AuthService } from './auth';
import { authInterceptor } from './auth.interceptor';
import type { Me } from './models';

const api = environment.apiUrl;
const me = { user: { id: 'u1', role: 'OWNER' } } as Me;

function setup() {
  TestBed.configureTestingModule({
    providers: [provideRouter([{ path: 'ingresar', children: [] }]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()],
  });
  return { client: TestBed.inject(HttpClient), http: TestBed.inject(HttpTestingController), auth: TestBed.inject(AuthService) };
}

describe('interceptor de la sesión', () => {
  it('lo privado va por el servidor de la web (/api), con la cabecera X-CanchaYa y sin token a la vista', () => {
    const { client, http } = setup();
    client.get(`${api}/bookings?date=2026-12-06`).subscribe();
    client.post(`${api}/auth/login`, {}).subscribe();
    const req = http.expectOne('/api/bookings?date=2026-12-06');
    expect(req.request.headers.get('X-CanchaYa')).toBe('1');
    expect(req.request.headers.has('Authorization')).toBe(false);
    http.expectOne('/api/auth/login');
  });

  it('lo público y otros sitios no se tocan', () => {
    const { client, http } = setup();
    client.get(`${api}/public/los-llanos`).subscribe();
    client.get('https://otro-sitio.example.com/datos').subscribe();
    expect(http.expectOne(`${api}/public/los-llanos`).request.headers.has('X-CanchaYa')).toBe(false);
    expect(http.expectOne('https://otro-sitio.example.com/datos').request.headers.has('X-CanchaYa')).toBe(false);
  });

  it('si la API responde 401 con una sesión abierta, la cierra', () => {
    const { client, http, auth } = setup();
    auth.me.set(me);
    client.get(`${api}/bookings`).subscribe({ error: () => undefined });
    http.expectOne('/api/bookings').flush({ message: 'Tu sesión ya no es válida' }, { status: 401, statusText: 'Unauthorized' });
    http.expectOne('/api/auth/logout').flush(null, { status: 204, statusText: 'No Content' });
    expect(auth.user()).toBeNull();
  });

  it('un 401 al ingresar (contraseña incorrecta) no cierra nada', () => {
    const { client, http, auth } = setup();
    auth.me.set(me);
    client.post(`${api}/auth/login`, {}).subscribe({ error: () => undefined });
    http.expectOne('/api/auth/login').flush({ message: 'Correo o contraseña incorrectos' }, { status: 401, statusText: 'Unauthorized' });
    http.expectNone('/api/auth/logout');
    expect(auth.user()).not.toBeNull();
  });

  it('un error distinto de 401 no cierra la sesión', () => {
    const { client, http, auth } = setup();
    auth.me.set(me);
    client.get(`${api}/bookings`).subscribe({ error: () => undefined });
    http.expectOne('/api/bookings').flush({ message: 'Error' }, { status: 500, statusText: 'Server Error' });
    expect(auth.user()).not.toBeNull();
  });
});
