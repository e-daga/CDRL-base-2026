import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  DEFAULTS, WORKLOADS, M12_SCHEMA, parseLoadConfig, assertLoadConfig, assertNonAdminAccount, makeSyntheticEvents, makeIngestEvent,
  buildSchedule, safeErrorType, summarizePhase, compareToBaseline, compareToPrevious, assertNoSecrets, validateLoadReport
} from "../src/m12-load.mjs";
import { normalizeEventDocument } from "../src/mongo.mjs";
import { percentile } from "../src/m08-report.mjs";

const small = () => ({ ...DEFAULTS, pageDepths: [0, 2], mix: { ...DEFAULTS.mix }, targetDocuments: 300, otherDocuments: 40, pageSize: 10 });

// Muestras deliberadamente sinteticas de prueba; nunca se exportan como evidencia medida.
function samplesFor(phase, durations, failures = []) {
  return durations.map((durationMs, i) => {
    const sequence = i + 1;
    const workload = WORKLOADS[i % WORKLOADS.length];
    return failures.includes(sequence)
      ? { phase, sequence, workload, durationMs, ok: false, errorType: "MongoNetworkError" }
      : { phase, sequence, workload, durationMs, ok: true };
  });
}

function exampleReport() {
  const baselineSamples = samplesFor("baseline", [1, 2, 3, 4, 5, 6]);
  const loadSamples = samplesFor("load", [2, 4, 6, 8, 10, 12, 14, 16, 18, 20], [4]);
  const baselineSummary = summarizePhase(baselineSamples, 100);
  const loadSummary = summarizePhase(loadSamples, 200);
  return {
    generatedAt: "2026-01-01T00:00:00.000Z",
    benchmark: {
      schema: M12_SCHEMA,
      status: "completed",
      account: { privilegeLevel: "non-admin-service-account" },
      fixture: {
        collectionName: `m12_load_${"a".repeat(32)}`, isolated: true, applicationDataModified: false,
        documentCount: 340, targetDeviceDocuments: 300, otherDeviceDocuments: 40,
        generatedDocumentsSha256: "b".repeat(64), cleanup: { dropped: true, verifiedAbsent: true }
      },
      workload: { mix: DEFAULTS.mix, warmupOperationsIncludedInSamples: false, concurrency: 4, sampleSize: 16, loadOperations: 10, baselineOperations: 6, pageSize: 10 },
      baseline: { phase: "baseline", concurrency: 1, definition: "secuencial" },
      environment: { node: "test", mongodbDriver: "test", mongodbServer: "test", platform: "test", cpuModel: "test" },
      phases: {
        baseline: { concurrency: 1, operations: 6, elapsedMs: 100, summary: baselineSummary },
        load: { concurrency: 4, operations: 10, elapsedMs: 200, summary: loadSummary }
      },
      comparison: compareToBaseline(baselineSummary, loadSummary),
      samples: [...baselineSamples, ...loadSamples]
    }
  };
}

test("[M12][normal] los valores por defecto producen una configuracion valida y reproducible", () => {
  const config = parseLoadConfig({});
  assert.deepEqual(config, { ...DEFAULTS });
  assert.ok(config.loadOperations >= 20 && config.baselineOperations >= 20 && config.concurrency > 1);
});

test("[M12][normal] las variables M12_* cambian solo lo indicado", () => {
  const config = parseLoadConfig({ M12_LOAD_OPERATIONS: "500", M12_CONCURRENCY: "2" });
  assert.equal(config.loadOperations, 500);
  assert.equal(config.concurrency, 2);
  assert.equal(config.baselineOperations, DEFAULTS.baselineOperations);
});

test("[M12][boundary] limites de configuracion", () => {
  assert.equal(parseLoadConfig({ M12_CONCURRENCY: "1" }).concurrency, 1);
  assert.equal(parseLoadConfig({ M12_CONCURRENCY: "64" }).concurrency, 64);
  for (const env of [{ M12_CONCURRENCY: "0" }, { M12_CONCURRENCY: "65" }, { M12_LOAD_OPERATIONS: "19" }, { M12_LOAD_OPERATIONS: "abc" },
    { M12_LOAD_OPERATIONS: "1.5" }, { M12_SEED: "-1" }, { M12_TARGET_DOCUMENTS: "100" }]) {
    assert.throws(() => parseLoadConfig(env), RangeError, JSON.stringify(env));
  }
});

test("[M12][normal] el fixture y el plan son deterministas y sinteticos", () => {
  const config = small();
  const a = makeSyntheticEvents(config);
  const b = makeSyntheticEvents(config);
  assert.deepEqual(a, b);
  assert.equal(a.length, 340);
  assert.ok(a.every((event) => event.source === "synthetic-load-m12" && event.device_id.startsWith("dev_load_")));
  assert.equal(new Set(a.map((event) => event.event_id)).size, a.length);
  assert.notDeepEqual(makeSyntheticEvents({ ...config, seed: config.seed + 1 }), a);
  const plan = buildSchedule(config, { count: 200, seedSalt: 1 });
  assert.deepEqual(plan, buildSchedule(config, { count: 200, seedSalt: 1 }));
  assert.notDeepEqual(plan, buildSchedule(config, { count: 200, seedSalt: 2 }));
});

test("[M12][normal] los eventos sinteticos cumplen el contrato de eventos de la aplicacion", () => {
  const config = small();
  for (const event of [...makeSyntheticEvents(config).slice(0, 50), makeIngestEvent(config, 1), makeIngestEvent(config, 999)]) {
    assert.doesNotThrow(() => normalizeEventDocument(event));
  }
  assert.notEqual(makeIngestEvent(config, 1).event_id, makeIngestEvent(config, 2).event_id);
});

test("[M12][boundary] el plan respeta el mix, pagina valida y secuencias de escritura unicas", () => {
  const config = small();
  const plan = buildSchedule(config, { count: 2000, seedSalt: 7, ingestOffset: 100 });
  const share = (name) => plan.filter((task) => task.workload === name).length / plan.length;
  assert.ok(Math.abs(share("page_read") - 0.6) < 0.05);
  assert.ok(Math.abs(share("point_read") - 0.25) < 0.05);
  assert.ok(Math.abs(share("ingest_write") - 0.15) < 0.05);
  assert.ok(plan.filter((t) => t.workload === "page_read").every((t) => config.pageDepths.includes(t.pageIndex)));
  const ingests = plan.filter((t) => t.workload === "ingest_write").map((t) => t.ingestSequence);
  assert.equal(new Set(ingests).size, ingests.length);
  assert.ok(Math.min(...ingests) > 100);
  const onlyReads = buildSchedule({ ...config, mix: { page_read: 1, point_read: 0, ingest_write: 0 } }, { count: 50, seedSalt: 3 });
  assert.ok(onlyReads.every((t) => t.workload === "page_read"));
});

test("[M12][declared failure] mix y profundidades imposibles se rechazan", () => {
  const config = small();
  assert.doesNotThrow(() => assertLoadConfig(config));
  for (const bad of [
    { ...config, mix: { page_read: 0, point_read: 0, ingest_write: 0 } },
    { ...config, mix: { page_read: -1, point_read: 1, ingest_write: 1 } },
    { ...config, mix: { page_read: 1.5, point_read: 1, ingest_write: 1 } },
    { ...config, pageDepths: [0, 1000] },
    { ...config, pageDepths: [1, 2] }
  ]) assert.throws(() => assertLoadConfig(bad), RangeError);
});

test("[M12][normal] p50, p95, tasa de errores y rendimiento salen de las muestras", () => {
  const samples = samplesFor("load", [10, 20, 30, 40, 50, 60, 70, 80, 90, 100], [10]);
  const summary = summarizePhase(samples, 500);
  const successes = [10, 20, 30, 40, 50, 60, 70, 80, 90];
  assert.equal(summary.overall.operations, 10);
  assert.equal(summary.overall.failed, 1);
  assert.equal(summary.overall.errorRate, 0.1);
  assert.deepEqual(summary.overall.errorTypes, { MongoNetworkError: 1 });
  assert.equal(summary.overall.latencyMs.p50, Number(percentile(successes, 0.5).toFixed(5)));
  assert.equal(summary.overall.latencyMs.p95, Number(percentile(successes, 0.95).toFixed(5)));
  assert.equal(summary.overall.throughputOpsPerSecond, 20);
  assert.equal(Object.keys(summary.byWorkload).length, 3);
  assert.equal(WORKLOADS.reduce((sum, name) => sum + summary.byWorkload[name].operations, 0), 10);
});

test("[M12][boundary] todo falla, sin muestras y una sola muestra", () => {
  const allFailed = summarizePhase(samplesFor("load", [5, 5, 5], [1, 2, 3]), 10);
  assert.equal(allFailed.overall.errorRate, 1);
  assert.equal(allFailed.overall.latencyMs, null);
  const empty = summarizePhase([], 10);
  assert.equal(empty.overall.errorRate, 0);
  assert.equal(empty.overall.latencyMs, null);
  const one = summarizePhase(samplesFor("load", [7]), 7);
  assert.deepEqual([one.overall.latencyMs.p50, one.overall.latencyMs.p95], [7, 7]);
  assert.deepEqual(compareToBaseline(empty, one).overall.p50ChangePercent, null);
});

test("[M12][normal] la comparacion contra la linea base mide el cambio relativo", () => {
  const baseline = summarizePhase(samplesFor("baseline", [10, 10, 10, 10]), 100);
  const load = summarizePhase(samplesFor("load", [20, 20, 20, 20], [4]), 100);
  const { overall } = compareToBaseline(baseline, load);
  assert.equal(overall.p50ChangePercent, 100);
  assert.equal(overall.errorRateDeltaPoints, 25);
  assert.equal(overall.throughputRatio, 1);
});

test("[M12][normal] un reporte coherente se acepta aunque la carga sea mas lenta que la linea base", () => {
  assert.deepEqual(validateLoadReport(exampleReport()), { valid: true, sampleCount: 16, timingThresholdEnforced: false });
});

test("[M12][declared failure] se rechazan reportes incompletos, manipulados o inseguros", () => {
  const corruptions = [
    (b) => b.samples.pop(),
    (b) => { b.samples[0].durationMs = NaN; },
    (b) => { b.samples[0].workload = "otra"; },
    (b) => { b.samples[2].sequence = 1; },
    (b) => { b.phases.load.summary.overall.errorRate = 0; },
    (b) => { b.phases.load.summary.overall.latencyMs.p95 = 1; },
    (b) => { b.comparison.overall.p50ChangePercent = 0; },
    (b) => { b.status = "failed"; },
    (b) => { b.fixture.applicationDataModified = true; },
    (b) => { b.fixture.isolated = false; },
    (b) => { b.fixture.cleanup.dropped = false; },
    (b) => { b.fixture.collectionName = "events"; },
    (b) => { b.account.privilegeLevel = "root"; },
    (b) => { b.workload.warmupOperationsIncludedInSamples = true; },
    (b) => { b.baseline.concurrency = 4; },
    (b) => { delete b.environment.cpuModel; },
    (b) => { b.samples.find((s) => !s.ok).errorType = "mensaje con espacios y secretos"; }
  ];
  for (const [index, corrupt] of corruptions.entries()) {
    const report = exampleReport();
    corrupt(report.benchmark);
    assert.throws(() => validateLoadReport(report), `corrupcion ${index} debio rechazarse`);
  }
});

test("[M12][declared failure] el reporte no puede incluir secretos ni cadenas de conexion", () => {
  // Valor aleatorio de la ejecucion: sin literal que parezca una credencial real.
  const secret = randomBytes(12).toString("hex");
  const withSecret = exampleReport();
  withSecret.benchmark.environment.platform = `linux ${secret}`;
  assert.throws(() => validateLoadReport(withSecret, { knownSecrets: [secret] }));
  const withUri = exampleReport();
  withUri.benchmark.environment.platform = "mongodb://usuario:clave@127.0.0.1:27017/cdrl";
  assert.throws(() => validateLoadReport(withUri));
  const withKey = exampleReport();
  withKey.benchmark.environment.password = "x";
  assert.throws(() => validateLoadReport(withKey));
  assert.throws(() => assertNoSecrets({ mongoUri: "x" }));
  assert.doesNotThrow(() => assertNoSecrets(exampleReport(), [secret, "corto"]));
});

test("[M12][declared failure] la carga no corre con cuentas root o admin", () => {
  assert.equal(assertNonAdminAccount({ user: "cdrl_app", rootUser: "cdrl_mongo", authSource: "cdrl" }), true);
  for (const input of [
    { user: "cdrl_mongo", rootUser: "cdrl_mongo", authSource: "cdrl" },
    { user: "root", authSource: "cdrl" },
    { user: "admin", authSource: "cdrl" },
    { user: "cdrl_admin", authSource: "cdrl" },
    { user: "cdrl_app", authSource: "admin" },
    { user: "", authSource: "cdrl" },
    { authSource: "cdrl" }
  ]) assert.throws(() => assertNonAdminAccount(input), JSON.stringify(input));
});

test("[M12][boundary] de los errores solo se conserva la clase, nunca el mensaje", () => {
  const error = new Error("mongodb://u:clave@host/db fallo");
  error.name = "MongoServerSelectionError";
  assert.equal(safeErrorType(error), "MongoServerSelectionError");
  assert.equal(safeErrorType({ name: "con espacios y mongodb://u:p@h" }), "Error");
  assert.equal(safeErrorType(null), "Error");
});

test("[M12][normal] la comparacion con una ejecucion previa exige el mismo fixture y mix", () => {
  const previous = exampleReport();
  const current = exampleReport().benchmark;
  const same = compareToPrevious(previous, current);
  assert.equal(same.available, true);
  assert.equal(same.comparison.overall.p50ChangePercent, 0);
  const other = exampleReport().benchmark;
  other.fixture.generatedDocumentsSha256 = "c".repeat(64);
  assert.equal(compareToPrevious(previous, other).available, false);
  const otherConcurrency = exampleReport().benchmark;
  otherConcurrency.workload.concurrency = 8;
  assert.equal(compareToPrevious(previous, otherConcurrency).available, false);
  assert.equal(compareToPrevious(null, current).available, false);
  assert.equal(compareToPrevious({ benchmark: { status: "failed" } }, current).available, false);
});
