import type { Mail } from "../../config/mail";
import { PASSWORD_RESET } from "../../config/passwordReset";

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** El correo con el código para poner una contraseña nueva. */
export function resetEmail(to: string, name: string, code: string): Mail {
  const minutes = PASSWORD_RESET.codeMinutes;
  const text = [
    `Hola, ${name}:`,
    "",
    `Tu código para poner una contraseña nueva en CanchaYa es: ${code}`,
    "",
    `Vence en ${minutes} minutos.`,
    "Si no lo pediste, ignora este correo: tu contraseña sigue igual.",
  ].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;font-size:16px;color:#12241c;max-width:480px">
  <p>Hola, ${escape(name)}:</p>
  <p>Tu código para poner una contraseña nueva en CanchaYa es:</p>
  <p style="font-size:32px;font-weight:bold;letter-spacing:6px;background:#f2f5ef;padding:16px;text-align:center;border-radius:12px">${code}</p>
  <p>Vence en ${minutes} minutos.</p>
  <p style="color:#5b6b62">Si no lo pediste, ignora este correo: tu contraseña sigue igual.</p>
</div>`;
  return { to, subject: `${code} es tu código de CanchaYa`, text, html };
}
