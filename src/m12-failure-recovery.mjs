import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { digest } from "./m06-recovery.mjs";
import { migrateEventsV1, rollbackEventMigration } from "../scripts/event-migration.mjs";

const SOURCE = "synthetic-m12";
const SCOPE = { source: SOURCE };

function fixtureEvents() {
  return [
    {
      event_id: "d1200000-0001-4000-8000-000000000001",
      device_id: "dev_m12_failure", event_type: "temperature_c",
      observed_at: new Date("2026-10-12T08:00:00Z"),
      ingested_at: new Date("2026-10-12T08:00:02Z"),
      metric_value: 21.5, unit: "C", severity: "info",
      source: SOURCE, payload: {}
    },
    {
      event_id: "d1200000-0002-4000-8000-000000000002",
      device_id: "dev_m12_failure", event_type: "humidity_pct",
      observed_at: new Date("2026-10-12T09:00:00Z"),
      ingested_at: new Date("2026-10-12T09:00:02Z"),
      metric_value: 55, unit: "%", severity: "info",
      source: SOURCE, payload: {}
    },
    {
      event_id: "d1200000-0003-4000-8000-000000000003",
      schema_version: 2, firmware_version: "1.4.0",
      device_id: "dev_m12_failure", event_type: "temperature_c",
      observed_at: new Date("2026-10-13T08:00:00Z"),
      ingested_at: new Date("2026-10-13T08:00:02Z"),
      metric_value: 22, unit: "C", severity: "info",
      source: SOURCE, payload: {}
    }
  ];
}

export async function failureRecoveryExperiment(db) {
  const suffix = randomUUID().replaceAll("-", "");
  const collection = `m12_failure_fixture_${suffix}`;
  const journalCollection = `m12_failure_journal_${suffix}`;
  const owned = [];
  const sourceCountBefore = await db.collection("events").countDocuments();

  try {
    const source = await db.listCollections({ name: "events" }).next();
    assert.ok(source?.options?.validator, "Falta el contrato de events.");
    assert.equal(await db.listCollections({ name: collection }).hasNext(), false);
    assert.equal(await db.listCollections({ name: journalCollection }).hasNext(), false);

    await db.createCollection(collection, {
      validator: source.options.validator,
      validationLevel: "strict",
      validationAction: "error"
    });
    owned.push(collection);
    await db.createCollection(journalCollection);
    owned.push(journalCollection);

    const events = db.collection(collection);
    await events.createIndex({ event_id: 1 }, { unique: true });
    const original = fixtureEvents();
    await events.insertMany(original);
    const originalById = new Map((await events.find({}).toArray()).map((doc) => [doc.event_id, doc]));
    const originalHash = digest([...originalById.values()].sort((a, b) => a.event_id.localeCompare(b.event_id)));
    const runId = randomUUID();
    let updateCalls = 0;
    let faultInjected = false;
    const faultEvents = new Proxy(events, {
      get(target, key) {
        if (key === "updateOne") {
          return async (...args) => {
            updateCalls += 1;
            if (updateCalls === 2) {
              faultInjected = true;
              const error = new Error("controlled interruption");
              error.code = "ECONNRESET";
              throw error;
            }
            return target.updateOne(...args);
          };
        }
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
    const faultDb = {
      collection(name) {
        return name === collection ? faultEvents : db.collection(name);
      }
    };
    const options = { collection, journalCollection, runId, batchSize: 2 };

    await assert.rejects(
      migrateEventsV1(faultDb, SCOPE, options),
      (error) => error.code === "ECONNRESET"
    );
    assert.equal(faultInjected, true);
    assert.equal(updateCalls, 2);

    const journal = db.collection(journalCollection);
    const appliedAtFailure = await journal.countDocuments({
      type: "document", migration_id: runId, status: "applied"
    });
    const pendingAtFailure = await journal.countDocuments({
      type: "document", migration_id: runId, status: "pending"
    });
    assert.equal(appliedAtFailure, 1);
    assert.equal(pendingAtFailure, 1);
    assert.equal(await events.countDocuments({ schema_version: { $exists: false } }), 1);

    const resumed = await migrateEventsV1(db, SCOPE, options);
    assert.equal(resumed.remaining, 0);
    assert.equal(await events.countDocuments({ schema_version: 2 }), 3);
    const replay = await migrateEventsV1(db, SCOPE, options);
    assert.equal(replay.changed, 0);
    assert.equal(replay.remaining, 0);

    const nativeV2 = originalById.get("d1200000-0003-4000-8000-000000000003");
    const nativeAfterMigration = await events.findOne({ event_id: nativeV2.event_id });
    assert.deepEqual(nativeAfterMigration, nativeV2);

    const rollback = await rollbackEventMigration(db, runId, { journalCollection, batchSize: 2 });
    assert.equal(rollback.reverted, 2);
    assert.equal(rollback.unresolved_conflicts, 0);
    const restored = await events.find({}).toArray();
    const restoredHash = digest(restored.sort((a, b) => a.event_id.localeCompare(b.event_id)));
    assert.equal(restoredHash, originalHash);
    assert.deepEqual(
      restored.sort((a, b) => a.event_id.localeCompare(b.event_id)),
      [...originalById.values()].sort((a, b) => a.event_id.localeCompare(b.event_id))
    );
    const rollbackReplay = await rollbackEventMigration(db, runId, { journalCollection, batchSize: 2 });
    assert.equal(rollbackReplay.reverted, 0);

    const sourceCountAfter = await db.collection("events").countDocuments();
    assert.equal(sourceCountAfter, sourceCountBefore);
    return {
      status: "passed",
      collection,
      journalCollection,
      failure: { type: "injected transient write interruption", successfulWritesBeforeFailure: 1 },
      recovery: { appliedAtFailure, pendingAtFailure, remainingAfterResume: resumed.remaining, replayChanged: replay.changed },
      rollback: { reverted: rollback.reverted, unresolvedConflicts: rollback.unresolved_conflicts, replayReverted: rollbackReplay.reverted },
      documents: { total: original.length, nativeV2Preserved: true, differencesAfterRollback: 0 },
      hashes: { before: originalHash, afterRollback: restoredHash },
      safety: {
        sourceEventsCountUnchanged: sourceCountAfter === sourceCountBefore,
        onlyOwnedFixtureCollectionsAreDropped: true,
        reportStoresSensitiveData: false
      },
      scope: "Synthetic isolated fixture; no application events changed."
    };
  } finally {
    for (const name of owned.reverse()) await db.collection(name).drop();
  }
}
