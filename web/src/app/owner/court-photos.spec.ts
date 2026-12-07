import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { authInterceptor } from '../core/auth.interceptor';
import type { OwnerPhoto, UploadSignature } from '../core/models';
import { CourtPhotos } from './court-photos';

/** Con el interceptor, lo privado sale por el servidor de la web. */
const api = '/api';
const photo = (n: number): OwnerPhoto => ({ id: `p${n}`, url: `https://res.cloudinary.com/demo/image/upload/foto${n}.jpg` });
const sig: UploadSignature = {
  cloudName: 'demo', apiKey: '123456', folder: 'canchaya/e1/c1', allowedFormats: 'jpg,jpeg,png,webp,heic', timestamp: 1700000000, signature: 'firma',
};
const CLOUDINARY = 'https://api.cloudinary.com/v1_1/demo/image/upload';

let current: ComponentFixture<CourtPhotos>;
const settle = () => current.whenStable();

async function setup(initial: OwnerPhoto[]) {
  await TestBed.configureTestingModule({
    imports: [CourtPhotos],
    providers: [provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()],
  }).compileComponents();
  const fixture = TestBed.createComponent(CourtPhotos);
  current = fixture;
  fixture.componentRef.setInput('courtId', 'c1');
  const http = TestBed.inject(HttpTestingController);
  await fixture.whenStable();
  http.expectOne(`${api}/courts/c1/photos`).flush(initial);
  await fixture.whenStable();

  const el = fixture.nativeElement as HTMLElement;
  const choose = async (...files: File[]) => {
    const input = el.querySelector<HTMLInputElement>('#court-photo-input')!;
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change'));
    await fixture.whenStable();
  };
  const press = async (label: string, index = 0) => {
    const buttons = Array.from(el.querySelectorAll('button')).filter(
      (b) => b.textContent?.trim() === label || b.getAttribute('aria-label')?.includes(label),
    );
    buttons[index].click();
    await fixture.whenStable();
  };
  return { el, http, choose, press, text: () => el.textContent ?? '' };
}

const jpg = (name = 'cancha.jpg', bytes = 1000) => new File([new Uint8Array(bytes)], name, { type: 'image/jpeg' });

describe('CourtPhotos', () => {
  it('muestra las fotos guardadas y el botón para agregar', async () => {
    const { el, text } = await setup([photo(1), photo(2)]);
    expect(el.querySelectorAll('img')).toHaveLength(2);
    expect(text()).toContain('Agregar otra foto');
  });

  it('con 5 fotos ya no ofrece agregar más', async () => {
    const { el } = await setup([1, 2, 3, 4, 5].map(photo));
    expect(el.querySelector('#court-photo-input')).toBeNull();
  });

  it('sube la foto: pide el permiso, la manda a Cloudinary sin la sesión y la registra en la API', async () => {
    const { el, http, choose, text } = await setup([]);
    await choose(jpg());

    // Lo privado va por el servidor de la web, con la cookie; a Cloudinary va directo y sin nada de la sesión.
    const signReq = http.expectOne(`${api}/courts/c1/photos/signature`);
    expect(signReq.request.headers.get('X-CanchaYa')).toBe('1');
    signReq.flush(sig);
    await settle();

    const upload = http.expectOne(CLOUDINARY);
    expect(upload.request.method).toBe('POST');
    // La sesión del dueño nunca sale hacia otro sitio.
    expect(upload.request.headers.has('X-CanchaYa')).toBe(false);
    expect(upload.request.withCredentials).toBe(false);
    const form = upload.request.body as FormData;
    expect(form.get('api_key')).toBe('123456');
    expect(form.get('signature')).toBe('firma');
    expect(form.get('folder')).toBe('canchaya/e1/c1');
    expect(form.get('timestamp')).toBe('1700000000');
    expect((form.get('file') as File).name).toBe('cancha.jpg');
    upload.flush({ public_id: 'canchaya/e1/c1/abc' });
    await settle();

    const add = http.expectOne(`${api}/courts/c1/photos`);
    expect(add.request.body).toEqual({ publicId: 'canchaya/e1/c1/abc' });
    add.flush([photo(1)]);
    await settle();

    expect(el.querySelectorAll('img')).toHaveLength(1);
    expect(text()).toContain('Foto agregada.');
  });

  it('una foto de más de 10 MB no se sube y se explica por qué', async () => {
    const { http, choose, text } = await setup([]);
    await choose(jpg('enorme.jpg', 11 * 1024 * 1024));
    expect(text()).toContain('pesa más de 10 MB');
    http.expectNone(`${api}/courts/c1/photos/signature`);
  });

  it('si Cloudinary rechaza la foto, lo explica en palabras simples', async () => {
    const { http, choose, text } = await setup([]);
    await choose(jpg('documento.pdf'));
    http.expectOne(`${api}/courts/c1/photos/signature`).flush(sig);
    await settle();
    http.expectOne(CLOUDINARY).flush({ error: { message: 'Invalid image file' } }, { status: 400, statusText: 'Bad Request' });
    await settle();
    expect(text()).toContain('No se pudo subir la foto');
    expect(text()).toContain('Detalle: Invalid image file');
    http.expectNone(`${api}/courts/c1/photos`);
  });

  it('mover una foto manda el nuevo orden', async () => {
    const { http, press } = await setup([photo(1), photo(2)]);
    await press('Mover la foto 1 después');
    const req = http.expectOne(`${api}/courts/c1/photos/order`);
    expect(req.request.body).toEqual({ ids: ['p2', 'p1'] });
  });

  it('quitar una foto la borra; si la API falla, vuelve a aparecer con el motivo', async () => {
    const { el, http, press, text } = await setup([photo(1), photo(2)]);
    await press('Quitar');
    expect(el.querySelectorAll('img')).toHaveLength(1);

    const req = http.expectOne(`${api}/courts/c1/photos/p1`);
    expect(req.request.method).toBe('DELETE');
    req.flush({ message: 'Foto no encontrada' }, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(el.querySelectorAll('img')).toHaveLength(2);
    expect(text()).toContain('Foto no encontrada');
  });
});
