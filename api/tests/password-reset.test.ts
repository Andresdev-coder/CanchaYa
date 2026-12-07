import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app";
import { mailer, type Mail } from "../src/config/mail";
import { PASSWORD_RESET } from "../src/config/passwordReset";
import { PASSWORD, addStaff, http, ok, prisma, registerTenant } from "./helpers";

// Los correos no salen: se guardan aquí para leer el código.
let sent: Mail[];
beforeEach(() => {
  sent = [];
  vi.spyOn(mailer, "configured").mockReturnValue(true);
  vi.spyOn(mailer, "send").mockImplementation(async (mail) => void sent.push(mail));
});
afterEach(() => vi.restoreAllMocks());

const forgot = (email: string) => request(app).post("/auth/forgot").send({ email });
const reset = (email: string, code: string, newPassword = "clave-nueva-123") =>
  request(app).post("/auth/reset").send({ email, code, newPassword });
const login = (email: string, password: string) => request(app).post("/auth/login").send({ email, password });

/** El código que llegó en el último correo a esa dirección. */
function codeSentTo(email: string) {
  const mail = sent.filter((m) => m.to === email).at(-1);
  if (!mail) throw new Error(`No llegó ningún correo a ${email}`);
  return mail.text.match(/\b(\d{6})\b/)![1];
}

describe("contraseña olvidada: código por correo", () => {
  it("manda un código de 6 dígitos al correo, y en la base solo queda cifrado", async () => {
    const owner = await registerTenant();
    const res = ok(await forgot(` ${owner.email.toUpperCase()} `), 200);
    expect(res.message).toBe("Si ese correo tiene una cuenta, te enviamos un código.");

    const code = codeSentTo(owner.email);
    expect(sent.at(-1)!.subject).toBe(`${code} es tu código de CanchaYa`);
    expect(sent.at(-1)!.text).toContain(`Vence en ${PASSWORD_RESET.codeMinutes} minutos`);

    const user = await prisma.user.findUniqueOrThrow({ where: { id: owner.userId } });
    expect(user.resetCodeHash).not.toContain(code);
    expect(user.resetCodeExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
  });

  it("con un correo que no existe responde igual y no manda nada", async () => {
    const res = ok(await forgot("nadie-aqui@test.com"), 200);
    expect(res.message).toBe("Si ese correo tiene una cuenta, te enviamos un código.");
    expect(sent).toHaveLength(0);
  });

  it("a una persona desactivada no le manda código", async () => {
    const owner = await registerTenant();
    await prisma.user.update({ where: { id: owner.userId }, data: { active: false } });
    ok(await forgot(owner.email), 200);
    expect(sent).toHaveLength(0);
  });

  it("con el código pone la contraseña nueva, abre sesión en una cookie y cierra las sesiones anteriores", async () => {
    const owner = await registerTenant();
    await new Promise((r) => setTimeout(r, 1100)); // el token lleva la hora en segundos
    ok(await forgot(owner.email), 200);

    const res = await reset(owner.email, codeSentTo(owner.email));
    const body = ok(res, 200);
    expect(body.user).toMatchObject({ id: owner.userId, role: "OWNER" });
    expect(String(res.headers["set-cookie"])).toMatch(/__Host-canchaya_sesion=.+HttpOnly/);

    expect((await login(owner.email, "clave-nueva-123")).status).toBe(200);
    expect((await login(owner.email, PASSWORD)).status).toBe(401);
    expect((await http.get(owner.token, "/auth/me")).status).toBe(401);
    expect((await http.get(body.token, "/auth/me")).status).toBe(200);
  });

  it("el código se acepta con espacios o guiones, y sirve una sola vez", async () => {
    const owner = await registerTenant();
    ok(await forgot(owner.email), 200);
    const code = codeSentTo(owner.email);

    ok(await reset(owner.email, ` ${code.slice(0, 3)} ${code.slice(3)} `), 200);
    expect((await reset(owner.email, code, "otra-clave-456")).status).toBe(400);
  });

  it("pedir otro código hace que el anterior deje de servir", async () => {
    const owner = await registerTenant();
    ok(await forgot(owner.email), 200);
    const first = codeSentTo(owner.email);
    ok(await forgot(owner.email), 200);
    const second = codeSentTo(owner.email);
    if (first === second) return; // una vez en un millón

    expect((await reset(owner.email, first)).status).toBe(400);
    expect((await reset(owner.email, second)).status).toBe(200);
  });

  it(`tras ${PASSWORD_RESET.maxAttempts} intentos fallidos el código deja de servir, aunque después llegue el correcto`, async () => {
    const owner = await registerTenant();
    ok(await forgot(owner.email), 200);
    const code = codeSentTo(owner.email);
    const wrong = code === "000000" ? "111111" : "000000";

    for (let i = 0; i < PASSWORD_RESET.maxAttempts; i++) {
      const res = await reset(owner.email, wrong);
      expect(res.status).toBe(400);
      expect(res.body.message).toBe("El código no es correcto o ya venció. Pide uno nuevo.");
    }
    expect((await reset(owner.email, code)).status).toBe(400);
    expect((await login(owner.email, PASSWORD)).status).toBe(200);
  });

  it("un código vencido no sirve", async () => {
    const owner = await registerTenant();
    ok(await forgot(owner.email), 200);
    const code = codeSentTo(owner.email);
    await prisma.user.update({ where: { id: owner.userId }, data: { resetCodeExpiresAt: new Date(Date.now() - 1000) } });
    expect((await reset(owner.email, code)).status).toBe(400);
  });

  it("sin pedir código, o con un correo que no existe, el mismo 400", async () => {
    const owner = await registerTenant();
    expect((await reset(owner.email, "123456")).body.message).toBe("El código no es correcto o ya venció. Pide uno nuevo.");
    expect((await reset("nadie-aqui@test.com", "123456")).status).toBe(400);
  });

  it("rechaza un código que no tiene 6 dígitos o una contraseña corta (400)", async () => {
    const owner = await registerTenant();
    ok(await forgot(owner.email), 200);
    const code = codeSentTo(owner.email);
    expect((await reset(owner.email, "12345")).status).toBe(400);
    expect((await reset(owner.email, code, "corta")).status).toBe(400);
    expect((await login(owner.email, PASSWORD)).status).toBe(200);
  });

  it("un empleado también puede recuperar su contraseña por correo", async () => {
    const owner = await registerTenant();
    const staffToken = await addStaff(owner.establishmentId);
    const staff = ok(await http.get(staffToken, "/auth/me"), 200).user;

    ok(await forgot(staff.email), 200);
    ok(await reset(staff.email, codeSentTo(staff.email)), 200);
    expect((await login(staff.email, "clave-nueva-123")).status).toBe(200);
  });

  it("si el correo no está configurado, lo dice (503) sin tocar la cuenta", async () => {
    vi.spyOn(mailer, "configured").mockReturnValue(false);
    const owner = await registerTenant();
    expect((await forgot(owner.email)).status).toBe(503);
    expect(sent).toHaveLength(0);
  });

  it("si Gmail falla, la respuesta es la misma (el error queda en el registro del servidor)", async () => {
    vi.spyOn(mailer, "send").mockRejectedValue(new Error("Gmail caído"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const owner = await registerTenant();
    expect((await forgot(owner.email)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 10));
    expect(logged).toHaveBeenCalled();
  });

  it("el registro ya no entrega código de recuperación", async () => {
    const res = await request(app)
      .post("/auth/register")
      .send({ establishmentName: "Complejo Sin Código", name: "Dueña", email: `s-${crypto.randomUUID()}@test.com`, password: PASSWORD });
    expect(res.status).toBe(201);
    expect(res.body).not.toHaveProperty("recoveryCode");
    expect(res.body.user).not.toHaveProperty("hasRecoveryCode");
  });
});
