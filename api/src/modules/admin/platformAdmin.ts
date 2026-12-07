import { env } from "../../config/env";

/** Si ese correo administra CanchaYa (PLATFORM_ADMIN_EMAILS). */
export const isPlatformAdmin = (email: string) => env.PLATFORM_ADMIN_EMAILS.includes(email.toLowerCase());
