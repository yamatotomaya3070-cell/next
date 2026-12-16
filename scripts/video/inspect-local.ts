// 提出動画1本を、手元の素材（完成見本・支給素材ZIP・答え）で本番と同じように検品する。DB には何も書かない。
// 修正のたびに「正しい所は正しく、わざと間違えた所は指摘される」かを確かめるためのもの。
//   使い方: npx tsx scripts/video/inspect-local.ts <素材フォルダ> <提出動画> [提出のファイル名]
//   素材フォルダには sample.mp4 / assets.zip / edit_key.json を置く。
//   結果は標準出力に1行ずつ（項目 / 判定 / 実測）と、JSON を <提出動画>.check.json に保存する。
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import { probeStreams, probeVolumeDb } from "./exec";
import { runCutPracticeCheck } from "./cutPracticeCheck";
import { loadEnvLocal } from "./env";
import type { EditKey } from "../scene/buildRawPackage";
import { compareProbeToSample } from "../../src/lib/video/inspection/compareSample";
import { checkFileName } from "../../src/lib/video/inspection/fileName";
import type { CheckItem, ProbeResult } from "../../src/lib/video/inspection/types";

function probeAll(file: string, workdir: string): ProbeResult {
  const s = probeStreams(file, workdir);
  return { durationSec: s.durationSec, width: s.width, height: s.height, hasVideo: s.hasVideo, hasAudio: s.hasAudio, meanVolumeDb: probeVolumeDb(file, workdir).meanVolumeDb };
}

async function main() {
  loadEnvLocal();
  const [materialDir, submission, nameArg] = process.argv.slice(2);
  if (!materialDir || !submission) throw new Error("使い方: npx tsx scripts/video/inspect-local.ts <素材フォルダ> <提出動画> [提出のファイル名]");
  const workdir = join(tmpdir(), "kizuna-inspect-local", `${Date.now()}`);
  mkdirSync(workdir, { recursive: true });

  const probe = probeAll(submission, workdir);
  const checks: CheckItem[] = [
    checkFileName(nameArg ?? basename(submission)),
    ...compareProbeToSample(probe, probeAll(join(materialDir, "sample.mp4"), workdir)),
  ];
  const result = await runCutPracticeCheck({
    workdir,
    submissionFile: submission,
    assetsZip: readFileSync(join(materialDir, "assets.zip")),
    editKey: JSON.parse(readFileSync(join(materialDir, "edit_key.json"), "utf8")) as EditKey,
  });
  checks.push(...result.checks);

  for (const c of checks) console.log(`${c.status.padEnd(7)} ${c.label}: ${c.actual ?? ""}`);
  writeFileSync(`${submission}.check.json`, JSON.stringify({ probe, checks, lines: result.lines }, null, 2), "utf8");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.stack : e);
  process.exit(1);
});
