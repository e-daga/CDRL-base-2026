import { randomUUID, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { MongoClient } from "mongodb";
import { rootDir } from "../src/config.mjs";
import { findEventsPage, mongoUri, normalizeEventDocument } from "../src/mongo.mjs";
import {
  M12_SCHEMA, FIXTURE_PREFIX, FIXTURE_FROM, FIXTURE_TO, TARGET_DEVICE, INGEST_DEVICE, WORKLOADS,
  parseLoadConfig, assertNonAdminAccount, makeSyntheticEvents, makeIngestEvent, fixtureEventId,
  buildSchedule, safeErrorType, summarizePhase, compareToBaseline, compareToPrevious, validateLoadReport
} from "../src/m12-load.mjs";

// M12 (solo carga y rendimiento): ensayo reproducible con datos sinteticos.
// Uso: npm run bench:m12. Parametros opcionales en M12_* (ver docs/M12-carga-rendimiento.md).
// No toca events ni alerts: crea una coleccion m12_load_<uuid> y la elimina al terminar.

const ARTIFACT_PATH = path.join(rootDir, "artifacts", "m12-load-benchmark.json");
const EVIDENCE_PATH = path.join(rootDir, "evidence", "m12-load-performance-local.json");
const ASSIGNMENT_ID = "m12-load-performance";
const round5 = (value) => Number(value.toFixed(5));

const secretValues = () => Object.entries(process.env)
  .filter(([name, value]) => /PASSWORD|SECRET|TOKEN/i.test(name) && typeof value === "string" && value.length >= 8)
  .map(([, value]) => value);

function redact(text) {
  let clean = String(text).replace(/[a-z][a-z0-9+.-]*:\/\/[^\s"'/@]+:[^\s"'/@]*@/gi, "[uri-redactada]@");
  for (const secret of secretValues()) clean = clean.split(secret).join("[redactado]");
  return clean;
}

function gitMetadata() {
  const git = (args) => execFileSync("git", args, { cwd: rootDir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    return { available: true, commit: git(["rev-parse", "HEAD"]), worktreeChangesBeforeRun: git(["status", "--short"]).split(/\r?\n/).filter(Boolean) };
  } catch {
    return { available: false, commit: null, worktreeChangesBeforeRun: [] };
  }
}

function withTimeout(promise, timeoutMs) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error("timeout");
      error.name = "OperationTimeoutError";
      reject(error);
    }, timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function unexpected(name) {
  const error = new Error("resultado inesperado");
  error.name = name;
  return error;
}

function createOperations({ db, collectionName, config, cursors }) {
  const collection = db.collection(collectionName);
  return {
    // Pagina por cursor (M08) en distintas profundidades.
    async page_read(task) {
      const page = await findEventsPage(db, {
        deviceId: TARGET_DEVICE, from: FIXTURE_FROM, to: FIXTURE_TO,
        cursor: cursors[task.pageIndex], limit: config.pageSize, collection: collectionName
      });
      if (page.items.length !== config.pageSize) throw unexpected("UnexpectedPageSize");
    },
    // Lectura puntual por event_id (indice unico).
    async point_read(task) {
      const doc = await collection.findOne({ event_id: fixtureEventId(task.fixtureSequence) });
      if (!doc) throw unexpected("NotFoundError");
    },
    // Ingesta de un evento sintetico nuevo, con la misma validacion que createEvent.
    async ingest_write(task) {
      const result = await collection.insertOne(normalizeEventDocument(makeIngestEvent(config, task.ingestSequence)));
      if (!result.acknowledged) throw unexpected("WriteNotAcknowledged");
    }
  };
}

async function runPhase(name, schedule, concurrency, operations, timeoutMs) {
  const samples = [];
  let next = 0;
  const startedAt = performance.now();
  await Promise.all(Array.from({ length: concurrency }, async () => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= schedule.length) return;
      const task = schedule[index];
      const begin = performance.now();
      let ok = true;
      let errorType;
      try {
        await withTimeout(operations[task.workload](task), timeoutMs);
      } catch (error) {
        ok = false;
        errorType = safeErrorType(error);
      }
      samples.push({
        phase: name, sequence: task.sequence, workload: task.workload,
        durationMs: round5(performance.now() - begin), ok, ...(ok ? {} : { errorType })
      });
    }
  }));
  samples.sort((a, b) => a.sequence - b.sequence);
  return { samples, elapsedMs: round5(performance.now() - startedAt) };
}

async function createCursors(db, collectionName, config) {
  const cursors = {};
  const deepest = Math.max(...config.pageDepths);
  let cursor = null;
  for (let index = 0; index <= deepest; index += 1) {
    if (config.pageDepths.includes(index)) cursors[index] = cursor;
    const page = await findEventsPage(db, {
      deviceId: TARGET_DEVICE, from: FIXTURE_FROM, to: FIXTURE_TO, cursor, limit: config.pageSize, collection: collectionName
    });
    if (index < deepest && (!page.has_more || !page.next_cursor)) throw new Error(`La pagina ${index + 1} no existe en el fixture.`);
    cursor = page.next_cursor;
  }
  return cursors;
}

function applicationCounts(db) {
  return Promise.all([db.collection("events").countDocuments({}), db.collection("alerts").countDocuments({})])
    .then(([events, alerts]) => ({ events, alerts }));
}

function environmentMetadata({ serverVersion, driverVersion, config, memoryAtStart }) {
  return {
    node: process.version,
    mongodbDriver: driverVersion,
    mongodbServer: serverVersion,
    platform: `${os.platform()} ${os.release()}`,
    architecture: os.arch(),
    cpuModel: os.cpus()[0]?.model ?? "unknown",
    logicalCpuCount: os.availableParallelism(),
    totalMemoryBytes: os.totalmem(),
    freeMemoryBytesAtStart: memoryAtStart.freeMemoryBytes,
    processMemoryBytesAtStart: memoryAtStart.processMemoryBytes,
    processMemoryBytesAtEnd: process.memoryUsage().rss,
    mongoConnectionPoolMaxSize: config.concurrency,
    mongoHostIsLoopback: ["127.0.0.1", "localhost", "::1"].includes(process.env.MONGO_HOST ?? "127.0.0.1"),
    clientAndServerShareHost: "No verificado; con Docker local comparten maquina y recursos.",
    mongoServerMemoryStats: "No consultado: la cuenta de servicio no tiene privilegio serverStatus."
  };
}

async function runBenchmark(client, config) {
  const dbName = process.env.MONGO_DB ?? "cdrl";
  const db = client.db(dbName);
  const collectionName = `${FIXTURE_PREFIX}${randomUUID().replaceAll("-", "")}`;
  const memoryAtStart = { freeMemoryBytes: os.freemem(), processMemoryBytes: process.memoryUsage().rss };
  const countsBefore = await applicationCounts(db);
  let created = false;
  let dropped = false;
  try {
    await db.createCollection(collectionName);
    created = true;
    const collection = db.collection(collectionName);
    const events = makeSyntheticEvents(config);
    // insertMany agrega _id aleatorios a los objetos: el hash se calcula antes.
    const fixtureSha256 = createHash("sha256").update(JSON.stringify(events)).digest("hex");
    for (let offset = 0; offset < events.length; offset += 1000) {
      await collection.insertMany(events.slice(offset, offset + 1000), { ordered: true });
    }
    await collection.createIndex({ event_id: 1 }, { unique: true, name: "uq_events_event_id" });
    await collection.createIndex({ device_id: 1, observed_at: -1, event_id: -1 }, { name: "idx_events_device_observed_id" });

    const serverInfo = await db.admin().command({ buildInfo: 1 });
    const driverPackage = JSON.parse(fs.readFileSync(path.join(rootDir, "node_modules", "mongodb", "package.json"), "utf8"));
    const cursors = await createCursors(db, collectionName, config);
    const operations = createOperations({ db, collectionName, config, cursors });

    // Calentamiento: no entra en las muestras ni en las estadisticas.
    const warmup = buildSchedule(config, { count: config.warmupOperations, seedSalt: 0x1201 });
    const warmupRun = await runPhase("warmup", warmup, config.concurrency, operations, config.operationTimeoutMs);

    const baselineSchedule = buildSchedule(config, { count: config.baselineOperations, seedSalt: 0x1202, ingestOffset: config.warmupOperations });
    const loadSchedule = buildSchedule(config, {
      count: config.loadOperations, seedSalt: 0x1203, ingestOffset: config.warmupOperations + config.baselineOperations
    });
    const baseline = await runPhase("baseline", baselineSchedule, 1, operations, config.operationTimeoutMs);
    const load = await runPhase("load", loadSchedule, config.concurrency, operations, config.operationTimeoutMs);

    const baselineSummary = summarizePhase(baseline.samples, baseline.elapsedMs);
    const loadSummary = summarizePhase(load.samples, load.elapsedMs);
    const ingestFound = await collection.countDocuments({ device_id: INGEST_DEVICE });
    const acknowledgedWrites = [...warmupRun.samples, ...baseline.samples, ...load.samples]
      .filter((sample) => sample.workload === "ingest_write" && sample.ok).length;
    const countsAfterRun = await applicationCounts(db);
    const stats = await db.command({ collStats: collectionName, scale: 1 }).then(
      (s) => ({ available: true, documentCount: s.count, dataSizeBytes: s.size, totalIndexSizeBytes: s.totalIndexSize }),
      (error) => ({ available: false, reason: error.codeName ?? "unavailable" })
    );
    const indexes = (await collection.listIndexes().toArray()).map(({ name, key, unique }) => ({ name, key, unique: Boolean(unique) }));
    const environment = environmentMetadata({ serverVersion: serverInfo.version, driverVersion: driverPackage.version, config, memoryAtStart });

    await collection.drop();
    dropped = true;
    const remaining = await db.listCollections({ name: collectionName }, { nameOnly: true }).toArray();
    const countsAfterCleanup = await applicationCounts(db);

    const benchmark = {
      schema: M12_SCHEMA,
      name: "M12 load and performance baseline",
      status: "completed",
      seed: config.seed,
      account: {
        privilegeLevel: "non-admin-service-account",
        description: "Cuenta de mantenimiento cdrl_app (readWrite solo sobre la base cdrl). Sin root, sin admin, sin gestion de usuarios.",
        note: "Las cuentas por coleccion de M09 no pueden crear ni borrar la coleccion sintetica; ver limitaciones en docs/M12-carga-rendimiento.md."
      },
      fixture: {
        collectionName,
        isolated: true,
        applicationDataModified: countsBefore.events !== countsAfterCleanup.events || countsBefore.alerts !== countsAfterCleanup.alerts,
        applicationCounts: { before: countsBefore, afterRun: countsAfterRun, afterCleanup: countsAfterCleanup },
        documentCount: events.length,
        targetDevice: TARGET_DEVICE,
        targetDeviceDocuments: config.targetDocuments,
        otherDeviceDocuments: config.otherDocuments,
        generatedDocumentsSha256: fixtureSha256,
        dateRangeInclusive: { from: FIXTURE_FROM, to: FIXTURE_TO },
        indexes,
        collectionStats: stats,
        ingestIntegrity: {
          acknowledgedWrites,
          documentsFound: ingestFound,
          consistent: acknowledgedWrites === ingestFound,
          note: "Escrituras confirmadas en calentamiento, linea base y carga contra documentos presentes; una escritura con timeout podria haberse aplicado sin confirmarse."
        },
        cleanup: { dropped, verifiedAbsent: remaining.length === 0 }
      },
      workload: {
        mix: config.mix,
        operations: WORKLOADS,
        description: {
          page_read: `Pagina de ${config.pageSize} eventos por cursor (M08) a profundidades ${config.pageDepths.join(", ")}.`,
          point_read: "Lectura por event_id sobre el indice unico.",
          ingest_write: "Insercion de un evento sintetico validado con normalizeEventDocument."
        },
        pageSize: config.pageSize,
        pageDepths: config.pageDepths,
        warmupOperations: config.warmupOperations,
        warmupOperationsIncludedInSamples: false,
        baselineOperations: config.baselineOperations,
        loadOperations: config.loadOperations,
        sampleSize: baseline.samples.length + load.samples.length,
        concurrency: config.concurrency,
        operationTimeoutMs: config.operationTimeoutMs,
        retries: "Sin reintentos: cada fallo cuenta como error.",
        elapsedTiming: "performance.now() alrededor de cada operacion completa (incluye espera por el pool de conexiones).",
        percentileMethod: "Interpolacion lineal (tipo 7, indice (n-1)*p) sobre operaciones exitosas.",
        schedule: "Plan de operaciones generado con PRNG y semilla fija; trabajadores que toman la siguiente operacion libre."
      },
      baseline: {
        phase: "baseline",
        concurrency: 1,
        definition: "Fase secuencial (concurrencia 1) con la misma mezcla de operaciones, fixture y semilla base. Referencia para comparar la fase de carga; una ejecucion previa comparable se resume en previousRun."
      },
      environment,
      phases: {
        baseline: { concurrency: 1, operations: baseline.samples.length, elapsedMs: baseline.elapsedMs, summary: baselineSummary },
        load: { concurrency: config.concurrency, operations: load.samples.length, elapsedMs: load.elapsedMs, summary: loadSummary }
      },
      comparison: compareToBaseline(baselineSummary, loadSummary),
      samples: [...baseline.samples, ...load.samples]
    };
    return { benchmark, generatedAt: new Date().toISOString(), git: gitMetadata() };
  } finally {
    // Solo se elimina la coleccion sintetica de esta ejecucion.
    if (created && !dropped) await db.collection(collectionName).drop().catch(() => {});
  }
}

function phaseHeadline(phase) {
  const { overall } = phase.summary;
  return {
    concurrency: phase.concurrency,
    operations: overall.operations,
    p50Ms: overall.latencyMs?.p50 ?? null,
    p95Ms: overall.latencyMs?.p95 ?? null,
    errorRate: overall.errorRate,
    throughputOpsPerSecond: overall.throughputOpsPerSecond
  };
}

function buildEvidence(report, artifactSha256, totalMs) {
  const b = report.benchmark;
  return {
    assignmentId: ASSIGNMENT_ID,
    milestone: "M12",
    scope: "load-and-performance-only",
    status: "executed",
    generatedAt: report.generatedAt,
    commands: ["npm run bench:m12"],
    results: {
      machineReadableArtifact: "artifacts/m12-load-benchmark.json",
      machineReadableArtifactSha256: artifactSha256,
      runtimeEvidence: "evidence/m12-load-performance-local.json",
      report: "docs/M12-carga-rendimiento.md"
    },
    execution: {
      exitCode: 0,
      totalDurationMs: round5(totalMs),
      sampleSize: b.workload.sampleSize,
      mix: b.workload.mix,
      seed: b.seed,
      baseline: phaseHeadline(b.phases.baseline),
      load: phaseHeadline(b.phases.load),
      byWorkloadLoad: Object.fromEntries(WORKLOADS.map((name) => {
        const s = b.phases.load.summary.byWorkload[name];
        return [name, { operations: s.operations, p50Ms: s.latencyMs?.p50 ?? null, p95Ms: s.latencyMs?.p95 ?? null, errorRate: s.errorRate }];
      })),
      comparisonLoadVsBaseline: b.comparison.overall,
      previousRun: b.previousRun
    },
    safety: {
      account: b.account.privilegeLevel,
      isolatedCollectionDropped: b.fixture.cleanup.dropped && b.fixture.cleanup.verifiedAbsent,
      applicationDataModified: b.fixture.applicationDataModified,
      secretsInReport: false
    },
    environment: b.environment,
    git: report.git,
    limitations: [
      "Benchmark sintetico y local; no representa produccion.",
      "Cliente y servidor comparten maquina (Docker local); los tiempos incluyen espera por el pool de conexiones.",
      "Linea base secuencial de la misma ejecucion; los umbrales de tiempo no se imponen como criterio de aprobacion."
    ]
  };
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function readPreviousReport() {
  try {
    return JSON.parse(fs.readFileSync(ARTIFACT_PATH, "utf8"));
  } catch {
    return null;
  }
}

const startedAt = performance.now();
const previousReport = readPreviousReport();
let client;
try {
  const config = parseLoadConfig(process.env);
  assertNonAdminAccount({
    user: process.env.MONGO_APP_USER,
    rootUser: process.env.MONGO_USER,
    authSource: process.env.MONGO_AUTH_SOURCE ?? "cdrl"
  });
  client = new MongoClient(mongoUri(), { serverSelectionTimeoutMS: 5000, maxPoolSize: config.concurrency });
  await client.connect();
  const report = await runBenchmark(client, config);
  report.benchmark.previousRun = compareToPrevious(previousReport, report.benchmark);
  validateLoadReport(report, { knownSecrets: secretValues() });
  writeJson(ARTIFACT_PATH, report);
  const artifactSha256 = createHash("sha256").update(fs.readFileSync(ARTIFACT_PATH)).digest("hex");
  writeJson(EVIDENCE_PATH, buildEvidence(report, artifactSha256, performance.now() - startedAt));

  const b = report.benchmark;
  console.log(`Benchmark M12 generado: ${path.relative(rootDir, ARTIFACT_PATH)}`);
  console.log(`Evidencia M12 generada: ${path.relative(rootDir, EVIDENCE_PATH)}`);
  for (const phase of ["baseline", "load"]) {
    const h = phaseHeadline(b.phases[phase]);
    console.log(`${phase} (concurrencia ${h.concurrency}, ${h.operations} ops): p50 ${h.p50Ms} ms / p95 ${h.p95Ms} ms / errores ${(h.errorRate * 100).toFixed(2)}% / ${h.throughputOpsPerSecond} ops/s`);
  }
} catch (error) {
  const failure = {
    assignmentId: ASSIGNMENT_ID,
    status: "failed",
    generatedAt: new Date().toISOString(),
    error: { type: safeErrorType(error) },
    note: "No se incluyen tiempos ni resultados sinteticos; no hubo benchmark completo."
  };
  writeJson(ARTIFACT_PATH, failure);
  console.error(`Benchmark M12 fallido (${failure.error.type}): ${redact(error?.message ?? "sin detalle")}`);
  process.exitCode = 1;
} finally {
  await client?.close();
}
