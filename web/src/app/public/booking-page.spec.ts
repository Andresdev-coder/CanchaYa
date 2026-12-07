import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import type { Availability, PublicEstablishment, PublicPage, Slot } from '../core/models';
import { player } from '../core/player';
import { BookingPage } from './booking-page';

const KEY = 'canchaya_jugador';

const page: PublicPage = {
  establishment: {
    slug: 'los-llanos', name: 'Complejo Los Llanos', city: 'Yopal', phone: '3101234567',
    address: null, mapsUrl: null, description: null, amenities: [], cancellationPolicy: null, hours: [], acceptingBookings: true,
  },
  courts: [
    { id: 'c1', name: 'Cancha 1', sport: 'FOOTBALL', surface: 'Sintética', slotMinutes: 60, allowDeposit: true, depositAmount: 30000, allowFullPayment: true, photos: [] },
  ],
};

// Un turno lejano en el futuro: las pruebas no dependen del día en que corran.
const slot: Slot = {
  start: '2099-10-30T00:00:00.000Z', end: '2099-10-30T01:00:00.000Z', startTime: '19:00', endTime: '20:00', price: 90000, available: true,
};

let current: ComponentFixture<BookingPage>;

async function setup(saved?: object, place: Partial<PublicEstablishment> = {}) {
  localStorage.clear();
  if (saved) localStorage.setItem(KEY, JSON.stringify(saved));

  await TestBed.configureTestingModule({
    imports: [BookingPage],
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { paramMap: convertToParamMap({ slug: 'los-llanos' }) }, data: of({ page: { page: { ...page, establishment: { ...page.establishment, ...place } } } }) },
      },
    ],
  }).compileComponents();

  const fixture = TestBed.createComponent(BookingPage);
  current = fixture;
  const http = TestBed.inject(HttpTestingController);
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  await fixture.whenStable();

  const availability: Availability = { date: '2099-10-29', court: { id: 'c1', name: 'Cancha 1', sport: 'FOOTBALL', slotMinutes: 60 }, slots: [slot] };
  http.expectOne((r) => r.url.endsWith('/public/los-llanos/availability')).flush(availability);
  await fixture.whenStable();

  const el = fixture.nativeElement as HTMLElement;
  const press = async (text: string) => {
    const button = Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes(text));
    if (!button) throw new Error(`No encontré el botón "${text}"`);
    button.click();
    await fixture.whenStable();
  };
  const type = async (selector: string, value: string) => {
    const input = el.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };
  /** El botón de la barra fija envía el formulario, como lo haría el navegador. */
  const send = async () => {
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await fixture.whenStable();
  };
  return { el, http, navigate, press, type, send, text: () => el.textContent ?? '' };
}

// El entorno de pruebas no desplaza la página; elegir un turno la desplaza hasta el formulario.
beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => undefined;
});
afterEach(() => localStorage.clear());

describe('BookingPage', () => {
  it('con el plan pausado no muestra el formulario y ofrece escribir por WhatsApp', async () => {
    const { el, text } = await setup(undefined, { acceptingBookings: false });
    expect(el.querySelector('[data-testid="sin-reservas"]')).not.toBeNull();
    expect(text()).toContain('no estamos recibiendo reservas en línea');
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector<HTMLAnchorElement>('[data-testid="sin-reservas"] a')!.href).toContain('wa.me');
  });

  it('al elegir un turno aparece la barra fija con el resumen y el botón', async () => {
    const { el, press, text } = await setup();
    expect(el.querySelector('button[form="datos"]')).toBeNull();

    await press('7:00 pm');
    const bar = el.querySelector('button[form="datos"]')!;
    expect(bar.textContent).toContain('Solicitar reserva');
    expect(text()).toContain('Total');
    expect(text()).toMatch(/90\.000/);
  });

  it('sin datos, no envía y dice qué falta', async () => {
    const { http, press, send, text } = await setup();
    await press('7:00 pm');
    await send();

    expect(text()).toContain('Escribe tu nombre.');
    expect(text()).toContain('Escribe un celular de 10 dígitos.');
    http.expectNone((r) => r.method === 'POST');
  });

  it('reserva, recuerda al jugador y su reserva en el teléfono, y abre el enlace privado', async () => {
    const { http, navigate, press, type, send } = await setup();
    await press('7:00 pm');
    await type('#name', '  Camilo Torres ');
    await type('#phone', '310 123 4567');
    await send();

    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/public/los-llanos/bookings'));
    expect(req.request.body).toMatchObject({ courtId: 'c1', start: slot.start, name: 'Camilo Torres', phone: '3101234567' });
    req.flush({ id: 'b1', publicToken: 'tok1', status: 'PENDING', paymentChoice: 'AT_COURT', price: 90000, amountDue: 0, start: slot.start, end: slot.end });
    await current.whenStable();

    expect(navigate).toHaveBeenCalledWith(['/r', 'tok1']);
    const saved = player.get();
    expect(saved.name).toBe('Camilo Torres');
    expect(saved.phone).toBe('3101234567');
    expect(saved.bookings).toEqual([{ token: 'tok1', slug: 'los-llanos', court: 'Cancha 1', start: slot.start, end: slot.end }]);
  });

  it('si ya reservó desde este teléfono, no le pide sus datos otra vez', async () => {
    const { el, http, press, send, text } = await setup({ name: 'Camilo Torres', phone: '3101234567', bookings: [] });
    await press('7:00 pm');

    expect(el.querySelector('#name')).toBeNull();
    expect(text()).toContain('Reservas como');
    expect(text()).toContain('Camilo Torres');

    await send();
    const req = http.expectOne((r) => r.method === 'POST');
    expect(req.request.body).toMatchObject({ name: 'Camilo Torres', phone: '3101234567' });
  });

  it('"No soy yo" borra el nombre y el celular y vuelve a pedirlos', async () => {
    const { el, press, text } = await setup({ name: 'Camilo Torres', phone: '3101234567', bookings: [] });
    await press('7:00 pm');
    await press('No soy yo');

    expect(el.querySelector<HTMLInputElement>('#name')!.value).toBe('');
    expect(text()).not.toContain('Reservas como');
    expect(player.get().name).toBe('');
  });

  it('muestra las reservas de este lugar hechas desde el teléfono, sin las pasadas ni las de otros lugares', async () => {
    const future = { token: 'futura', slug: 'los-llanos', court: 'Cancha 2', start: slot.start, end: slot.end };
    const past = { token: 'pasada', slug: 'los-llanos', court: 'Cancha 1', start: '2020-01-01T00:00:00.000Z', end: '2020-01-01T01:00:00.000Z' };
    const elsewhere = { ...future, token: 'otra', slug: 'otro-lugar' };
    const { el, text } = await setup({ name: '', phone: '', bookings: [future, past, elsewhere] });

    expect(text()).toContain('Tus reservas aquí');
    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('a[href^="/r/"]')).map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/r/futura']);
  });

  describe('información del lugar', () => {
    const place: Partial<PublicEstablishment> = {
      address: 'Calle 30 # 20-15',
      mapsUrl: null,
      description: 'Tres canchas con techo.',
      amenities: ['PARKING', 'SHOWERS'],
      cancellationPolicy: 'Cancela gratis hasta 6 horas antes.',
      hours: [
        { weekday: 1, opens: '06:00', closes: '22:00' },
        { weekday: 6, opens: '08:00', closes: '20:00' },
      ],
    };
    const link = (el: HTMLElement, text: string) =>
      Array.from(el.querySelectorAll<HTMLAnchorElement>('a')).find((a) => a.textContent?.includes(text));

    it('muestra dirección, descripción, servicios, horario y regla de cancelación', async () => {
      const { el, text } = await setup(undefined, place);
      expect(text()).toContain('Calle 30 # 20-15');
      expect(text()).toContain('Sobre el lugar');
      expect(text()).toContain('Tres canchas con techo.');
      expect(text()).toContain('Parqueadero');
      expect(text()).toContain('Duchas');
      expect(text()).toMatch(/Lunes\s*6:00 am a 10:00 pm/);
      expect(text()).toMatch(/Sábado\s*8:00 am a 8:00 pm/);
      expect(text()).toMatch(/Domingo\s*Cerrado/);
      expect(text()).toContain('Cancela gratis hasta 6 horas antes.');
      expect(el.querySelector('#sobre-el-lugar')).toBeTruthy();
    });

    it('«Cómo llegar» busca la dirección en Google Maps, o usa el enlace del dueño si lo hay', async () => {
      const first = await setup(undefined, place);
      expect(link(first.el, 'Cómo llegar')!.href).toBe(
        'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('Calle 30 # 20-15, Yopal'),
      );
      TestBed.resetTestingModule();

      const second = await setup(undefined, { ...place, mapsUrl: 'https://maps.app.goo.gl/AbC123' });
      expect(link(second.el, 'Cómo llegar')!.href).toBe('https://maps.app.goo.gl/AbC123');
    });

    it('el botón de WhatsApp abre un chat con el establecimiento', async () => {
      const { el } = await setup(undefined, place);
      expect(link(el, 'WhatsApp')!.href).toMatch(/^https:\/\/wa\.me\/573101234567\?text=/);
    });

    it('la regla de cancelación también se ve al pedir la reserva', async () => {
      const { el, press } = await setup(undefined, place);
      await press('7:00 pm');
      expect(el.querySelector('form')!.textContent).toContain('Si necesitas cancelar');
    });

    it('sin información, no muestra la sección ni el botón para llegar', async () => {
      const { el, text } = await setup(undefined, { phone: null });
      expect(text()).not.toContain('Sobre el lugar');
      expect(link(el, 'Cómo llegar')).toBeUndefined();
      expect(link(el, 'WhatsApp')).toBeUndefined();
    });
  });

  describe('fotos de la cancha', () => {
    const photos = [
      { url: 'https://res.cloudinary.com/demo/image/upload/grande1.jpg', thumbUrl: 'https://res.cloudinary.com/demo/image/upload/mini1.jpg' },
      { url: 'https://res.cloudinary.com/demo/image/upload/grande2.jpg', thumbUrl: 'https://res.cloudinary.com/demo/image/upload/mini2.jpg' },
    ];
    const withPhotos = () => {
      page.courts[0].photos = photos;
      return setup();
    };
    afterEach(() => (page.courts[0].photos = []));

    it('muestra la primera foto en grande, y las miniaturas cambian la que se ve', async () => {
      const { el } = await withPhotos();
      const main = () => el.querySelector<HTMLImageElement>('figure > img')!;
      expect(main().src).toBe(photos[0].url);
      expect(main().alt).toBe('Foto de Cancha 1');

      el.querySelector<HTMLButtonElement>('button[aria-label="Ver foto 2 de 2"]')!.click();
      await current.whenStable();
      expect(main().src).toBe(photos[1].url);
    });

    it('la vista previa de WhatsApp usa la primera foto del lugar', async () => {
      await withPhotos();
      expect(document.querySelector('meta[property="og:image"]')!.getAttribute('content')).toBe(photos[0].url);
    });

    it('sin fotos, no muestra la imagen y la vista previa usa la de CanchaYa', async () => {
      const { el } = await setup();
      expect(el.querySelector('figure')).toBeNull();
      expect(document.querySelector('meta[property="og:image"]')!.getAttribute('content')).toContain('og-default.png');
    });
  });
});
