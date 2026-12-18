import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'moniteurs',
  },
  {
    path: 'moniteurs',
    title: "Vue d'ensemble · Plateforme de surveillance",
    loadComponent: () => import('./pages/dashboard/dashboard.page').then((m) => m.DashboardPage),
  },
  {
    path: 'patients/:deviceId',
    title: 'Détail patient · Plateforme de surveillance',
    loadComponent: () => import('./pages/patient-detail/patient-detail.page').then((m) => m.PatientDetailPage),
  },
  {
    path: 'alarmes',
    title: 'Alarmes et seuils · Plateforme de surveillance',
    loadComponent: () => import('./pages/alarms/alarms.page').then((m) => m.AlarmsPage),
  },
  { path: '**', redirectTo: 'moniteurs' },
];
