import { Routes } from '@angular/router';
import { authGuard, guestGuard, ownerGuard, platformAdminGuard } from './core/guards';
import { Home } from './home/home';
import { NotFound } from './home/not-found';
import { BookingLink } from './public/booking-link';
import { BookingPage } from './public/booking-page';
import { pageResolver } from './public/page.resolver';

export const routes: Routes = [
  { path: '', component: Home, title: 'CanchaYa · reserva tu cancha' },

  // La zona privada se carga solo cuando se entra a ella: un jugador que reserva no descarga la agenda.
  {
    path: 'ingresar',
    canActivate: [guestGuard],
    loadComponent: () => import('./auth/login').then((m) => m.Login),
    title: 'Ingresar · CanchaYa',
  },
  {
    path: 'registro',
    canActivate: [guestGuard],
    loadComponent: () => import('./auth/register').then((m) => m.Register),
    title: 'Crea tu establecimiento · CanchaYa',
  },
  {
    path: 'recuperar',
    canActivate: [guestGuard],
    loadComponent: () => import('./auth/recover').then((m) => m.Recover),
    title: 'Recuperar tu cuenta · CanchaYa',
  },
  {
    path: 'app',
    canActivate: [authGuard],
    loadComponent: () => import('./owner/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'agenda' },
      {
        path: 'agenda',
        loadComponent: () => import('./owner/agenda').then((m) => m.Agenda),
        title: 'Agenda · CanchaYa',
      },
      // La configuración es solo del dueño.
      {
        path: 'canchas',
        canActivate: [ownerGuard],
        loadComponent: () => import('./owner/courts').then((m) => m.Courts),
        title: 'Canchas y precios · CanchaYa',
      },
      {
        path: 'equipo',
        canActivate: [ownerGuard],
        loadComponent: () => import('./owner/team').then((m) => m.Team),
        title: 'Equipo · CanchaYa',
      },
      {
        path: 'establecimiento',
        canActivate: [ownerGuard],
        loadComponent: () => import('./owner/settings').then((m) => m.Settings),
        title: 'Mi establecimiento · CanchaYa',
      },
      {
        path: 'plan',
        canActivate: [ownerGuard],
        loadComponent: () => import('./owner/plan').then((m) => m.PlanPage),
        title: 'Tu plan · CanchaYa',
      },
      {
        path: 'admin',
        canActivate: [platformAdminGuard],
        loadComponent: () => import('./owner/admin').then((m) => m.AdminPage),
        title: 'Administrar CanchaYa · CanchaYa',
      },
      // Cada persona cambia su propia contraseña.
      {
        path: 'cuenta',
        loadComponent: () => import('./owner/account').then((m) => m.Account),
        title: 'Mi cuenta · CanchaYa',
      },
    ],
  },

  // El enlace privado de una reserva. Va antes que ':slug' para que 'r' no se tome por un establecimiento.
  { path: 'r/:token', component: BookingLink, title: 'Tu reserva · CanchaYa' },
  { path: ':slug', component: BookingPage, resolve: { page: pageResolver } },
  { path: '**', component: NotFound },
];
