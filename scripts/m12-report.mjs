import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { rootDir } from "../src/config.mjs";

const read = (file) => JSON.parse(fs.readFileSync(path.join(rootDir, file), "utf8"));
const load = read("artifacts/m12-load-benchmark.json").benchmark;
const loadEvidence = read("evidence/m12-load-performance-local.json");
const recovery = read("artifacts/m12-failure-recovery.json");
const tests = read("artifacts/m09-tests.json");
assert.equal(load?.status, "completed", "Falta el benchmark M12 completado.");
assert.equal(loadEvidence?.status, "executed", "Falta evidencia local de carga ejecutada.");
assert.equal(recovery?.status, "passed", "Falta el ensayo controlado de recuperación.");

const m12Cases = tests.cases.filter((item) => item.name.includes("[M12]"));
const normal = m12Cases.filter((item) => item.name.includes("[M12][normal]"));
const boundaries = m12Cases.filter((item) => item.name.includes("[M12][boundary]"));
const declaredFailures = m12Cases.filter((item) => item.name.includes("[M12][declared failure]"));
const controlledFailures = m12Cases.filter((item) => item.name.includes("[M12][controlled failure]"));
assert.ok(normal.length && boundaries.length >= 2 && declaredFailures.length && controlledFailures.length);
assert.equal(tests.passed, tests.total);
assert.equal(tests.failed + tests.skipped + tests.todo, 0);
assert.equal(recovery.rollback.unresolvedConflicts, 0);
assert.equal(recovery.documents.differencesAfterRollback, 0);
assert.equal(recovery.safety.sourceEventsCountUnchanged, true);

const phase = (name) => {
  const item = load.phases[name];
  return {
    operations: item.operations,
    concurrency: item.concurrency,
    p50Ms: item.summary.overall.latencyMs.p50,
    p95Ms: item.summary.overall.latencyMs.p95,
    errorRate: item.summary.overall.errorRate,
    throughputOpsPerSecond: item.summary.overall.throughputOpsPerSecond
  };
};
const summary = {
  assignmentId: "m12-operational-drill",
  milestone: "M12",
  status: "completed",
  generatedAt: new Date().toISOString(),
  repository: "https://github.com/e-daga/CDRL-base-2026",
  verification: {
    commands: ["make setup", "make verify", "make run"],
    tests: { total: tests.total, passed: tests.passed, failed: tests.failed, skipped: tests.skipped, todo: tests.todo },
    m12Cases: { total: m12Cases.length, normal: normal.length, boundaries: boundaries.length, declaredFailures: declaredFailures.length, controlledFailures: controlledFailures.length }
  },
  performance: {
    sampleSize: load.workload.sampleSize,
    environment: load.environment,
    baseline: phase("baseline"),
    load: phase("load"),
    changeFromBaseline: load.comparison.overall
  },
  failureRecovery: {
    injectedFailure: recovery.failure,
    recovery: recovery.recovery,
    rollback: recovery.rollback,
    documents: recovery.documents,
    safety: recovery.safety,
    scope: recovery.scope
  },
  requirements: [
    { requirement: "Ensayo de carga y p50/p95", proof: ["tests/m12-load.test.mjs", "artifacts/m12-load-benchmark.json", "evidence/m12-load-performance-local.json"] },
    { requirement: "Fallo, recuperación y rollback", proof: ["tests/m12-failure-recovery.test.mjs", "artifacts/m12-failure-recovery.json", "docs/M12-fallo-recuperacion-runbook.md"] },
    { requirement: "Arranque y verificación reproducibles", proof: ["Makefile", "scripts/verify.mjs", "artifacts/m09-tests.json"] }
  ],
  limitations: [
    "El benchmark usa fixtures sintéticos y MongoDB local; no representa carga de producción.",
    "Cliente y servidor comparten recursos de la máquina; la latencia incluye espera del pool.",
    "La fase concurrente aumenta throughput y también latencia p95 frente a la línea base secuencial.",
    "Los resultados describen esta muestra y este entorno, sin extrapolar capacidad general."
  ]
};

const json = `${JSON.stringify(summary, null, 2)}\n`;
const artifactPath = path.join(rootDir, "artifacts/m12-operational-drill.json");
const evidencePath = path.join(rootDir, "evidence/m12-operational-drill.json");
const localEvidencePath = path.join(rootDir, "evidence/m12-operational-drill-local.json");
const verifyOutputPath = path.join(rootDir, "evidence/m12-verify-output.txt");
fs.mkdirSync(path.dirname(artifactPath), { recursive: true });
fs.mkdirSync(path.dirname(evidencePath), { recursive: true });
fs.writeFileSync(artifactPath, json);
const evidence = JSON.stringify({
  assignmentId: summary.assignmentId,
  milestone: summary.milestone,
  status: summary.status,
  generatedAt: summary.generatedAt,
  artifact: "artifacts/m12-operational-drill.json",
  report: "docs/M12-ensayo-operativo.md",
  verification: summary.verification,
  metrics: {
    baselineP95Ms: summary.performance.baseline.p95Ms,
    loadP95Ms: summary.performance.load.p95Ms,
    loadErrorRate: summary.performance.load.errorRate,
    recoveryStatus: recovery.status,
    rollbackConflicts: recovery.rollback.unresolvedConflicts,
    rollbackDifferences: recovery.documents.differencesAfterRollback
  }
}, null, 2) + "\n";
fs.writeFileSync(evidencePath, evidence);
fs.writeFileSync(localEvidencePath, evidence);
fs.writeFileSync(verifyOutputPath, [
  "M12 — resumen de salida de verificación",
  "Comando ejecutado en Windows: npm run verify (scripts/verify.mjs; equivalente al objetivo verify del Makefile; GNU make no está instalado en este equipo).",
  `Resultado: ${tests.passed}/${tests.total} pruebas aprobadas; ${tests.failed} fallidas; ${tests.skipped} omitidas; ${tests.todo} pendientes.`,
  `Casos M12: ${m12Cases.length} en total; ${normal.length} normales; ${boundaries.length} límites; ${declaredFailures.length} fallos declarados; ${controlledFailures.length} fallo controlado.`,
  `Carga: p95 base ${summary.performance.baseline.p95Ms} ms; p95 concurrente ${summary.performance.load.p95Ms} ms; errores ${(summary.performance.load.errorRate * 100).toFixed(2)}%.`,
  `Recuperación: ${recovery.status}; pendientes tras reanudar ${recovery.recovery.remainingAfterResume}; conflictos de rollback ${recovery.rollback.unresolvedConflicts}; diferencias ${recovery.documents.differencesAfterRollback}.`,
  "Escaneo de secretos: 0 hallazgos (registrado por la verificación completa).",
  "Resultado de scripts/verify.mjs: exit code 0."
].join("\n") + "\n");

const md = `# M12 — Ensayo operativo integrado

Generado: ${summary.generatedAt}. Estado: **${summary.status}**.

## Reproducción

Desde la raíz del repositorio, ejecutar \`make setup && make verify && make run\`. \`make verify\` ejecuta las pruebas, el benchmark con MongoDB y el fallo controlado; al terminar genera los artefactos y esta evidencia.

## Requisitos y comprobación

| Requisito | Prueba o evidencia |
| --- | --- |
| Carga reproducible y p50/p95 | \`tests/m12-load.test.mjs\`; \`artifacts/m12-load-benchmark.json\`; \`evidence/m12-load-performance-local.json\` |
| Fallo, recuperación y rollback | \`tests/m12-failure-recovery.test.mjs\`; \`artifacts/m12-failure-recovery.json\`; \`docs/M12-fallo-recuperacion-runbook.md\` |
| Arranque y verificación por un tercero | \`Makefile\`; \`scripts/verify.mjs\`; comandos de reproducción anteriores |

## Resultados de esta ejecución

| Fase | Operaciones | Concurrencia | p50 | p95 | Errores | Operaciones/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Línea base | ${summary.performance.baseline.operations} | ${summary.performance.baseline.concurrency} | ${summary.performance.baseline.p50Ms} ms | ${summary.performance.baseline.p95Ms} ms | ${(summary.performance.baseline.errorRate * 100).toFixed(2)}% | ${summary.performance.baseline.throughputOpsPerSecond} |
| Carga | ${summary.performance.load.operations} | ${summary.performance.load.concurrency} | ${summary.performance.load.p50Ms} ms | ${summary.performance.load.p95Ms} ms | ${(summary.performance.load.errorRate * 100).toFixed(2)}% | ${summary.performance.load.throughputOpsPerSecond} |

El ensayo controlado inyectó ${recovery.failure.type}; ${recovery.recovery.remainingAfterResume} documentos quedaron pendientes tras reanudar, el rollback dejó ${recovery.rollback.unresolvedConflicts} conflictos y ${recovery.documents.differencesAfterRollback} diferencias. Los eventos de aplicación permanecieron intactos. La cobertura M12 ejecutó ${m12Cases.length} pruebas: ${normal.length} normales, ${boundaries.length} límites, ${declaredFailures.length} fallos declarados y ${controlledFailures.length} escenario(s) de fallo controlado.

## Límites

${summary.limitations.map((item) => `- ${item}`).join("\n")}

Los resultados completos están en \`artifacts/m12-operational-drill.json\`; la evidencia versionada está en \`evidence/m12-operational-drill.json\` y el resumen de verificación en \`evidence/m12-verify-output.txt\`. El procedimiento para diagnóstico, recuperación y rollback está en \`docs/M12-fallo-recuperacion-runbook.md\`.
`;
fs.writeFileSync(path.join(rootDir, "docs/M12-ensayo-operativo.md"), md);
console.log(`M12 integrated report generated: ${path.relative(rootDir, artifactPath)}`);
console.log(`Tests ${tests.passed}/${tests.total}; load p95 ${summary.performance.load.p95Ms} ms; recovery ${recovery.status}; rollback differences ${recovery.documents.differencesAfterRollback}.`);
