import { Sandbox as E2BSandbox } from "@e2b/desktop";
import { App, Sailbox, type ExecProcess } from "@sailresearch/sdk";

function stats(values: number[]) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return { mean, min: Math.min(...values), max: Math.max(...values) };
}

function report(label: string, times: number[]) {
  const s = stats(times);
  console.log(
    `  ${label.padEnd(38)} avg: ${s.mean.toFixed(1)}ms  min: ${s.min.toFixed(1)}ms  max: ${s.max.toFixed(1)}ms`
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// --- Sail: persistent shell round-trip ---
async function sailShellRoundTrips(sailbox: Sailbox, n: number) {
  const proc: ExecProcess = await sailbox.exec("bash", { openStdin: true });
  let buf = "";
  const waiters: { marker: string; resolve: () => void }[] = [];
  const pump = (async () => {
    for await (const chunk of proc.stdout) {
      buf += chunk;
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (buf.includes(waiters[i].marker)) {
          waiters[i].resolve();
          waiters.splice(i, 1);
        }
      }
    }
  })();

  await sleep(500); // let bash start
  const times: number[] = [];
  for (let i = 0; i < n; i++) {
    const marker = `MARKER_${i}_${Math.random().toString(36).slice(2)}`;
    const seen = new Promise<void>((r) => waiters.push({ marker, resolve: r }));
    const start = performance.now();
    await proc.writeStdin(`echo ${marker}\n`);
    await seen;
    times.push(performance.now() - start);
  }
  proc.close();
  await proc.cancel({ force: true }).catch(() => {});
  await pump.catch(() => {});
  return times;
}

async function sailOneShotRuns(sailbox: Sailbox, n: number) {
  const times: number[] = [];
  for (let i = 0; i < n; i++) {
    const start = performance.now();
    const r = await sailbox.run("echo hello");
    if (r.exitCode !== 0) throw new Error(`exit ${r.exitCode}`);
    times.push(performance.now() - start);
  }
  return times;
}

async function sailWarmWrites(sailbox: Sailbox, n: number) {
  const times: number[] = [];
  for (let i = 0; i < n; i++) {
    const start = performance.now();
    await sailbox.fs.write("/tmp/warm.txt", `write ${i}\n`);
    times.push(performance.now() - start);
  }
  return times;
}

async function e2bWarmWrites(sandbox: E2BSandbox, n: number) {
  const times: number[] = [];
  for (let i = 0; i < n; i++) {
    const start = performance.now();
    await sandbox.files.write("warm.txt", `write ${i}\n`);
    times.push(performance.now() - start);
  }
  return times;
}

async function createE2BWithRetry(attempts = 3) {
  for (let i = 1; ; i++) {
    try {
      return await E2BSandbox.create({ timeoutMs: 120_000 });
    } catch (error) {
      if (i === attempts) throw error;
      console.log(`  (E2B create attempt ${i} failed, retrying)`);
      await sleep(2000);
    }
  }
}

async function main() {
  const app = await App.find("benchmark", { mintIfMissing: true });
  const sailbox = await Sailbox.create({ app, name: `improve-${Date.now()}` });
  let e2b: E2BSandbox | undefined;

  try {
    console.log("== 1. Warm small file writes (10x, same sandbox) ==");
    e2b = await createE2BWithRetry();
    report("Sail fs.write", await sailWarmWrites(sailbox, 10));
    report("E2B files.write", await e2bWarmWrites(e2b, 10));

    console.log("\n== 2. Command execution: one-shot vs persistent shell (10x) ==");
    report("Sail one-shot run()", await sailOneShotRuns(sailbox, 10));
    report("Sail persistent shell round-trip", await sailShellRoundTrips(sailbox, 10));

    console.log("\n== 3. Creation: cold vs from-checkpoint ==");
    const coldTimes: number[] = [];
    for (let i = 0; i < 3; i++) {
      const start = performance.now();
      const sb = await Sailbox.create({ app, name: `cold-${Date.now()}-${i}` });
      coldTimes.push(performance.now() - start);
      await sb.terminate();
    }
    report("Sail cold create", coldTimes);

    const checkpoint = await sailbox.checkpoint({ name: "benchmark-checkpoint" });
    const restoreTimes: number[] = [];
    for (let i = 0; i < 3; i++) {
      const start = performance.now();
      const sb = await Sailbox.fromCheckpoint({
        checkpointId: checkpoint.checkpointId,
        name: `restore-${Date.now()}-${i}`,
      });
      restoreTimes.push(performance.now() - start);
      await sb.terminate();
    }
    report("Sail create from checkpoint", restoreTimes);
  } finally {
    await sailbox.terminate().catch(() => {});
    await e2b?.kill().catch(() => {});
  }
}

await main();
