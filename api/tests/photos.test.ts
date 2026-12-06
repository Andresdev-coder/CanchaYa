import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app";
import { cloudinary, type CloudinaryConfig } from "../src/config/cloudinary";
import { addStaff, bookableTenant, createCourt, http, ok, registerTenant } from "./helpers";

// Una cuenta de mentira: las pruebas no hablan con Cloudinary.
const CFG: CloudinaryConfig = { cloudName: "demo", apiKey: "123456", apiSecret: "secreto-de-prueba" };
const imageUrl = (publicId: string) => `https://res.cloudinary.com/demo/image/upload/v1700000000/${publicId}.jpg`;

let getImage: ReturnType<typeof vi.spyOn>;
let destroy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.spyOn(cloudinary, "config").mockReturnValue(CFG);
  getImage = vi
    .spyOn(cloudinary, "getImage")
    .mockImplementation(async (_cfg, publicId) => ({ url: imageUrl(publicId), width: 1600, height: 1200 }));
  destroy = vi.spyOn(cloudinary, "destroy").mockResolvedValue();
});
afterEach(() => vi.restoreAllMocks());

async function ownerWithCourt() {
  const owner = await registerTenant();
  const court = await createCourt(owner.token);
  const folder = `canchaya/${owner.establishmentId}/${court.id}`;
  const add = (name: string) => http.post(owner.token, `/courts/${court.id}/photos`, { publicId: `${folder}/${name}` });
  return { owner, court, folder, add };
}

describe("fotos de las canchas", () => {
  it("sin Cloudinary configurado, avisa que las fotos no están disponibles (503)", async () => {
    vi.spyOn(cloudinary, "config").mockReturnValue(null);
    const { owner, court } = await ownerWithCourt();
    const res = await http.post(owner.token, `/courts/${court.id}/photos/signature`);
    expect(res.status).toBe(503);
  });

  it("firma la subida para la carpeta de esa cancha, sin revelar el secreto", async () => {
    const { owner, court, folder } = await ownerWithCourt();
    const body = ok(await http.post(owner.token, `/courts/${court.id}/photos/signature`), 200);

    expect(body).toMatchObject({ cloudName: "demo", apiKey: "123456", folder, allowedFormats: "jpg,jpeg,png,webp,heic" });
    const expected = cloudinary.sign({ folder, allowed_formats: body.allowedFormats, timestamp: body.timestamp }, CFG.apiSecret);
    expect(body.signature).toBe(expected);
    expect(JSON.stringify(body)).not.toContain(CFG.apiSecret);
  });

  it("la firma de Cloudinary se calcula como dice su documentación", () => {
    // Ejemplo de la documentación de Cloudinary.
    const signature = cloudinary.sign({ eager: "w_400,h_300,c_pad|w_260,h_200,c_crop", public_id: "sample_image", timestamp: 1315060510 }, "abcd");
    expect(signature).toBe("bfd09f95f331f558cbd1320e67aa8d488770583e");
  });

  it("agrega fotos consultando sus datos a Cloudinary, y las devuelve en orden y achicadas", async () => {
    const { owner, court, folder, add } = await ownerWithCourt();
    ok(await add("uno"), 201);
    const list = ok(await add("dos"), 201);

    expect(getImage).toHaveBeenCalledWith(CFG, `${folder}/dos`);
    expect(list).toHaveLength(2);
    expect(list[0].url).toBe(imageUrl(`${folder}/uno`).replace("/image/upload/", "/image/upload/c_fill,w_480,h_360,g_auto,f_auto,q_auto/"));
    expect(ok(await http.get(owner.token, `/courts/${court.id}/photos`), 200)).toEqual(list);
  });

  it("no acepta una foto de otra carpeta, ni una que no existe en Cloudinary (400)", async () => {
    const { owner, court, add } = await ownerWithCourt();
    const other = await registerTenant();
    const foreign = `canchaya/${other.establishmentId}/${court.id}/robada`;
    expect((await http.post(owner.token, `/courts/${court.id}/photos`, { publicId: foreign })).status).toBe(400);
    expect((await http.post(owner.token, `/courts/${court.id}/photos`, { publicId: "../../otra" })).status).toBe(400);

    getImage.mockResolvedValueOnce(null);
    expect((await add("fantasma")).status).toBe(400);
  });

  it("la misma foto no se agrega dos veces (409)", async () => {
    const { add } = await ownerWithCourt();
    ok(await add("uno"), 201);
    expect((await add("uno")).status).toBe(409);
  });

  it(`una cancha tiene como máximo 5 fotos: ni se firma ni se agrega la sexta (409)`, async () => {
    const { owner, court, add } = await ownerWithCourt();
    for (const n of ["1", "2", "3", "4", "5"]) ok(await add(n), 201);
    expect((await http.post(owner.token, `/courts/${court.id}/photos/signature`)).status).toBe(409);
    expect((await add("6")).status).toBe(409);
  });

  it("cambia el orden, y exige la lista completa", async () => {
    const { owner, court, add } = await ownerWithCourt();
    ok(await add("a"), 201);
    const [a, b] = ok(await add("b"), 201);

    const reordered = ok(await http.put(owner.token, `/courts/${court.id}/photos/order`, { ids: [b.id, a.id] }), 200);
    expect(reordered.map((p: { id: string }) => p.id)).toEqual([b.id, a.id]);
    expect((await http.put(owner.token, `/courts/${court.id}/photos/order`, { ids: [a.id] })).status).toBe(400);
    expect((await http.put(owner.token, `/courts/${court.id}/photos/order`, { ids: [a.id, a.id] })).status).toBe(400);
  });

  it("borra la foto de la cancha y de Cloudinary; si Cloudinary falla, igual la quita", async () => {
    const { owner, court, folder, add } = await ownerWithCourt();
    ok(await add("a"), 201);
    const [a, b] = ok(await add("b"), 201);

    expect(ok(await http.delete(owner.token, `/courts/${court.id}/photos/${a.id}`), 200)).toEqual([b]);
    expect(destroy).toHaveBeenCalledWith(CFG, `${folder}/a`);

    destroy.mockRejectedValueOnce(new Error("Cloudinary caído"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(ok(await http.delete(owner.token, `/courts/${court.id}/photos/${b.id}`), 200)).toEqual([]);
  });

  it("el empleado no puede manejar fotos (403)", async () => {
    const { owner, court } = await ownerWithCourt();
    const staff = await addStaff(owner.establishmentId);
    expect((await http.post(staff, `/courts/${court.id}/photos/signature`)).status).toBe(403);
    expect((await http.post(staff, `/courts/${court.id}/photos`, { publicId: "x" })).status).toBe(403);
  });

  it("nadie puede tocar las fotos de otro establecimiento (404)", async () => {
    const { court, add } = await ownerWithCourt();
    const [photo] = ok(await add("a"), 201);
    const intruder = await registerTenant();

    expect((await http.post(intruder.token, `/courts/${court.id}/photos/signature`)).status).toBe(404);
    expect((await http.get(intruder.token, `/courts/${court.id}/photos`)).status).toBe(404);
    expect((await http.delete(intruder.token, `/courts/${court.id}/photos/${photo.id}`)).status).toBe(404);
    const own = await createCourt(intruder.token);
    expect((await http.delete(intruder.token, `/courts/${own.id}/photos/${photo.id}`)).status).toBe(404);
  });

  it("la página pública muestra las fotos de cada cancha, en grande y en miniatura", async () => {
    const { owner, court } = await bookableTenant();
    const folder = `canchaya/${owner.establishmentId}/${court.id}`;
    ok(await http.post(owner.token, `/courts/${court.id}/photos`, { publicId: `${folder}/frente` }), 201);

    const { courts } = (await request(app).get(`/public/${owner.slug}`)).body;
    expect(courts[0].photos).toEqual([
      {
        url: imageUrl(`${folder}/frente`).replace("/image/upload/", "/image/upload/c_fill,w_1200,h_675,g_auto,f_auto,q_auto/"),
        thumbUrl: imageUrl(`${folder}/frente`).replace("/image/upload/", "/image/upload/c_fill,w_160,h_120,g_auto,f_auto,q_auto/"),
      },
    ]);
  });
});
