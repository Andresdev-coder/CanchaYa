import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../src/app";
import { SESSION_COOKIE } from "../src/utils/sessionCookie";
import { PASSWORD, ok, registerTenant } from "./helpers";

/** La cookie de sesión que pone una respuesta, como la mandaría el navegador de vuelta ("nombre=valor"). */
function sessionCookie(res: request.Response) {
  const raw = ([] as string[]).concat(res.headers["set-cookie"] ?? []).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  return { raw: raw ?? "", pair: raw?.split(";")[0] ?? "" };
}

describe("sesión en cookie", () => {
  it("al ingresar pone una cookie que el JavaScript no puede leer, solo por https y de este sitio", async () => {
    const tenant = await registerTenant();
    const res = await request(app).post("/auth/login").send({ email: tenant.email, password: PASSWORD });
    expect(res.status).toBe(200);
    const { raw } = sessionCookie(res);
    expect(raw).toMatch(/HttpOnly/i);
    expect(raw).toMatch(/Secure/i);
    expect(raw).toMatch(/SameSite=Lax/i);
    expect(raw).toMatch(/Path=\//);
    expect(raw).toMatch(/Max-Age=604800/);
    expect(raw).not.toMatch(/Domain=/i);
  });

  it("al registrarse también queda la sesión en la cookie", async () => {
    const res = await request(app)
      .post("/auth/register")
      .send({ establishmentName: "Complejo Cookie", name: "Dueña", email: `c-${crypto.randomUUID()}@test.com`, password: PASSWORD });
    expect(res.status).toBe(201);
    const { pair } = sessionCookie(res);
    expect((await request(app).get("/auth/me").set("Cookie", pair)).status).toBe(200);
  });

  it("con la cookie se consulta y, con la cabecera X-CanchaYa, se cambian datos", async () => {
    const tenant = await registerTenant();
    const { pair } = sessionCookie(await request(app).post("/auth/login").send({ email: tenant.email, password: PASSWORD }));

    const me = ok(await request(app).get("/auth/me").set("Cookie", pair), 200);
    expect(me.user.id).toBe(tenant.userId);

    const patch = await request(app).patch("/establishment").set("Cookie", pair).set("X-CanchaYa", "1").send({ name: "Nuevo nombre" });
    expect(patch.status).toBe(200);
  });

  it("sin la cabecera X-CanchaYa, una petición con cookie que cambia datos se rechaza (403): así no sirve un formulario de otro sitio", async () => {
    const tenant = await registerTenant();
    const { pair } = sessionCookie(await request(app).post("/auth/login").send({ email: tenant.email, password: PASSWORD }));

    const res = await request(app).patch("/establishment").set("Cookie", pair).send({ name: "Hackeado" });
    expect(res.status).toBe(403);
    expect(res.body.message).toBe("Solicitud no permitida");
  });

  it("una cookie inventada no sirve (401)", async () => {
    expect((await request(app).get("/auth/me").set("Cookie", `${SESSION_COOKIE}=no-es-un-token`)).status).toBe(401);
  });

  it("al cambiar la contraseña, la cookie se renueva y la anterior deja de servir", async () => {
    const tenant = await registerTenant();
    const old = sessionCookie(await request(app).post("/auth/login").send({ email: tenant.email, password: PASSWORD }));
    await new Promise((r) => setTimeout(r, 1100)); // el token lleva la hora en segundos

    const changed = await request(app)
      .post("/auth/change-password")
      .set("Cookie", old.pair)
      .set("X-CanchaYa", "1")
      .send({ currentPassword: PASSWORD, newPassword: "otra-clave-123" });
    expect(changed.status).toBe(200);
    const fresh = sessionCookie(changed);

    expect((await request(app).get("/auth/me").set("Cookie", fresh.pair)).status).toBe(200);
    expect((await request(app).get("/auth/me").set("Cookie", old.pair)).status).toBe(401);
  });

  it("cerrar sesión borra la cookie, incluso si ya había vencido", async () => {
    const res = await request(app).post("/auth/logout");
    expect(res.status).toBe(204);
    const { raw } = sessionCookie(res);
    expect(raw).toMatch(new RegExp(`^${SESSION_COOKIE}=;`));
    expect(raw).toMatch(/Expires=Thu, 01 Jan 1970/);
  });
});
