import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { rootDir } from "../src/config.mjs";
import { withMongo } from "../src/mongo.mjs";
import { failureRecoveryExperiment } from "../src/m12-failure-recovery.mjs";

execFileSync(process.execPath, ["scripts/mongo.mjs", "up"], { cwd: rootDir, stdio: "inherit" });
const report = await withMongo(failureRecoveryExperiment);
const file = new URL("../artifacts/m12-failure-recovery.json", import.meta.url);
fs.mkdirSync(new URL("../artifacts/", import.meta.url), { recursive: true });
fs.writeFileSync(file, JSON.stringify(report, null, 2) + "\n");
console.log("M12: interrupcion inyectada, reanudacion y rollback exacto en fixtures aislados.");
console.log(JSON.stringify(report, null, 2));
