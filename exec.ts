import { Sandbox as E2BSandbox } from "@e2b/desktop";
import { App, Sailbox } from "@sailresearch/sdk";

const RUN_COUNT = parseInt(process.env.EXEC_RUN_COUNT || "10");
const COMMAND = "echo hello";

function stats(values: number[]) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return {
    mean,
    min: Math.min(...values),
    max: Math.max(...values),
  };
}

function report(name: string, times: number[]) {
  const s = stats(times);
  console.log(
    `${name.padEnd(6)} avg: ${s.mean.toFixed(2)}ms  min: ${s.min.toFixed(2)}ms  max: ${s.max.toFixed(2)}ms  (${times.length} runs)`
  );
}

async function benchmarkE2B() {
  const sandbox = await E2BSandbox.create();
  try {
    await sandbox.commands.run(COMMAND); // warmup
    const times: number[] = [];
    for (let i = 0; i < RUN_COUNT; i++) {
      const start = performance.now();
      const result = await sandbox.commands.run(COMMAND);
      if (result.exitCode !== 0) throw new Error(`exit ${result.exitCode}`);
      times.push(performance.now() - start);
    }
    return times;
  } finally {
    await sandbox.kill();
  }
}

async function benchmarkSail() {
  const app = await App.find("benchmark", { mintIfMissing: true });
  const sailbox = await Sailbox.create({ app, name: `exec-benchmark-${Date.now()}` });
  try {
    await sailbox.run(COMMAND); // warmup
    const times: number[] = [];
    for (let i = 0; i < RUN_COUNT; i++) {
      const start = performance.now();
      const result = await sailbox.run(COMMAND);
      if (result.exitCode !== 0) throw new Error(`exit ${result.exitCode}`);
      times.push(performance.now() - start);
    }
    return times;
  } finally {
    await sailbox.terminate();
  }
}

console.log(`Command: \`${COMMAND}\`, ${RUN_COUNT} timed runs each (after 1 warmup)\n`);

const [e2b, sail] = await Promise.all([benchmarkE2B(), benchmarkSail()]);

report("E2B", e2b);
report("Sail", sail);
