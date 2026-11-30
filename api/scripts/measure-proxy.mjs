// Mide cuántos proxies hay delante de la API para saber qué valor poner en TRUST_PROXY.
// Uso (PowerShell):
//   $env:IP_DEBUG_TOKEN = "el-valor-de-Render"
//   node measure-proxy.mjs https://tu-api.onrender.com
//   Remove-Item Env:IP_DEBUG_TOKEN
import { pathToFileURL } from "node:url";

const clean = (ip) => (ip ?? "").replace(/^::ffff:/, "");

/** Oculta la parte final de una IP para poder compartir el resultado sin mostrarla entera. */
export function mask(ip) {
  if (!ip) return "(ninguna)";
  if (ip.includes(":")) return ip.split(":").slice(0, 2).join(":") + ":…";
  const parts = ip.split(".");
  return parts.length === 4 ? `${parts[0]}.${parts[1]}.x.x` : "…";
}

/** Cuántas direcciones distintas hay de verdad en la cadena: más allá, la lista solo repite la última. */
function chainLength(list) {
  let start = list.length - 1;
  while (start > 0 && clean(list[start - 1].ip) === clean(list[start].ip)) start--;
  return start + 1;
}

/**
 * El número de saltos correcto es el más pequeño cuya IP es la tuya, tanto en la petición normal como en la que intenta
 * engañar con varias IP falsas. Y tiene que caer dentro de la cadena real: si solo coincide porque la lista se repite al
 * final, un atacante con un encabezado más largo lo burlaría.
 */
export function pickHops(ownIps, honest, spoofed) {
  const own = new Set(ownIps.map(clean).filter(Boolean));
  if (own.size === 0) return { ok: false, reason: "No se pudo averiguar tu IP pública." };

  const at = (list, hops) => clean(list.find((c) => c.hops === hops)?.ip);
  const max = Math.min(chainLength(honest), honest.length, spoofed.length) - 1;

  for (let hops = 0; hops <= max; hops++) {
    if (own.has(at(honest, hops)) && own.has(at(spoofed, hops))) return { ok: true, hops };
  }
  if (!honest.some((c) => own.has(clean(c.ip)))) {
    return { ok: false, reason: "Tu IP no aparece entre lo que ve el servidor. Puede ser una VPN, o que tu conexión use IPv4 en un sitio e IPv6 en otro." };
  }
  return { ok: false, reason: "Las IP falsas que se enviaron llegaron a ocupar el lugar de la tuya: con este proxy, la IP del visitante se puede falsificar." };
}

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${url} respondió ${res.status}`);
  return res.json();
}

async function ownAddresses() {
  const found = [];
  for (const url of ["https://api.ipify.org", "https://api64.ipify.org"]) {
    try {
      found.push((await (await fetch(url)).text()).trim());
    } catch {
      /* esa familia de IP no está disponible */
    }
  }
  return [...new Set(found)];
}

async function main() {
  const base = (process.argv[2] ?? "").replace(/\/$/, "");
  const token = process.env.IP_DEBUG_TOKEN;
  if (!base || !token) {
    console.error("Falta la dirección de la API o la variable IP_DEBUG_TOKEN. Mira las instrucciones al inicio del archivo.");
    process.exit(1);
  }

  console.log("Despertando la API (puede tardar un minuto si estaba dormida)…");
  const url = `${base}/_debug/ip`;
  const own = await ownAddresses();
  const honest = await getJson(url, { "x-debug-token": token });
  const spoofed = await getJson(url, { "x-debug-token": token, "x-forwarded-for": "1.2.3.4, 5.6.7.8, 9.9.9.9" });

  console.log("\nSin trucos:");
  for (const c of honest.candidatos) console.log(`  ${c.hops} salto(s) -> ${mask(clean(c.ip))}`);
  console.log("\nIntentando engañar con tres IP falsas:");
  for (const c of spoofed.candidatos) console.log(`  ${c.hops} salto(s) -> ${mask(clean(c.ip))}`);
  console.log(`\nTu IP pública empieza por: ${own.map(mask).join("  o  ")}`);

  const verdict = pickHops(own, honest.candidatos, spoofed.candidatos);
  console.log("");
  if (verdict.ok) {
    console.log(`RESULTADO: pon TRUST_PROXY=${verdict.hops} en Render, y borra IP_DEBUG_TOKEN.`);
  } else {
    console.log(`RESULTADO: no se pudo determinar. ${verdict.reason}`);
    console.log("No actives TRUST_PROXY: los límites por IP seguirán apagados, que es lo seguro.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("Error:", err.message);
    process.exit(1);
  });
}