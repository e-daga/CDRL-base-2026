import assert from "node:assert/strict";
import { percentile } from "./m08-report.mjs";

// M12: ensayo de carga y rendimiento. Este modulo no se conecta a ninguna base:
// genera el fixture sintetico, resume las muestras y valida el reporte. El
// script scripts/benchmark-load.mjs es quien ejecuta la carga.

export const M12_SCHEMA = "m12-load-benchmark/v1";
export const WORKLOADS = ["page_read", "point_read", "ingest_write"];
export const PHASES = ["baseline", "load"];
export const FIXTURE_PREFIX = "m12_load_";
export const TARGET_DEVICE = "dev_load_primary";
export const INGEST_DEVICE = "dev_load_ingest";
export const FIXTURE_FROM = "2025-03-01T00:00:00.000Z";
export const FIXTURE_TO = "2025-04-01T00:00:00.000Z";
export const FIXTURE_SOURCE = "synthetic-load-m12";

const ERROR_TYPE = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const EVENT_TYPES = ["temperature_c", "humidity_pct", "battery_pct", "signal_dbm"];
const SEVERITIES = ["info", "warning", "critical"];
const round5 = (value) => Number(value.toFixed(5));

export const DEFAULTS = Object.freeze({
  seed: 20261201,
  targetDocuments: 20_000,
  otherDocuments: 5_000,
  pageSize: 50,
  pageDepths: [0, 20, 80],
  warmupOperations: 60,
  baselineOperations: 600,
  loadOperations: 3_000,
  concurrency: 8,
  operationTimeoutMs: 10_000,
  mix: { page_read: 60, point_read: 25, ingest_write: 15 }
});

// Variables opcionales M12_*. Solo numeros: nunca se leen ni se guardan secretos aqui.
const ENV_KEYS = {
  seed: ["M12_SEED", 0, 2 ** 31],
  targetDocuments: ["M12_TARGET_DOCUMENTS", 1_000, 200_000],
  otherDocuments: ["M12_OTHER_DOCUMENTS", 0, 100_000],
  warmupOperations: ["M12_WARMUP_OPERATIONS", 0, 10_000],
  baselineOperations: ["M12_BASELINE_OPERATIONS", 20, 50_000],
  loadOperations: ["M12_LOAD_OPERATIONS", 20, 200_000],
  concurrency: ["M12_CONCURRENCY", 1, 64],
  operationTimeoutMs: ["M12_OPERATION_TIMEOUT_MS", 100, 120_000]
};

export function parseLoadConfig(env = {}) {
  const config = { ...DEFAULTS, pageDepths: [...DEFAULTS.pageDepths], mix: { ...DEFAULTS.mix } };
  for (const [field, [name, min, max]] of Object.entries(ENV_KEYS)) {
    const raw = env[name];
    if (raw === undefined || raw === "") continue;
    const value = Number(raw);
    if (!/^\d+$/.test(String(raw)) || !Number.isSafeInteger(value) || value < min || value > max) {
      throw new RangeError(`${name} debe ser un entero entre ${min} y ${max}.`);
    }
    config[field] = value;
  }
  assertLoadConfig(config);
  return config;
}

export function assertLoadConfig(config) {
  const deepest = Math.max(...config.pageDepths);
  if (config.targetDocuments < (deepest + 1) * config.pageSize + 1) {
    throw new RangeError("targetDocuments no alcanza para la pagina mas profunda del ensayo.");
  }
  if (!config.pageDepths.includes(0)) throw new RangeError("pageDepths debe incluir la primera pagina (0).");
  const weights = WORKLOADS.map((name) => config.mix[name]);
  if (!weights.every((w) => Number.isInteger(w) && w >= 0) || weights.reduce((a, b) => a + b, 0) <= 0) {
    throw new RangeError("mix debe tener pesos enteros no negativos con suma positiva.");
  }
  return config;
}

// La cuenta de la carga no puede ser root ni administradora (privilegios minimos).
export function assertNonAdminAccount({ user, rootUser, authSource }) {
  if (typeof user !== "string" || !user) throw new Error("Falta la cuenta de servicio MongoDB para el ensayo.");
  if (rootUser && user === rootUser) throw new Error("El ensayo no puede usar la cuenta root del contenedor.");
  if (/^(root|admin|administrator)$/i.test(user) || /(^|_)(root|admin)(_|$)/i.test(user)) {
    throw new Error("El ensayo no puede usar una cuenta root o admin.");
  }
  if (typeof authSource === "string" && authSource.toLowerCase() === "admin") {
    throw new Error("El ensayo no puede autenticarse contra la base admin.");
  }
  return true;
}

export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const eventId = (block, sequence) => `e1200000-0000-4000-${block}-${String(sequence).padStart(12, "0")}`;
export const fixtureEventId = (sequence) => eventId("8000", sequence);
export const ingestEventId = (sequence) => eventId("9000", sequence);

function eventFields(random, eventType) {
  const metricValue = eventType === "humidity_pct" || eventType === "battery_pct"
    ? Number((random() * 100).toFixed(3))
    : Number((random() * 100 - 30).toFixed(3));
  return {
    metric_value: metricValue,
    unit: eventType === "temperature_c" ? "C" : eventType === "signal_dbm" ? "dBm" : "%",
    severity: SEVERITIES[Math.floor(random() * SEVERITIES.length)]
  };
}

// Fixture determinista: misma semilla, mismos documentos. Todo es sintetico
// (dispositivos dev_load_*, source synthetic-load-m12) y vive en una coleccion aislada.
export function makeSyntheticEvents(config) {
  const random = seededRandom(config.seed);
  const start = Date.parse(FIXTURE_FROM);
  const span = Date.parse(FIXTURE_TO) - start;
  const total = config.targetDocuments + config.otherDocuments;
  const events = [];
  for (let sequence = 1; sequence <= total; sequence += 1) {
    const isTarget = sequence <= config.targetDocuments;
    const local = isTarget ? sequence : sequence - config.targetDocuments;
    const count = isTarget ? config.targetDocuments : config.otherDocuments;
    // Pares con la misma marca de tiempo: ejercita el desempate por event_id.
    const group = Math.floor((local - 1) / 2);
    const groupCount = Math.ceil(count / 2);
    const observedAt = new Date(start + Math.floor((group * span) / groupCount));
    const eventType = EVENT_TYPES[Math.floor(random() * EVENT_TYPES.length)];
    events.push({
      event_id: fixtureEventId(sequence),
      device_id: isTarget ? TARGET_DEVICE : `dev_load_other_${((local - 1) % 4) + 1}`,
      event_type: eventType,
      observed_at: observedAt,
      ingested_at: new Date(observedAt.getTime() + 1000),
      ...eventFields(random, eventType),
      source: FIXTURE_SOURCE,
      payload: { sequence, sample: Number(random().toFixed(8)) }
    });
  }
  return events;
}

// Evento nuevo para la operacion de escritura. Es unico por secuencia.
export function makeIngestEvent(config, sequence) {
  const random = seededRandom((config.seed ^ 0x12a5) + sequence);
  const eventType = EVENT_TYPES[Math.floor(random() * EVENT_TYPES.length)];
  const observedAt = new Date(Date.parse(FIXTURE_FROM) + sequence * 1000);
  return {
    event_id: ingestEventId(sequence),
    device_id: INGEST_DEVICE,
    event_type: eventType,
    observed_at: observedAt,
    ingested_at: new Date(observedAt.getTime() + 1000),
    ...eventFields(random, eventType),
    source: FIXTURE_SOURCE,
    payload: { sequence, sample: Number(random().toFixed(8)) }
  };
}

// Plan de operaciones determinista segun los pesos del mix. Cada operacion lleva
// los parametros que necesita para que dos ejecuciones hagan exactamente lo mismo.
export function buildSchedule(config, { count, seedSalt, ingestOffset = 0 }) {
  const random = seededRandom((config.seed ^ seedSalt) >>> 0);
  const total = WORKLOADS.reduce((sum, name) => sum + config.mix[name], 0);
  const schedule = [];
  let ingests = 0;
  for (let index = 0; index < count; index += 1) {
    let pick = random() * total;
    let workload = WORKLOADS[WORKLOADS.length - 1];
    for (const name of WORKLOADS) {
      if (pick < config.mix[name]) { workload = name; break; }
      pick -= config.mix[name];
    }
    const task = { sequence: index + 1, workload };
    if (workload === "page_read") task.pageIndex = config.pageDepths[Math.floor(random() * config.pageDepths.length)];
    else if (workload === "point_read") task.fixtureSequence = 1 + Math.floor(random() * (config.targetDocuments + config.otherDocuments));
    else { ingests += 1; task.ingestSequence = ingestOffset + ingests; }
    schedule.push(task);
  }
  return schedule;
}

// Solo se conserva la clase del error, nunca el mensaje ni la pila (podrian traer secretos).
export function safeErrorType(error) {
  const name = error?.name;
  return typeof name === "string" && ERROR_TYPE.test(name) ? name : "Error";
}

function summarizeGroup(samples, elapsedMs) {
  const ok = samples.filter((sample) => sample.ok);
  const failed = samples.length - ok.length;
  const durations = ok.map((sample) => sample.durationMs);
  const errorTypes = {};
  for (const sample of samples) if (!sample.ok) errorTypes[sample.errorType] = (errorTypes[sample.errorType] ?? 0) + 1;
  return {
    operations: samples.length,
    successful: ok.length,
    failed,
    errorRate: samples.length ? round5(failed / samples.length) : 0,
    errorTypes,
    // Latencias sobre las operaciones exitosas; las fallidas solo cuentan en errorRate.
    latencyMs: durations.length
      ? {
        p50: round5(percentile(durations, 0.5)),
        p95: round5(percentile(durations, 0.95)),
        min: round5(Math.min(...durations)),
        max: round5(Math.max(...durations)),
        mean: round5(durations.reduce((sum, value) => sum + value, 0) / durations.length)
      }
      : null,
    throughputOpsPerSecond: elapsedMs > 0 ? round5((samples.length / elapsedMs) * 1000) : 0
  };
}

export function summarizePhase(samples, elapsedMs) {
  const byWorkload = {};
  for (const name of WORKLOADS) {
    byWorkload[name] = summarizeGroup(samples.filter((sample) => sample.workload === name), elapsedMs);
  }
  return { overall: summarizeGroup(samples, elapsedMs), byWorkload };
}

const changePercent = (after, before) => (before > 0 ? round5(((after / before) - 1) * 100) : null);

// Compara la carga concurrente contra la linea base secuencial (misma mezcla de operaciones).
export function compareToBaseline(baselineSummary, loadSummary) {
  const one = (before, after) => ({
    p50ChangePercent: before.latencyMs && after.latencyMs ? changePercent(after.latencyMs.p50, before.latencyMs.p50) : null,
    p95ChangePercent: before.latencyMs && after.latencyMs ? changePercent(after.latencyMs.p95, before.latencyMs.p95) : null,
    errorRateDeltaPoints: round5((after.errorRate - before.errorRate) * 100),
    throughputRatio: before.throughputOpsPerSecond > 0 ? round5(after.throughputOpsPerSecond / before.throughputOpsPerSecond) : null
  });
  const byWorkload = {};
  for (const name of WORKLOADS) byWorkload[name] = one(baselineSummary.byWorkload[name], loadSummary.byWorkload[name]);
  return { overall: one(baselineSummary.overall, loadSummary.overall), byWorkload };
}

// Comparacion con una ejecucion anterior ya validada (misma semilla y mismo fixture).
export function compareToPrevious(previousReport, currentBenchmark) {
  const previous = previousReport?.benchmark;
  if (previous?.status !== "completed" || previous.schema !== M12_SCHEMA) {
    return { available: false, reason: "No hay una ejecucion M12 anterior completada." };
  }
  const same = previous.fixture?.generatedDocumentsSha256 === currentBenchmark.fixture.generatedDocumentsSha256
    && JSON.stringify(previous.workload?.mix) === JSON.stringify(currentBenchmark.workload.mix)
    && ["concurrency", "loadOperations", "baselineOperations", "pageSize"]
      .every((key) => previous.workload?.[key] === currentBenchmark.workload[key]);
  if (!same) {
    return { available: false, reason: "La ejecucion anterior uso otro fixture, mezcla, concurrencia o tamano de muestra; no es comparable." };
  }
  const before = previous.phases.load.summary;
  const after = currentBenchmark.phases.load.summary;
  return {
    available: true,
    previousGeneratedAt: previousReport.generatedAt,
    previousLoadOperations: previous.phases.load.operations,
    comparison: compareToBaseline(before, after)
  };
}

const SECRET_KEY = /pass(word)?|secret|token|credential|connection.?string|^uri$|Uri$/;
const URI_WITH_CREDENTIALS = /[a-z][a-z0-9+.-]*:\/\/[^\s"'/@]+:[^\s"'/@]*@/i;

// Rechaza un reporte que contenga claves sospechosas, URIs con credenciales o
// el valor de algun secreto conocido (por ejemplo los de .env).
export function assertNoSecrets(value, knownSecrets = []) {
  const visit = (node, trail) => {
    if (Array.isArray(node)) node.forEach((child, i) => visit(child, `${trail}[${i}]`));
    else if (node && typeof node === "object") {
      for (const [key, child] of Object.entries(node)) {
        assert.ok(!SECRET_KEY.test(key), `Clave sospechosa en el reporte: ${trail}.${key}`);
        visit(child, `${trail}.${key}`);
      }
    }
  };
  visit(value, "$");
  const text = JSON.stringify(value);
  assert.ok(!URI_WITH_CREDENTIALS.test(text), "El reporte contiene una cadena de conexion con credenciales.");
  for (const secret of knownSecrets) {
    if (typeof secret === "string" && secret.length >= 8) assert.ok(!text.includes(secret), "El reporte contiene un secreto.");
  }
  return true;
}

export function validateLoadReport(report, { knownSecrets = [] } = {}) {
  const b = report?.benchmark;
  assert.equal(b?.schema, M12_SCHEMA, "Esquema M12 desconocido.");
  assert.equal(b.status, "completed", "Benchmark incompleto.");
  assert.equal(b.fixture.isolated, true, "El fixture debe estar aislado.");
  assert.equal(b.fixture.applicationDataModified, false, "El ensayo no puede modificar datos de la aplicacion.");
  assert.match(b.fixture.collectionName, new RegExp(`^${FIXTURE_PREFIX}[a-f0-9]{32}$`));
  assert.match(b.fixture.generatedDocumentsSha256, /^[a-f0-9]{64}$/);
  assert.equal(b.fixture.documentCount, b.fixture.targetDeviceDocuments + b.fixture.otherDeviceDocuments);
  assert.equal(b.fixture.cleanup.dropped, true, "La coleccion sintetica debe eliminarse.");
  assert.equal(b.account.privilegeLevel, "non-admin-service-account");
  assert.equal(b.workload.warmupOperationsIncludedInSamples, false, "El calentamiento no entra en las muestras.");
  assert.ok(Number.isInteger(b.workload.concurrency) && b.workload.concurrency >= 1);
  assert.ok(Number.isInteger(b.workload.sampleSize) && b.workload.sampleSize === b.samples.length, "sampleSize no coincide con las muestras.");
  for (const key of ["node", "mongodbDriver", "mongodbServer", "platform", "cpuModel"]) {
    assert.ok(typeof b.environment[key] === "string" && b.environment[key].length > 0, `Falta entorno ${key}`);
  }
  assert.equal(b.baseline.phase, "baseline");
  assert.equal(b.baseline.concurrency, 1, "La linea base es secuencial.");
  assert.equal(b.baseline.definition.length > 0, true);

  for (const phase of PHASES) {
    const info = b.phases[phase];
    const samples = b.samples.filter((sample) => sample.phase === phase);
    assert.equal(samples.length, info.operations, `Muestra incompleta en ${phase}.`);
    assert.deepEqual(samples.map((s) => s.sequence).sort((a, c) => a - c), Array.from({ length: samples.length }, (_, i) => i + 1));
    for (const sample of samples) {
      assert.ok(WORKLOADS.includes(sample.workload), "Operacion desconocida.");
      assert.ok(Number.isFinite(sample.durationMs) && sample.durationMs >= 0, "Duracion invalida.");
      assert.equal(typeof sample.ok, "boolean");
      if (!sample.ok) assert.match(sample.errorType, ERROR_TYPE);
    }
    assert.ok(Number.isFinite(info.elapsedMs) && info.elapsedMs > 0);
    assert.deepEqual(info.summary, summarizePhase(samples, info.elapsedMs), `Resumen incorrecto en ${phase}.`);
  }
  assert.equal(b.phases.baseline.concurrency, 1);
  assert.equal(b.phases.load.concurrency, b.workload.concurrency);
  assert.deepEqual(b.comparison, compareToBaseline(b.phases.baseline.summary, b.phases.load.summary), "Comparacion incorrecta.");
  assertNoSecrets(report, knownSecrets);
  return { valid: true, sampleCount: b.samples.length, timingThresholdEnforced: false };
}
