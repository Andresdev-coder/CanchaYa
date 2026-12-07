import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../environments/environment';
import type {
  AdminEstablishment,
  CourtBody,
  Establishment,
  EstablishmentPatch,
  ManualBookingBody,
  MemberPatch,
  NewMemberBody,
  OpeningHour,
  OwnerBooking,
  OwnerCourt,
  OwnerPhoto,
  PaymentBody,
  Plan,
  PriceRule,
  TeamMember,
  UploadSignature,
} from './models';

/** Peticiones de la zona privada. El token lo agrega el interceptor. */
@Injectable({ providedIn: 'root' })
export class OwnerApi {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl;

  bookings(date: string) {
    return this.http.get<OwnerBooking[]>(`${this.base}/bookings`, { params: new HttpParams().set('date', date) });
  }

  createManual(body: ManualBookingBody) {
    return this.http.post<OwnerBooking>(`${this.base}/bookings`, body);
  }

  confirm(id: string) {
    return this.http.post<OwnerBooking>(`${this.base}/bookings/${id}/confirm`, {});
  }

  cancel(id: string, reason?: string) {
    return this.http.post<OwnerBooking>(`${this.base}/bookings/${id}/cancel`, reason ? { reason } : {});
  }

  complete(id: string) {
    return this.http.post<OwnerBooking>(`${this.base}/bookings/${id}/complete`, {});
  }

  noShow(id: string) {
    return this.http.post<OwnerBooking>(`${this.base}/bookings/${id}/no-show`, {});
  }

  pay(id: string, body: PaymentBody) {
    return this.http.post<OwnerBooking>(`${this.base}/bookings/${id}/payments`, body);
  }

  voidPayment(id: string, paymentId: string, reason: string) {
    return this.http.post<OwnerBooking>(`${this.base}/bookings/${id}/payments/${paymentId}/void`, { reason });
  }

  courts() {
    return this.http.get<OwnerCourt[]>(`${this.base}/courts`, {
      params: new HttpParams().set('includeInactive', 'true'),
    });
  }

  hours() {
    return this.http.get<OpeningHour[]>(`${this.base}/establishment/hours`);
  }

  createCourt(body: CourtBody) {
    return this.http.post<OwnerCourt>(`${this.base}/courts`, body);
  }

  updateCourt(id: string, body: Partial<CourtBody>) {
    return this.http.patch<OwnerCourt>(`${this.base}/courts/${id}`, body);
  }

  photos(courtId: string) {
    return this.http.get<OwnerPhoto[]>(`${this.base}/courts/${courtId}/photos`);
  }

  photoSignature(courtId: string) {
    return this.http.post<UploadSignature>(`${this.base}/courts/${courtId}/photos/signature`, {});
  }

  /**
   * Sube la foto directo a Cloudinary con el permiso firmado. No pasa por la API de CanchaYa, y no lleva la sesión:
   * el interceptor solo pone el token en las peticiones a la API.
   */
  uploadToCloudinary(sig: UploadSignature, file: File) {
    const form = new FormData();
    form.append('file', file);
    form.append('api_key', sig.apiKey);
    form.append('timestamp', String(sig.timestamp));
    form.append('folder', sig.folder);
    form.append('allowed_formats', sig.allowedFormats);
    form.append('signature', sig.signature);
    return this.http.post<{ public_id: string }>(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(sig.cloudName)}/image/upload`,
      form,
    );
  }

  addPhoto(courtId: string, publicId: string) {
    return this.http.post<OwnerPhoto[]>(`${this.base}/courts/${courtId}/photos`, { publicId });
  }

  deletePhoto(courtId: string, photoId: string) {
    return this.http.delete<OwnerPhoto[]>(`${this.base}/courts/${courtId}/photos/${photoId}`);
  }

  reorderPhotos(courtId: string, ids: string[]) {
    return this.http.put<OwnerPhoto[]>(`${this.base}/courts/${courtId}/photos/order`, { ids });
  }

  prices(courtId: string) {
    return this.http.get<PriceRule[]>(`${this.base}/courts/${courtId}/prices`);
  }

  /** Reemplaza todas las franjas de precio de la cancha. */
  setPrices(courtId: string, rules: Omit<PriceRule, 'id'>[]) {
    return this.http.put<PriceRule[]>(`${this.base}/courts/${courtId}/prices`, { rules });
  }

  updateEstablishment(patch: EstablishmentPatch) {
    return this.http.patch<Establishment>(`${this.base}/establishment`, patch);
  }

  /** Reemplaza todo el horario: un día que no se envía queda cerrado. */
  setHours(days: OpeningHour[]) {
    return this.http.put<OpeningHour[]>(`${this.base}/establishment/hours`, { days });
  }

  team() {
    return this.http.get<TeamMember[]>(`${this.base}/users`);
  }

  createMember(body: NewMemberBody) {
    return this.http.post<TeamMember>(`${this.base}/users`, body);
  }

  updateMember(id: string, patch: MemberPatch) {
    return this.http.patch<TeamMember>(`${this.base}/users/${id}`, patch);
  }

  /** Cambia la contraseña de quien tiene la sesión abierta. Devuelve una sesión nueva: las anteriores dejan de servir. */
  changePassword(currentPassword: string, newPassword: string) {
    return this.http.post<{ token: string }>(`${this.base}/auth/change-password`, { currentPassword, newPassword });
  }

  /** El plan de CanchaYa. Con `sync`, pide antes a Mercado Pago el estado real (al volver de pagar). */
  plan(sync = false) {
    const params = sync ? new HttpParams().set('sync', '1') : undefined;
    return this.http.get<Plan>(`${this.base}/billing`, { params });
  }

  /** Crea la suscripción y responde la página de Mercado Pago donde el dueño la completa. */
  subscribe(payerEmail: string) {
    return this.http.post<{ initPoint: string }>(`${this.base}/billing/subscribe`, { payerEmail });
  }

  cancelSubscription() {
    return this.http.post<Plan>(`${this.base}/billing/cancel`, {});
  }

  /** Solo para quien administra CanchaYa. */
  adminEstablishments() {
    return this.http.get<AdminEstablishment[]>(`${this.base}/admin/establishments`);
  }

  recordManualPayment(establishmentId: string, body: { months: number; amount: number; note?: string }) {
    return this.http.post<Plan>(`${this.base}/admin/establishments/${establishmentId}/payments`, body);
  }
}
