import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { withClient } from "../src/db.mjs";
import { rootDir, envPath } from "../src/config.mjs";
import { scanSecrets } from "./scan-secrets.mjs";
import { buildM04Report } from "../src/m04-decision.mjs";
import { withMongo } from "../src/mongo.mjs";
import { collectM05 } from "../src/m05-report.mjs";
import { collectM06 } from "../src/m06-recovery.mjs";
import { collectM07 } from "../src/m07-experiment.mjs";
import { validateBenchmark } from "../src/m08-report.mjs";
import { collectM09 } from "../src/m09-report.mjs";

const write = (file, data) => fs.writeFileSync(path.join(rootDir, file), JSON.stringify(data, null, 2) + "\n");
const git = (...args) => execFileSync("git", args, { cwd: rootDir, encoding: "utf8" }).trim();
const run = (file, ...args) => {
  const result = spawnSync(process.execPath, [file, ...args], { cwd: rootDir, stdio: "inherit" });
  if (result.error || result.status !== 0) throw new Error(`Fallo ${file} (exit ${result.status ?? "no iniciado"}).`);
};
fs.mkdirSync(path.join(rootDir, "artifacts"), { recursive: true });
let stage = "required-files";
try {
  const required = [
    ".env.example", "Makefile", "docker-compose.yml", "package.json", "package-lock.json",
    "db/migrations/001_create_telemetry_contract.sql", "db/migrations/002_create_operational_model.sql",
    "db/migrations/003_create_roles_and_privileges.sql", "db/migrations/004_enforce_role_ownership.sql",
    "db/seed/001_synthetic_telemetry.sql", "db/seed/002_operational_model.sql",
    "tests/telemetry-contract.test.mjs", "tests/operational-model.test.mjs",
    "tests/roles-access.test.mjs", "tests/secret-rotation.test.mjs",
    "evidence/m01-data-contract.json", "evidence/m02-relational-model.json", "evidence/m03-roles-secrets.json",
    "docs/ADR-003-roles-y-secretos.md", "docs/M03-rotacion-secretos.md", ".github/workflows/cdrl-feedback.yml",
    "docs/ADR-004-decision-nosql.md", "docs/M04-carga-y-consultas.md", "docs/m04-nosql-matrix.json",
    "evidence/m04-nosql-decision.json", "tests/nosql-decision.test.mjs", "tests/m04-integration.test.mjs",
    "scripts/compare-nosql.mjs", "mongo/init.js", "mongo/seed.js",
    "src/mongo.mjs", "src/m05-report.mjs", "tests/mongo-validation.test.mjs",
    "tests/m05-crud-consultas.test.mjs", "tests/m05-integration.test.mjs",
    "docs/ADR-005-almacen-documental.md", "evidence/m05-document-store.json",
    "src/m06-recovery.mjs", "tests/m06-recovery.test.mjs",
    "tests/m06-evolucion-documental.test.mjs", "tests/m06-auditoria.test.mjs",
    "tests/m06-audit-safety.test.mjs", "docs/ADR-006-evolucion-auditoria-recuperacion.md",
    "evidence/m06-evolution-audit-recovery.json",
    "docs/ADR-007-evolucion-compatible.md", "evidence/m07-compatible-evolution.json",
    "src/m07-experiment.mjs", "scripts/event-migration.mjs", "scripts/migrate-events-v1.mjs",
    "tests/m07-compatibilidad.test.mjs", "tests/m07-migracion.test.mjs", "tests/m07-integration.test.mjs",
    "tests/m08-paginacion.test.mjs", "tests/m08-integration.test.mjs", "tests/fixtures/m08/events-pages.json",
    "scripts/benchmark-paging.mjs", "src/m08-report.mjs", "docs/ADR-008-paginacion-rendimiento.md",
    "evidence/m08-pagination-performance.json",
    "src/mongo-accounts.mjs", "src/m09-report.mjs", "src/m09-remediation.mjs", "scripts/m09-demo.mjs",
    "tests/m09-permisos-mongo.test.mjs", "tests/m09-integration.test.mjs", "mongo/m09-permission-remediation.js",
    "docs/ADR-009-seguridad-nosql-auditoria.md", "evidence/m09-nosql-security-audit.json",
    "src/m12-load.mjs", "scripts/benchmark-load.mjs", "scripts/m12-failure-demo.mjs",
    "src/m12-failure-recovery.mjs", "tests/m12-load.test.mjs", "tests/m12-failure-recovery.test.mjs",
    "docs/M12-carga-rendimiento.md", "docs/M12-fallo-recuperacion-runbook.md",
    "docs/M12-ensayo-operativo.md", "scripts/m12-report.mjs", "evidence/m12-load-performance.json"
  ];
  for (const file of required) assert.ok(fs.existsSync(path.join(rootDir, file)), `Falta ${file}`);
  const evidence = JSON.parse(fs.readFileSync(path.join(rootDir, "evidence/m03-roles-secrets.json"), "utf8"));
  assert.equal(evidence.assignmentId, "m03-roles-secrets");
  assert.equal(evidence.tag, "week-03-final");
  assert.equal(evidence.results.machineReadableArtifact, "artifacts/m03-verify.json");
  const evidence04 = JSON.parse(fs.readFileSync(path.join(rootDir, "evidence/m04-nosql-decision.json"), "utf8"));
  assert.equal(evidence04.assignmentId, "m04-nosql-decision");
  assert.equal(evidence04.tag, "week-04-final");
  const evidence05 = JSON.parse(fs.readFileSync(path.join(rootDir, "evidence/m05-document-store.json"), "utf8"));
  assert.equal(evidence05.assignmentId, "m05-document-store");
  assert.equal(evidence05.tag, "week-05-final");
  const evidence06 = JSON.parse(fs.readFileSync(path.join(rootDir, "evidence/m06-evolution-audit-recovery.json"), "utf8"));
  assert.equal(evidence06.assignmentId, "m06-evolution-audit-recovery");
  assert.equal(evidence06.tag, "week-06-final");
  const evidence07 = JSON.parse(fs.readFileSync(path.join(rootDir, "evidence/m07-compatible-evolution.json"), "utf8"));
  assert.equal(evidence07.assignmentId, "m07-compatible-evolution");
  assert.equal(evidence07.tag, "week-08-final");
  const evidence08 = JSON.parse(fs.readFileSync(path.join(rootDir, "evidence/m08-pagination-performance.json"), "utf8"));
  assert.equal(evidence08.assignmentId, "m08-pagination-performance");
  assert.equal(evidence08.tag, "week-09-final");
  const evidence09 = JSON.parse(fs.readFileSync(path.join(rootDir, "evidence/m09-nosql-security-audit.json"), "utf8"));
  assert.equal(evidence09.assignmentId, "m09-nosql-security-audit");
  assert.equal(evidence09.tag, "week-10-final-v2");

  stage = "setup";
  run("scripts/setup.mjs");
  if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

  stage = "tests";
  const testReportPath = path.join(rootDir, "artifacts/m09-tests.json");
  if (fs.existsSync(testReportPath)) fs.unlinkSync(testReportPath);
  run("scripts/test.mjs", "--report");
  const tests = JSON.parse(fs.readFileSync(testReportPath, "utf8"));
  assert.ok(tests.total > 0 && tests.passed === tests.total, "Todas las pruebas deben pasar.");
  assert.equal(tests.failed + tests.skipped + tests.todo, 0, "No se admiten pruebas fallidas, omitidas ni pendientes.");
  const m09Files = ["tests/m09-permisos-mongo.test.mjs", "tests/m09-integration.test.mjs"];
  for (const file of m09Files) assert.ok(tests.cases.some((item) => item.file === file), `Suite sin ejecutar: ${file}`);
  const m09 = tests.cases.filter((item) => m09Files.includes(item.file));
  assert.ok(m09.some((item) => item.name.includes("[normal]")));
  assert.ok(m09.filter((item) => item.name.includes("[boundary]")).length >= 2);
  assert.ok(m09.some((item) => item.name.includes("[declared failure]")));
  assert.ok(m09.some((item) => item.name.includes("[remediation]")));
  const m12Files = ["tests/m12-load.test.mjs", "tests/m12-failure-recovery.test.mjs"];
  for (const file of m12Files) assert.ok(tests.cases.some((item) => item.file === file), `Suite M12 sin ejecutar: ${file}`);
  const m12 = tests.cases.filter((item) => m12Files.includes(item.file));
  assert.ok(m12.some((item) => item.name.includes("[M12][normal]")));
  assert.ok(m12.filter((item) => item.name.includes("[M12][boundary]")).length >= 2);
  assert.ok(m12.some((item) => item.name.includes("[M12][declared failure]")));
  assert.ok(m12.some((item) => item.name.includes("[M12][controlled failure]")));
  stage = "m09-security";
  const securityAudit = await collectM09();
  write("artifacts/m09-security.json", securityAudit);
  const m08Files = ["tests/m08-paginacion.test.mjs", "tests/m08-integration.test.mjs"];
  for (const file of m08Files) assert.ok(tests.cases.some((item) => item.file === file), `Suite sin ejecutar: ${file}`);
  const m08 = tests.cases.filter((item) => m08Files.includes(item.file));
  assert.ok(m08.some((item) => item.name.includes("[normal]")));
  assert.ok(m08.filter((item) => item.name.includes("[boundary]")).length >= 2);
  assert.ok(m08.some((item) => item.name.includes("[declared failure]")));
  stage = "m08-benchmark";
  run("scripts/benchmark-paging.mjs");
  const pagingBenchmark = JSON.parse(fs.readFileSync(path.join(rootDir, "artifacts/m08-benchmark.json"), "utf8"));
  const benchmarkValidation = validateBenchmark(pagingBenchmark);
  for (const file of ["telemetry-contract", "operational-model", "roles-access", "secret-rotation", "nosql-decision", "m04-integration", "mongo-validation", "m05-crud-consultas", "m05-integration"]) {
    assert.ok(tests.cases.some((item) => item.file === `tests/${file}.test.mjs`), `Suite sin ejecutar: ${file}`);
  }
  const m03 = tests.cases.filter((item) => item.name.startsWith("[M03]"));
  const m07Files = ["m07-compatibilidad", "m07-migracion", "m07-integration"].map((name) => `tests/${name}.test.mjs`);
  for (const file of m07Files) assert.ok(tests.cases.some((item) => item.file === file), "Suite sin ejecutar: " + file);
  const m07 = tests.cases.filter((item) => m07Files.includes(item.file));
  assert.ok(m07.some((item) => item.name.includes("[normal]")));
  assert.ok(m07.filter((item) => item.name.includes("[boundary]")).length >= 2);
  assert.ok(m07.some((item) => item.name.includes("[declared failure]")));
  stage = "m07-compatible-evolution";
  const compatibleEvolution = await withMongo(collectM07);
  write("artifacts/m07-migration.json", compatibleEvolution);
  for (const name of ["m06-evolucion-documental", "m06-auditoria", "m06-recovery", "m06-audit-safety"]) {
    assert.ok(tests.cases.some((item) => item.file === `tests/${name}.test.mjs`), "Suite M06 sin ejecutar: " + name);
  }
  const m06 = tests.cases.filter((item) => item.name.startsWith("[M06]"));
  assert.ok(m06.some((item) => item.name.includes("[normal]")));
  assert.ok(m06.filter((item) => item.name.includes("[boundary]")).length >= 2);
  assert.ok(m06.some((item) => item.name.includes("[declared failure]")));
  stage = "m06-recovery";
  const evolutionAuditRecovery = await withMongo((db) => collectM06(db, async (backup) => {
    write("artifacts/m06-fixture-backup.json", backup);
    return JSON.parse(fs.readFileSync(path.join(rootDir, "artifacts/m06-fixture-backup.json"), "utf8"));
  }));
  write("artifacts/m06-recovery.json", evolutionAuditRecovery);
  const denied = m03.filter((item) => item.name.includes("[denied]"));
  const boundaries = m03.filter((item) => item.name.includes("[boundary]"));
  assert.ok(denied.length >= 3, "Se requieren al menos tres rechazos reales.");
  assert.ok(boundaries.length >= 2, "Se requieren dos limites M03.");
  assert.ok(m03.some((item) => item.name.includes("[normal]")));
  assert.ok(m03.some((item) => item.name.includes("[declared failure]")));
  assert.ok(m03.some((item) => item.name.includes("[rotation]")));
  const m04 = tests.cases.filter((item) => item.name.startsWith("[M04]"));
  assert.ok(m04.length >= 6 && m04.some((item) => item.name.includes("[normal]")));
  assert.ok(m04.filter((item) => item.name.includes("[boundary]")).length >= 2);
  assert.ok(m04.some((item) => item.name.includes("[declared failure]")));
  const m05 = tests.cases.filter((item) => ["tests/mongo-validation.test.mjs", "tests/m05-crud-consultas.test.mjs", "tests/m05-integration.test.mjs"].includes(item.file));
  assert.ok(m05.some((item) => item.name.includes("[normal]")));
  assert.ok(m05.filter((item) => item.name.includes("[boundary]")).length >= 2);
  assert.ok(m05.some((item) => item.name.includes("[declared failure]")));
  stage = "m05-document-store";
  const documentStore = await withMongo(collectM05);
  write("artifacts/m05-queries.json", documentStore);

  stage = "m04-decision";
  const matrix = JSON.parse(fs.readFileSync(path.join(rootDir, "docs/m04-nosql-matrix.json"), "utf8"));
  const decision = buildM04Report(matrix);
  assert.equal(decision.decision.status, "conditional", "Resolver y documentar empates antes de entregar.");
  assert.equal(evidence04.selection.type, decision.decision.selected.tipo, "El ADR/evidencia debe coincidir con la matriz.");
  const adr = fs.readFileSync(path.join(rootDir, "docs/ADR-004-decision-nosql.md"), "utf8");
  assert.ok(adr.includes(decision.decision.selected.nombre));
  for (const section of ["Consultas", "Escala", "Consistencia", "Costo", "Fallos", "Alternativa descartada"]) {
    assert.ok(adr.includes(section), `El ADR requiere ${section}.`);
  }
  write("artifacts/m04-comparison.json", decision);

  stage = "secrets";
  const secrets = scanSecrets();

  stage = "database";
  const database = await withClient(async (client) => {
    const { rows: [counts] } = await client.query(`SELECT
      (SELECT count(*)::int FROM devices) AS devices,
      (SELECT count(*)::int FROM telemetry_events) AS telemetry_events,
      (SELECT count(*)::int FROM device_status) AS device_status,
      (SELECT count(*)::int FROM telemetry_alerts) AS telemetry_alerts,
      (SELECT count(*)::int FROM schema_migrations) AS migrations`);
    const { rows: migrations } = await client.query("SELECT version, checksum FROM schema_migrations ORDER BY version");
    const { rows: owners } = await client.query(`
      SELECT tablename, tableowner FROM pg_tables
      WHERE schemaname = 'public' ORDER BY tablename
    `);
    assert.ok(counts.devices >= 2 && counts.telemetry_events >= 3 && counts.device_status >= 2 && counts.telemetry_alerts >= 1);
    assert.ok(counts.migrations >= 4);
    assert.ok(owners.every((table) => table.tableowner === "role_migrator"), "El migrador debe ser propietario.");
    return { engine: "PostgreSQL", counts, migrations, owners };
  }, "migrator");

  stage = "m12-operational-drill";
  run("scripts/benchmark-load.mjs");
  run("scripts/m12-failure-demo.mjs");
  run("scripts/m12-report.mjs");

  const base = {
    status: "passed", generatedAt: new Date().toISOString(),
    git: { commitSha: git("rev-parse", "HEAD"), workingTreeStatus: git("status", "--short") },
    commands: ["make setup", "make verify", "make run"],
    database
  };
  const artifact = {
    assignmentId: "m03-roles-secrets", ...base, tests,
    accessControl: {
      serviceRoles: ["migrator", "writer", "reader", "operator"],
      separateLogins: true, nonAdminServiceAccounts: true,
      negativeTests: denied.length, expectedDenialSqlState: "42501",
      boundaryTests: boundaries.length, credentialRotationTested: true
    },
    secrets,
    environment: {
      mode: process.env.CDRL_DATABASE_MODE || "local",
      awsValidated: false,
      note: "Docker Compose es el entorno validado. AWS requiere un Learner Lab habilitado y autorizacion del entorno."
    }
  };
  write("artifacts/m03-verify.json", artifact);
  write("artifacts/m01-verify.json", { assignmentId: "m01-data-contract", ...base, tests: tests.cases.filter((item) => item.file === "tests/telemetry-contract.test.mjs") });
  write("artifacts/m02-verify.json", { assignmentId: "m02-relational-model", ...base, tests: tests.cases.filter((item) => item.file === "tests/operational-model.test.mjs") });
  write("evidence/m03-roles-secrets-local.json", { ...evidence, status: "passed", commitSha: base.git.commitSha, generatedAt: base.generatedAt, verification: artifact });
  const artifact04 = { ...decision, ...base, tests, m04Tests: m04.length, secrets, environment: artifact.environment };
  write("artifacts/m04-verify.json", artifact04);
  write("evidence/m04-nosql-decision-local.json", { ...evidence04, status: "passed", commitSha: base.git.commitSha, generatedAt: base.generatedAt, verification: artifact04 });
  const artifact05 = { assignmentId: "m05-document-store", ...base, documentStore, tests, m05Tests: m05.length, secrets, environment: artifact.environment };
  write("artifacts/m05-verify.json", artifact05);
  write("evidence/m05-document-store-local.json", { ...evidence05, status: "passed", commitSha: base.git.commitSha, generatedAt: base.generatedAt, verification: artifact05 });
  console.log(`M05 PASSED: ${m05.length} pruebas M05; ${tests.passed} totales; cinco consultas con indices ejecutados sin hint.`);
  console.log("Evidencia M05: evidence/m05-document-store-local.json");
  const artifact06 = { assignmentId: evidence06.assignmentId, ...base, tests, m06Tests: m06.length, evolutionAuditRecovery, secrets, environment: artifact.environment };
  write("artifacts/m06-verify.json", artifact06);
  write("evidence/m06-evolution-audit-recovery-local.json", { ...evidence06, status: "passed", commitSha: base.git.commitSha, verification: artifact06 });
  console.log(`M06 PASSED: ${m06.length} pruebas M06; ${tests.passed} totales; recuperado 1/1 fixture sin diferencias.`);
  const artifact07 = { assignmentId: evidence07.assignmentId, ...base, tests, m07Tests: m07.length, compatibleEvolution, secrets, environment: artifact.environment };
  write("artifacts/m07-verify.json", artifact07);
  write("evidence/m07-compatible-evolution-local.json", { ...evidence07, status: "passed", commitSha: base.git.commitSha, verification: artifact07 });
  console.log(`M07 PASSED: ${m07.length} pruebas M07; ${tests.passed} totales; 4 documentos migrados y rollback exacto.`);
  const artifact08 = { assignmentId: evidence08.assignmentId, ...base, tests, m08Tests: m08.length, pagingBenchmark, benchmarkValidation, secrets, environment: artifact.environment };
  write("artifacts/m08-verify.json", artifact08);
  write("evidence/m08-pagination-performance-local.json", { ...evidence08, status: "passed", commitSha: base.git.commitSha, verification: artifact08 });
  console.log(`M08 PASSED: ${m08.length} pruebas M08; ${tests.passed} totales; ${benchmarkValidation.sampleCount} mediciones reales, sin umbral obligatorio de velocidad.`);
  console.log("Evidencia M08: evidence/m08-pagination-performance-local.json");
  const artifact09 = { assignmentId: evidence09.assignmentId, ...base, tests, m09Tests: m09.length, securityAudit, secrets, environment: artifact.environment };
  write("artifacts/m09-verify.json", artifact09);
  write("evidence/m09-nosql-security-audit-local.json", { ...evidence09, status: "passed", commitSha: base.git.commitSha, verification: artifact09 });
  console.log(`M09 PASSED: ${m09.length} pruebas M09; ${tests.passed} totales; permisos, auditoria y remediacion ejecutados.`);
  console.log("Evidencia M09: evidence/m09-nosql-security-audit-local.json");
  console.log(`M03 PASSED: ${tests.passed} pruebas, ${denied.length} accesos denegados, ${secrets.findings.length} secretos detectados.`);
  console.log(`SHA verificado: ${base.git.commitSha}`);
  console.log("Artefacto: artifacts/m03-verify.json");
  console.log("Evidencia ejecutada: evidence/m03-roles-secrets-local.json");
  console.log(`M04 PASSED: ${m04.length} pruebas M04; ${tests.passed} totales; seleccionado ${decision.decision.selected.nombre} (condicional).`);
  console.log("M04 no ejecuta benchmarks NoSQL: valida matriz, calculos, hipotesis y sensibilidad.");
  console.log("Evidencia M04: evidence/m04-nosql-decision-local.json");
} catch (error) {
  const failure = { assignmentId: "m03-roles-secrets", status: "failed", generatedAt: new Date().toISOString(), stage, error: error.message };
  write("artifacts/m03-verify.json", failure);
  write("evidence/m03-roles-secrets-local.json", failure);
  write("artifacts/m04-verify.json", { ...failure, assignmentId: "m04-nosql-decision" });
  write("artifacts/m04-comparison.json", { ...failure, assignmentId: "m04-nosql-decision" });
  write("evidence/m04-nosql-decision-local.json", { ...failure, assignmentId: "m04-nosql-decision" });
  for (const file of ["artifacts/m05-verify.json", "artifacts/m05-queries.json", "evidence/m05-document-store-local.json"]) {
    write(file, { ...failure, assignmentId: "m05-document-store" });
  }
  console.error(`M03 FAILED (${stage}): ${error.message}`);
  for (const file of ["artifacts/m06-verify.json", "artifacts/m06-recovery.json", "evidence/m06-evolution-audit-recovery-local.json"]) {
    write(file, { ...failure, assignmentId: "m06-evolution-audit-recovery" });
  }
  process.exitCode = 1;
  for (const file of ["artifacts/m07-verify.json", "artifacts/m07-migration.json", "evidence/m07-compatible-evolution-local.json"]) {
    write(file, { ...failure, assignmentId: "m07-compatible-evolution" });
  }
  for (const file of ["artifacts/m08-verify.json", "artifacts/m08-benchmark.json", "evidence/m08-pagination-performance-local.json"]) {
    write(file, { ...failure, assignmentId: "m08-pagination-performance" });
  }
  for (const file of ["artifacts/m09-verify.json", "artifacts/m09-security.json", "evidence/m09-nosql-security-audit-local.json"]) {
    write(file, { assignmentId: "m09-nosql-security-audit", status: "failed", generatedAt: failure.generatedAt, stage, error: "Verificacion incompleta; revisar log sanitizado. No reutilizar evidencia anterior." });
  }
  const m12Failure = { assignmentId: "m12-operational-drill", milestone: "M12", status: "failed", generatedAt: failure.generatedAt, failedStage: stage, error: "Verificacion incompleta; no reutilizar resultados M12 anteriores." };
  write("artifacts/m12-operational-drill.json", m12Failure);
  write("evidence/m12-operational-drill.json", m12Failure);
  write("evidence/m12-operational-drill-local.json", m12Failure);
}
