import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { environment } from '../../environments/environment';
import { Register } from './register';

const api = environment.apiUrl;

describe('Register', () => {
  it('al crear la cuenta entra directo a la agenda', async () => {
    await TestBed.configureTestingModule({
      imports: [Register],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(Register);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const type = async (id: string, value: string) => {
      const input = el.querySelector<HTMLInputElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    };
    await type('establishmentName', 'Los Llanos');
    await type('name', 'Dueña');
    await type('email', 'duena@test.com');
    await type('password', 'clave-123');
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await fixture.whenStable();

    TestBed.inject(HttpTestingController)
      .expectOne(`${api}/auth/register`)
      .flush({
        token: 't',
        user: { id: 'u1', name: 'Dueña', email: 'duena@test.com', role: 'OWNER', establishmentId: 'e1' },
        establishment: { id: 'e1', slug: 'los-llanos', name: 'Los Llanos', city: 'Yopal', phone: null, timezone: 'America/Bogota', paymentInstructions: null, address: null, mapsUrl: null, description: null, amenities: [], cancellationPolicy: null },
      });
    await fixture.whenStable();
    expect(navigate).toHaveBeenCalledWith(['/app']);
  });
});
