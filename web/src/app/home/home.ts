import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-home',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-5 text-center">
      <div class="flex flex-1 flex-col justify-center py-12">
        <p class="text-2xl font-extrabold">Cancha<span class="rounded-md bg-lime px-1.5">Ya</span></p>
        <h1 class="mt-6 text-4xl leading-tight font-extrabold">Reserva tu cancha sin escribirle a nadie.</h1>
        <p class="mt-4 text-muted">
          Entra al enlace de tu establecimiento para elegir deporte, fecha y hora.
        </p>
      </div>

      <!-- Para los dueños: sin esto, quien llega a la portada no encuentra cómo entrar. -->
      <section class="mb-8 rounded-2xl border border-line bg-white p-5" aria-labelledby="duenos">
        <h2 id="duenos" class="text-lg font-extrabold">¿Tienes canchas para alquilar?</h2>
        <p class="mt-1 text-sm text-muted">Recibe reservas por internet y lleva tu agenda y tus cobros desde el celular.</p>
        <a routerLink="/registro" class="btn-primary mt-4 grid place-items-center">Crear mi establecimiento</a>
        <a routerLink="/ingresar" class="btn-outline mt-2 grid place-items-center">Ya tengo cuenta: ingresar</a>
      </section>
    </main>
  `,
})
export class Home {}
