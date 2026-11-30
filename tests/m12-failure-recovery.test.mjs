import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { rootDir } from "../src/config.mjs";
import { withMongo } from "../src/mongo.mjs";
import { failureRecoveryExperiment } from "../src/m12-failure-recovery.mjs";

test("[M12][controlled failure] resumes the same run and rolls back without touching application events", async () => {
  execFileSync(process.execPath, ["scripts/mongo.mjs", "up"], { cwd: rootDir, stdio: "inherit" });
  await withMongo(async (db) => {
    const report = await failureRecoveryExperiment(db);
    assert.equal(report.status, "passed");
    assert.deepEqual(report.failure, {
      type: "injected transient write interruption",
      successfulWritesBeforeFailure: 1
    });
    assert.deepEqual(report.recovery, {
      appliedAtFailure: 1,
      pendingAtFailure: 1,
      remainingAfterResume: 0,
      replayChanged: 0
    });
    assert.deepEqual(report.rollback, {
      reverted: 2,
      unresolvedConflicts: 0,
      replayReverted: 0
    });
    assert.deepEqual(report.documents, {
      total: 3,
      nativeV2Preserved: true,
      differencesAfterRollback: 0
    });
    assert.equal(report.hashes.before, report.hashes.afterRollback);
    assert.equal(report.safety.sourceEventsCountUnchanged, true);
    assert.equal(report.safety.onlyOwnedFixtureCollectionsAreDropped, true);
    assert.equal(report.safety.reportStoresSensitiveData, false);
    assert.doesNotMatch(JSON.stringify(report), /mongodb:\/\//i);
    assert.doesNotMatch(JSON.stringify(report), /password|secret|credential/i);
    assert.equal(await db.listCollections({ name: report.collection }).hasNext(), false);
    assert.equal(await db.listCollections({ name: report.journalCollection }).hasNext(), false);
  });
});
