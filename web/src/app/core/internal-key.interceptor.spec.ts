import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../environments/environment';
import { INTERNAL_API_KEY } from './internal-key';
import { internalKeyInterceptor } from './internal-key.interceptor';

const api = environment.apiUrl;

function setup(key?: string | null) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withInterceptors([internalKeyInterceptor])),
      provideHttpClientTesting(),
      ...(key === undefined ? [] : [{ provide: INTERNAL_API_KEY, useValue: key }]),
    ],
  });
  return { client: TestBed.inject(HttpClient), http: TestBed.inject(HttpTestingController) };
}

describe('clave interna del frontend', () => {
  it('en el servidor, agrega la clave a las peticiones a la API', () => {
    const { client, http } = setup('clave-secreta');
    client.get(`${api}/public/los-llanos`).subscribe();
    expect(http.expectOne(`${api}/public/los-llanos`).request.headers.get('X-Internal-Key')).toBe('clave-secreta');
  });

  it('no la manda a ningún otro sitio', () => {
    const { client, http } = setup('clave-secreta');
    client.get('https://otro-sitio.example.com/datos').subscribe();
    expect(http.expectOne('https://otro-sitio.example.com/datos').request.headers.has('X-Internal-Key')).toBe(false);
  });

  it('en el navegador (sin clave configurada) no manda nada', () => {
    const { client, http } = setup();
    client.get(`${api}/public/los-llanos`).subscribe();
    expect(http.expectOne(`${api}/public/los-llanos`).request.headers.has('X-Internal-Key')).toBe(false);
  });

  it('una clave vacía tampoco se manda', () => {
    const { client, http } = setup('');
    client.get(`${api}/public/los-llanos`).subscribe();
    expect(http.expectOne(`${api}/public/los-llanos`).request.headers.has('X-Internal-Key')).toBe(false);
  });

  it('el valor por defecto de la clave es null: el navegador nunca la tiene', () => {
    TestBed.configureTestingModule({});
    expect(TestBed.inject(INTERNAL_API_KEY)).toBeNull();
  });
});
