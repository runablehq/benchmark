import { App, Sailbox } from "@sailresearch/sdk";

function stats(values: number[]) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return { mean, min: Math.min(...values), max: Math.max(...values) };
}

function report(label: string, times: number[]) {
  const s = stats(times);
  console.log(
    `  ${label.padEnd(44)} avg: ${s.mean.toFixed(1)}ms  min: ${s.min.toFixed(1)}ms  max: ${s.max.toFixed(1)}ms`
  );
}

const app = await App.find("benchmark", { mintIfMissing: true });
const sailbox = await Sailbox.create({ app, name: `write-strategy-${Date.now()}` });

try {
  const payload = "hello sail file write\n";
  const b64 = Buffer.from(payload).toString("base64");

  // A. fs.write single file
  const fsTimes: number[] = [];
  for (let i = 0; i < 10; i++) {
    const start = performance.now();
    await sailbox.fs.write(`/tmp/a${i}.txt`, payload);
    fsTimes.push(performance.now() - start);
  }
  report("fs.write x1 file", fsTimes);

  // B. one-shot exec write via base64
  const execTimes: number[] = [];
  for (let i = 0; i < 10; i++) {
    const start = performance.now();
    const r = await sailbox.run(`echo ${b64} | base64 -d > /tmp/b${i}.txt`);
    if (r.exitCode !== 0) throw new Error("exec write failed");
    execTimes.push(performance.now() - start);
  }
  report("run() base64 write x1 file", execTimes);

  // C. batch: 5 files in one exec call
  const batchTimes: number[] = [];
  for (let i = 0; i < 10; i++) {
    const cmd = Array.from(
      { length: 5 },
      (_, j) => `echo ${b64} | base64 -d > /tmp/c${i}_${j}.txt`
    ).join(" && ");
    const start = performance.now();
    const r = await sailbox.run(cmd);
    if (r.exitCode !== 0) throw new Error("batch write failed");
    batchTimes.push(performance.now() - start);
  }
  report("run() base64 write x5 files (one call)", batchTimes);

  // D. 5 files via 5 fs.write calls
  const fs5Times: number[] = [];
  for (let i = 0; i < 10; i++) {
    const start = performance.now();
    for (let j = 0; j < 5; j++) {
      await sailbox.fs.write(`/tmp/d${i}_${j}.txt`, payload);
    }
    fs5Times.push(performance.now() - start);
  }
  report("fs.write x5 files (five calls)", fs5Times);

  // E. 5 files via parallel fs.write calls
  const fsParTimes: number[] = [];
  for (let i = 0; i < 10; i++) {
    const start = performance.now();
    await Promise.all(
      Array.from({ length: 5 }, (_, j) =>
        sailbox.fs.write(`/tmp/e${i}_${j}.txt`, payload)
      )
    );
    fsParTimes.push(performance.now() - start);
  }
  report("fs.write x5 files (parallel)", fsParTimes);

  // verify contents survived
  const check = await sailbox.run("cat /tmp/b0.txt /tmp/c0_0.txt");
  console.log("\ncontent check:", JSON.stringify(check.stdout?.toString().trim()));
} finally {
  await sailbox.terminate().catch(() => {});
}
