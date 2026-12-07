export type Sport = 'FOOTBALL' | 'VOLLEYBALL' | 'TENNIS' | 'OTHER';
export type PaymentChoice = 'AT_COURT' | 'DEPOSIT' | 'FULL';
export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'NO_SHOW' | 'COMPLETED';
export type PaymentStatus = 'UNPAID' | 'PARTIAL' | 'PAID';
export type Amenity = 'PARKING' | 'LIGHTING' | 'SHOWERS' | 'LOCKERS' | 'CAFETERIA' | 'WIFI' | 'STANDS';

/** Lo que el jugador ve del lugar: dónde queda, cómo es y qué pasa si cancela. */
export interface PlaceInfo {
  address: string | null;
  mapsUrl: string | null;
  description: string | null;
  amenities: Amenity[];
  cancellationPolicy: string | null;
}

/** Una foto de una cancha en la página pública: grande y en miniatura. */
export interface CourtPhoto {
  url: string;
  thumbUrl: string;
}

export interface Court {
  id: string;
  name: string;
  sport: Sport;
  surface: string | null;
  slotMinutes: number;
  allowDeposit: boolean;
  depositAmount: number | null;
  allowFullPayment: boolean;
  photos: CourtPhoto[];
}

export interface EstablishmentInfo {
  slug: string;
  name: string;
  city: string;
  phone: string | null;
}

export interface PublicEstablishment extends EstablishmentInfo, PlaceInfo {
  hours: OpeningHour[];
  /** False si el plan del establecimiento está pausado por falta de pago: no recibe reservas en línea. */
  acceptingBookings: boolean;
}

export interface PublicPage {
  establishment: PublicEstablishment;
  courts: Court[];
}

export interface Slot {
  start: string;
  end: string;
  startTime: string;
  endTime: string;
  price: number;
  available: boolean;
}

export interface Availability {
  date: string;
  court: { id: string; name: string; sport: Sport; slotMinutes: number };
  slots: Slot[];
}

export interface CreateBooking {
  courtId: string;
  start: string;
  name: string;
  phone: string;
  paymentChoice: PaymentChoice;
  note?: string;
}

export interface CreatedBooking {
  id: string;
  publicToken: string;
  status: BookingStatus;
  paymentChoice: PaymentChoice;
  price: number;
  amountDue: number;
  start: string;
  end: string;
}

export interface PlayerBooking {
  status: BookingStatus;
  paymentChoice: PaymentChoice;
  price: number;
  paid: number;
  balance: number;
  paymentStatus: PaymentStatus;
  amountDue: number;
  start: string;
  end: string;
  expiresAt: string | null;
  cancelReason: string | null;
  court: { name: string; sport: Sport };
  establishment: EstablishmentInfo;
  paymentInstructions: string | null;
  canCancel: boolean;
}

export interface ApiErrorBody {
  message: string;
  errors?: { field: string; message: string }[];
}

/** Resultado de cargar la página de un establecimiento: los datos, o la razón por la que no se pudo. */
export type PageResult = { page: PublicPage } | { error: 'not-found' | 'unavailable' };

// ---- Zona privada: dueño y empleados ----

export type Role = 'OWNER' | 'STAFF';
export type PaymentMethod = 'CASH' | 'TRANSFER';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  establishmentId: string;
  /** Si administra CanchaYa (ve todos los establecimientos). Solo viene en /auth/me. */
  isPlatformAdmin?: boolean;
}

export interface Establishment extends PlaceInfo {
  id: string;
  slug: string;
  name: string;
  city: string;
  phone: string | null;
  timezone: string;
  paymentInstructions: string | null;
}

export interface Me {
  user: SessionUser;
  establishment: Establishment;
}

export interface LoginResponse {
  token: string;
  user: SessionUser;
}

export interface RegisterBody {
  establishmentName: string;
  name: string;
  email: string;
  password: string;
  phone?: string;
}

export interface RegisterResponse {
  token: string;
  user: SessionUser;
  establishment: Establishment;
}

export interface BookingPayment {
  id: string;
  amount: number;
  method: PaymentMethod;
  note: string | null;
  createdAt: string;
  voided: boolean;
  voidReason: string | null;
}

export interface OwnerBooking {
  id: string;
  status: BookingStatus;
  source: 'ONLINE' | 'MANUAL';
  paymentChoice: PaymentChoice;
  price: number;
  paid: number;
  balance: number;
  paymentStatus: PaymentStatus;
  payments: BookingPayment[];
  start: string;
  end: string;
  note: string | null;
  expiresAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  court: { id: string; name: string; sport: Sport };
  customer: { id: string; name: string; phone: string };
}

// Las fotos se piden aparte, al editar la cancha.
export interface OwnerCourt extends Omit<Court, 'photos'> {
  active: boolean;
  sortOrder: number;
}

export interface OpeningHour {
  weekday: number;
  opens: string;
  closes: string;
}

export interface ManualBookingBody {
  courtId: string;
  start: string;
  name: string;
  phone: string;
  note?: string;
}

export interface PaymentBody {
  amount: number;
  method: PaymentMethod;
  note?: string;
}

// ---- Configuración del establecimiento ----

export interface PriceRule {
  id?: string;
  weekdays: number[];
  start: string;
  end: string;
  pricePerHour: number;
}

export interface CourtBody {
  name: string;
  sport: Sport;
  surface: string | null;
  slotMinutes: number;
  allowDeposit: boolean;
  depositAmount: number | null;
  allowFullPayment: boolean;
  active?: boolean;
}

export interface EstablishmentPatch extends Partial<PlaceInfo> {
  name?: string;
  phone?: string | null;
  paymentInstructions?: string | null;
}

// ---- Equipo ----

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  createdAt: string;
}

export interface NewMemberBody {
  name: string;
  email: string;
  password: string;
}

export interface MemberPatch {
  name?: string;
  active?: boolean;
  password?: string;
}

// ---- Fotos de las canchas ----

/** Una foto en la zona del dueño. */
export interface OwnerPhoto {
  id: string;
  url: string;
}

/** El permiso firmado por la API para subir una foto directo a Cloudinary. */
export interface UploadSignature {
  cloudName: string;
  apiKey: string;
  folder: string;
  allowedFormats: string;
  timestamp: number;
  signature: string;
}

/** TRIAL: prueba gratis. ACTIVE: pagado. GRACE: vencido hace poco, todo sigue funcionando. PAUSED: sin reservas en línea. */
export type AccessState = 'TRIAL' | 'ACTIVE' | 'GRACE' | 'PAUSED';
export type SubscriptionStatus = 'PENDING' | 'AUTHORIZED' | 'PAUSED' | 'CANCELLED';

export interface PlanPayment {
  id: string;
  method: 'MERCADOPAGO' | 'MANUAL';
  amount: number;
  months: number;
  paidAt: string;
  coversUntil: string;
}

/** El plan de CanchaYa del establecimiento. `subscription`, `payments` y `paymentsEnabled` solo los recibe el dueño. */
export interface Plan {
  state: AccessState;
  activeUntil: string;
  graceEndsAt: string;
  daysLeft: number;
  trialEndsAt: string;
  paidUntil: string | null;
  monthlyPrice: number;
  warnDaysBefore: number;
  paymentsEnabled?: boolean;
  subscription?: { status: SubscriptionStatus; payerEmail: string; amount: number; nextPaymentDate: string | null } | null;
  payments?: PlanPayment[];
}

export interface AdminEstablishment {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  owner: { name: string; email: string } | null;
  trialEndsAt: string;
  paidUntil: string | null;
  state: AccessState;
  activeUntil: string;
  subscriptionStatus: SubscriptionStatus | null;
  lastPayment: { paidAt: string; amount: number; method: 'MERCADOPAGO' | 'MANUAL' } | null;
}
