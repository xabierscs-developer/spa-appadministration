// Genera el cliente tipado (typescript-fetch) desde el contrato OpenAPI.
//
// Fuente por defecto: fichero local (api-contract.json -> "specification").
// CI / reproducible:  API_CONTRACT_SOURCE=remote usa remote.repository@remote.revision
//                     (la revisión debe ser un SHA fijado; no se aceptan ramas).
// Fijación por huella: "specSha256" en api-contract.json. Si no coincide, falla en CI
//                     (CI=true o API_CONTRACT_STRICT=1) y avisa en local.
//                     `npm run api:generate -- --update-hash` la recalcula.
// El generador (jar) se cachea en .cache/openapi; se descarga de Maven Central solo si falta.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const contractPath = resolve(root, "api-contract.json");
const contract = JSON.parse(await readFile(contractPath, "utf8"));
const cache = resolve(root, ".cache/openapi");
const output = resolve(root, "src/generated/app-hub");
await mkdir(cache, { recursive: true });

async function download(url, target) {
  let response;
  for (let attempt = 1; attempt <= 6; attempt++) {
    response = await fetch(url);
    if (response.ok || ![429, 500, 502, 503, 504].includes(response.status)) break;
    await new Promise((done) => setTimeout(done, attempt * 5000));
  }
  if (!response.ok) throw new Error(`No se pudo descargar ${url} (${response.status})`);
  await writeFile(target, Buffer.from(await response.arrayBuffer()));
}

const specification = resolve(cache, "openapi.yaml");
const remote = process.env.API_CONTRACT_SOURCE === "remote";
if (remote) {
  const { repository, path, revision } = contract.remote ?? {};
  if (!revision || !/^[0-9a-f]{40}$/.test(revision)) {
    throw new Error("API_CONTRACT_SOURCE=remote exige remote.revision con un SHA de 40 caracteres en api-contract.json");
  }
  await download(`https://raw.githubusercontent.com/${repository}/${revision}/${path}`, specification);
} else {
  // API_CONTRACT_FILE: ruta absoluta al contrato (p. ej. el build-context `contract` dentro de Docker).
  await writeFile(specification, await readFile(process.env.API_CONTRACT_FILE ?? resolve(root, contract.specification)));
}

const hash = createHash("sha256").update(await readFile(specification)).digest("hex");
if (process.argv.includes("--update-hash")) {
  contract.specSha256 = hash;
  await writeFile(contractPath, JSON.stringify(contract, null, 2) + "\n");
  console.log(`specSha256 actualizado: ${hash}`);
} else if (contract.specSha256 && contract.specSha256 !== hash) {
  const message = `La huella del contrato (${hash}) no coincide con specSha256 (${contract.specSha256}). Revisa el cambio y ejecuta "npm run api:generate -- --update-hash".`;
  if (process.env.CI === "true" || process.env.API_CONTRACT_STRICT === "1") throw new Error(message);
  console.warn(`AVISO: ${message}`);
}

const generator = resolve(cache, `openapi-generator-${contract.generatorVersion}.jar`);
if (!(await stat(generator).catch(() => undefined))) {
  await download(`https://repo.maven.apache.org/maven2/org/openapitools/openapi-generator-cli/${contract.generatorVersion}/openapi-generator-cli-${contract.generatorVersion}.jar`, generator);
}
await rm(output, { recursive: true, force: true });
const result = spawnSync("java", ["-jar", generator, "generate", "-g", "typescript-fetch", "-i", specification, "-o", output,
  "--additional-properties", "hideGenerationTimestamp=true,modelPropertyNaming=original,withoutRuntimeChecks=true,useSingleRequestParameter=true,disallowAdditionalPropertiesIfNotPresent=false",
  "--global-property", "apiTests=false,modelTests=false,apiDocs=false,modelDocs=false"], { stdio: "inherit" });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);

// El generador mapea `uniqueItems: true` a Set<T>, que JSON.stringify serializa como {}.
// Se usa Array<T> (la unicidad la garantiza la UI y valida el servidor).
async function normalize(path) {
  const source = await readFile(path, "utf8");
  await writeFile(path, source.replace(/\bSet<([^>]+)>/g, "Array<$1>"));
}
await normalize(resolve(output, "models/index.ts"));

async function markGenerated(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) await markGenerated(path);
    else if (entry.name.endsWith(".ts")) {
      const source = await readFile(path, "utf8");
      if (!source.startsWith("// @ts-nocheck")) await writeFile(path, "// @ts-nocheck\n" + source);
    }
  }
}
await markGenerated(output);
console.log(`Cliente app-hub generado desde ${remote ? `${contract.remote.repository}@${contract.remote.revision}` : contract.specification} (sha256 ${hash.slice(0, 12)})`);
