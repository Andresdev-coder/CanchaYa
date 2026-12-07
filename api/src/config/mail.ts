import nodemailer, { type Transporter } from "nodemailer";
import { env } from "./env";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

let transporter: Transporter | null = null;

/** El envío de correos. Es un objeto para que las pruebas reemplacen `send` y no manden correos de verdad. */
export const mailer = {
  configured() {
    return Boolean(env.SMTP_USER && env.SMTP_PASS);
  },

  async send(mail: Mail) {
    if (!env.SMTP_USER || !env.SMTP_PASS) throw new Error("El correo de salida no está configurado");
    transporter ??= nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      // Google muestra la contraseña de aplicación en grupos de 4 con espacios: se aceptan con o sin ellos.
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS.replace(/\s+/g, "") },
    });
    await transporter.sendMail({ from: { name: "CanchaYa", address: env.SMTP_USER }, ...mail });
  },
};
