// 登録済みのカット練習の案件を、今の作り方（図の描き方・素材の作り方）で作り直す。
// 台本（設計図）は案件を作ったときの scene_jobs.project をそのまま使う。声は作り直す（GEMINI_API_KEY が要る）。
//   使い方: npx tsx scripts/scene/rebuildRawTask.ts <案件ID> [--apply]
//   --apply を付けたときだけ本番の案件の素材を置き換える。付けなければ作って確かめるだけ。
//   出力: poc/scene/out/rebuild_<案件ID>/（package_raw に支給素材・答え・完成見本）
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { buildRawPackage, rawPackageSummary } from "./buildRawPackage";
import { updateRawSceneTask } from "./registerSceneTask";
import { verifyPackage } from "./verifyPackage";
import { runStep } from "./runStep";

if (existsSync(".env.local")) {
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)\s*=\s*(.+)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
}

const RM_OPTS = { recursive: true, force: true, maxRetries: 10, retryDelay: 1000 } as const;

async function main() {
  const taskId = process.argv[2];
  const apply = process.argv.includes("--apply");
  if (!taskId || !/^[0-9a-f-]{36}$/.test(taskId)) throw new Error("使い方: npx tsx scripts/scene/rebuildRawTask.ts <案件ID> [--apply]");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

  const { data: job, error } = await sb.from("scene_jobs").select("id, theme, project").eq("task_id", taskId).single();
  if (error || !job?.project) throw new Error(`案件 ${taskId} を作った依頼（scene_jobs）か設計図が見つかりません: ${error?.message ?? ""}`);
  console.log(`「${job.theme}」（依頼 ${job.id}）を作り直します`);

  const dir = `poc/scene/out/rebuild_${taskId}`;
  const projectPath = `${dir}/project.json`;
  const videoPath = `${dir}/sample.mp4`;
  const pkgDir = `${dir}/package`;
  const rawDir = `${dir}/package_raw`;
  rmSync(dir, RM_OPTS);
  mkdirSync(dir, { recursive: true });
  writeFileSync(projectPath, JSON.stringify(job.project, null, 2), "utf8");

  const workRoot = join(tmpdir(), "kizuna-scene-rebuild");
  rmSync(workRoot, RM_OPTS);
  const workEnv = { SCENE_WORK_DIR: `${workRoot}/work`, SCENE_VOX_DIR: `${workRoot}/vox`, SCENE_VISUAL_ASSET_DIR: `${workRoot}/work/visual_assets` };
  const node = (step: string, args: string[], env: Record<string, string> = {}) => runStep(step, "node", args, { env, logFile: `${dir}/作り直しの記録.txt` });

  await node("完成見本の書き出し", ["poc/scene/render_project.mjs", projectPath, videoPath], workEnv);
  await node("素材の書き出し", ["poc/scene/build_materials.mjs", projectPath, pkgDir], { ...workEnv, SAMPLE_VIDEO: videoPath });
  await node("作業指示一覧の作成（元の素材の確認用）", ["poc/scene/build_app_task.mjs", pkgDir]);
  const check = verifyPackage(pkgDir);
  console.log(`  元の素材OK: セリフ ${check.voices}本`);
  // 消す所の置き方は依頼IDから決まる（前と同じ並びになる）
  const { key } = buildRawPackage(pkgDir, rawDir, job.id);
  console.log(`  カット練習の素材OK: ${rawPackageSummary(key)}`);

  if (!apply) {
    console.log(`作って確かめました（本番は変えていません）。置き換えるには --apply を付けて、もう一度実行します: ${rawDir}`);
    return;
  }
  await updateRawSceneTask(sb, { pkgDir: rawDir, taskId });
  console.log(`✅ 案件 ${taskId} の素材を置き換えました`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
