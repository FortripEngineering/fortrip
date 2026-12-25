// Preloaded into a process: just before it first replaces or removes the file
// named SUSPEND_BEFORE, it says so on stdout and suspends itself (SIGSTOP).
import { writeSync } from "node:fs";
import fsp from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { basename } from "node:path";

const { rename, rm } = fsp;
let suspended = false;

function reach(path: unknown): void {
  if (suspended || basename(String(path)) !== process.env.SUSPEND_BEFORE) return;
  suspended = true;
  writeSync(1, "suspended");
  process.kill(process.pid, "SIGSTOP");
}

fsp.rename = (from, to) => {
  reach(to);
  return rename(from, to);
};
fsp.rm = (path, options) => {
  reach(path);
  return rm(path, options);
};
syncBuiltinESMExports();
