import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { environment } from '../../environments/environment';
import { session } from '../core/session';
import { Register } from './register';

const api = environment.apiUrl;

afterEach(() => session.clear());

describe('Register', () => {
  it('al crear la cuenta muestra el código de recuperación, y solo entra después de confirmar que lo guardó', async () => {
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
        user: { id: 'u1', name: 'Dueña', email: 'duena@test.com', role: 'OWNER', establishmentId: 'e1', hasRecoveryCode: true },
        establishment: { id: 'e1', slug: 'los-llanos', name: 'Los Llanos', city: 'Yopal', phone: null, timezone: 'America/Bogota', paymentInstructions: null, address: null, mapsUrl: null, description: null, amenities: [], cancellationPolicy: null },
        recoveryCode: 'K7QM-3XRA-9PWD',
      });
    await fixture.whenStable();

    expect(el.querySelector('[data-testid="recovery-code"]')?.textContent?.trim()).toBe('K7QM-3XRA-9PWD');
    expect(navigate).not.toHaveBeenCalled();
    const go = Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes('Ir a mi agenda'))!;
    expect(go.disabled).toBe(true);
    el.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    await fixture.whenStable();
    go.click();
    expect(navigate).toHaveBeenCalledWith(['/app']);
  });
});
