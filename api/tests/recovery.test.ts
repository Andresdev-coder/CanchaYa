import bcrypt from "bcrypt";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../src/app";
import { normalizeRecoveryCode } from "../src/utils/recovery";
import { PASSWORD, addStaff, http, ok, prisma } from "./helpers";

const CODE_FORMAT = /^[A-HJ-KMNP-Z2-9]{4}-[A-HJ-KMNP-Z2-9]{4}-[A-HJ-KMNP-Z2-9]{4}$/;

async function owner() {
  const email = `owner-${crypto.randomUUID()}@test.com`;
  const body = ok(
    await request(app).post("/auth/register").send({ establishmentName: "Complejo Recuperar", name: "Dueña", email, password: PASSWORD }),
  );
  return { email, token: body.token as string, code: body.recoveryCode as string, userId: body.user.id as string, establishmentId: body.establishment.id as string };
}

const recover = (body: object) => request(app).post("/auth/recover").send(body);
const login = (email: string, password: string) => request(app).post("/auth/login").send({ email, password });

describe("código de recuperación", () => {
  it("al registrarse, el dueño recibe su código una sola vez, y en la base solo queda cifrado", async () => {
    const o = await owner();
    expect(o.code).toMatch(CODE_FORMAT);

    const me = ok(await http.get(o.token, "/auth/me"), 200);
    expect(me.user.hasRecoveryCode).toBe(true);
    expect(JSON.stringify(me)).not.toContain(o.code);

    const user = await prisma.user.findUniqueOrThrow({ where: { id: o.userId } });
    expect(user.recoveryCodeHash).not.toContain(normalizeRecoveryCode(o.code));
    expect(await bcrypt.compare(normalizeRecoveryCode(o.code), user.recoveryCodeHash!)).toBe(true);
  });

  it("con correo y código pone la contraseña nueva, cierra las sesiones abiertas y entrega una sesión y un código nuevos", async () => {
    const o = await owner();
    const res = ok(await recover({ email: o.email.toUpperCase(), code: o.code, newPassword: "clave-nueva-123" }), 200);

    expect(res.token).toEqual(expect.any(String));
    expect(res.user).toMatchObject({ id: o.userId, role: "OWNER", hasRecoveryCode: true });
    expect(res.recoveryCode).toMatch(CODE_FORMAT);
    expect(res.recoveryCode).not.toBe(o.code);

    expect((await login(o.email, "clave-nueva-123")).status).toBe(200);
    expect((await login(o.email, PASSWORD)).status).toBe(401);
    expect((await http.get(res.token, "/auth/me")).status).toBe(200);
    // La sesión de antes ya no sirve (el token lleva la hora en segundos: se espera a que cambie).
    await new Promise((r) => setTimeout(r, 1100));
    ok(await recover({ email: o.email, code: res.recoveryCode, newPassword: "otra-clave-456" }), 200);
    expect((await http.get(o.token, "/auth/me")).status).toBe(401);
  });

  it("el código se acepta con minúsculas, espacios y sin guiones", async () => {
    const o = await owner();
    const messy = ` ${o.code.toLowerCase().replace(/-/g, " ")} `;
    expect((await recover({ email: o.email, code: messy, newPassword: "clave-nueva-123" })).status).toBe(200);
  });

  it("cada código sirve una sola vez", async () => {
    const o = await owner();
    ok(await recover({ email: o.email, code: o.code, newPassword: "clave-nueva-123" }), 200);
    expect((await recover({ email: o.email, code: o.code, newPassword: "otra-clave-456" })).status).toBe(400);
  });

  it("código equivocado, correo inexistente, empleado o dueño desactivado: el mismo 400, sin cambiar nada", async () => {
    const o = await owner();
    const staffToken = await addStaff(o.establishmentId);
    const staff = ok(await http.get(staffToken, "/auth/me"), 200).user;
    const inactive = await owner();
    await prisma.user.update({ where: { id: inactive.userId }, data: { active: false } });

    const attempts = [
      { email: o.email, code: "AAAA-BBBB-CCCC" },
      { email: "nadie@test.com", code: o.code },
      { email: staff.email, code: o.code },
      { email: inactive.email, code: inactive.code },
    ];
    for (const a of attempts) {
      const res = await recover({ ...a, newPassword: "clave-nueva-123" });
      expect(res.status, a.email).toBe(400);
      expect(res.body.message).toBe("El correo o el código de recuperación no son correctos");
    }
    expect((await login(o.email, PASSWORD)).status).toBe(200);
  });

  it("rechaza una contraseña nueva corta (400)", async () => {
    const o = await owner();
    expect((await recover({ email: o.email, code: o.code, newPassword: "corta" })).status).toBe(400);
    expect((await login(o.email, PASSWORD)).status).toBe(200);
  });

  it("el dueño crea un código nuevo confirmando su contraseña, y el anterior deja de servir", async () => {
    const o = await owner();
    expect((await http.post(o.token, "/auth/recovery-code", { password: "equivocada" })).status).toBe(400);

    const { recoveryCode } = ok(await http.post(o.token, "/auth/recovery-code", { password: PASSWORD }), 200);
    expect(recoveryCode).toMatch(CODE_FORMAT);
    expect((await recover({ email: o.email, code: o.code, newPassword: "clave-nueva-123" })).status).toBe(400);
    expect((await recover({ email: o.email, code: recoveryCode, newPassword: "clave-nueva-123" })).status).toBe(200);
  });

  it("un dueño sin código (cuentas anteriores) lo ve en su sesión y puede crearlo", async () => {
    const o = await owner();
    await prisma.user.update({ where: { id: o.userId }, data: { recoveryCodeHash: null } });
    expect(ok(await http.get(o.token, "/auth/me"), 200).user.hasRecoveryCode).toBe(false);

    ok(await http.post(o.token, "/auth/recovery-code", { password: PASSWORD }), 200);
    expect(ok(await http.get(o.token, "/auth/me"), 200).user.hasRecoveryCode).toBe(true);
  });

  it("el empleado no tiene código: no puede crearlo (403)", async () => {
    const o = await owner();
    const staffToken = await addStaff(o.establishmentId);
    expect((await http.post(staffToken, "/auth/recovery-code", { password: PASSWORD })).status).toBe(403);
  });
});
