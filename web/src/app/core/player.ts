const KEY = 'canchaya_jugador';
/** Las reservas que se guardan en el teléfono. Las más viejas se descartan. */
const MAX_BOOKINGS = 20;

/** Una reserva hecha desde este teléfono, con lo necesario para listarla sin pedírsela a la API. */
export interface SavedBooking {
  token: string;
  slug: string;
  court: string;
  start: string;
  end: string;
}

/** Lo que el jugador deja guardado en su teléfono. No tiene cuenta: esto es lo único que lo recuerda. */
export interface PlayerData {
  name: string;
  phone: string;
  bookings: SavedBooking[];
}

const empty = (): PlayerData => ({ name: '', phone: '', bookings: [] });

function read(): PlayerData {
  try {
    if (typeof localStorage === 'undefined') return empty();
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty();
    const data = JSON.parse(raw) as Partial<PlayerData>;
    return {
      name: typeof data.name === 'string' ? data.name : '',
      phone: typeof data.phone === 'string' ? data.phone : '',
      bookings: Array.isArray(data.bookings) ? data.bookings.filter(isSavedBooking) : [],
    };
  } catch {
    return empty();
  }
}

function isSavedBooking(b: unknown): b is SavedBooking {
  const o = b as Record<string, unknown> | null;
  return !!o && ['token', 'slug', 'court', 'start', 'end'].every((k) => typeof o[k] === 'string');
}

function write(data: PlayerData) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* sin almacenamiento disponible: el jugador escribe sus datos cada vez */
  }
}

/** Nombre, celular y reservas del jugador en este teléfono. Solo existe en el navegador. */
export const player = {
  get: read,

  /** Guarda quién reservó y la reserva, para la próxima vez. */
  remember(name: string, phone: string, booking: SavedBooking) {
    const current = read();
    const bookings = [booking, ...current.bookings.filter((b) => b.token !== booking.token)].slice(0, MAX_BOOKINGS);
    write({ name, phone, bookings });
  },

  /** "No soy yo": borra el nombre y el celular, pero deja las reservas para poder verlas. */
  forgetIdentity() {
    const current = read();
    write({ ...current, name: '', phone: '' });
  },

  /** Las reservas de un establecimiento que todavía no terminan, de la más cercana a la más lejana. */
  upcoming(slug: string, now = new Date()) {
    return read()
      .bookings.filter((b) => b.slug === slug && new Date(b.end) > now)
      .sort((a, b) => a.start.localeCompare(b.start));
  },
};
