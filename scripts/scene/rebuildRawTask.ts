// 登録済みのカット練習の案件を、今の作り方（図の描き方・素材の作り方）で作り直す。
// 台本（設計図）は案件を作ったときの scene_jobs.project をそのまま使う。
// 声は、いま配っている素材の声をそのまま使う（作り直すと声が変わり、編集済みの動画が照合できなくなるため。scripts/scene/reuseVoices.ts）。
//   使い方: npx tsx scripts/scene/rebuildRawTask.ts <案件ID> [--apply] [--voices-from <フォルダ>] [--new-voices]
//   --apply を付けたときだけ本番の案件の素材を置き換える。付けなければ作って確かめるだけ。
//   --voices-from: 声を取り出す素材（assets.zip と edit_key.json を置いたフォルダ）。省略すると本番の今の素材から取り出す
//   --new-voices: 声も作り直す（GEMINI_API_KEY が要る）。まだ誰も編集していない案件だけに使う
//   出力: poc/scene/out/rebuild_<案件ID>/（package_raw に支給素材・答え・完成見本）
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { buildRawPackage, rawPackageSummary } from "./buildRawPackage";
import { updateRawSceneTask } from "./registerSceneTask";
import { verifyPackage } from "./verifyPackage";
import { runStep } from "./runStep";
import { writeVoicesFromMaterials } from "./reuseVoices";
import type { EditKey } from "./buildRawPackage";
import { loadInspectionTarget } from "../../src/lib/review/inspectionTarget";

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
  const newVoices = process.argv.includes("--new-voices");
  const voicesFromIdx = process.argv.indexOf("--voices-from");
  const voicesFrom = voicesFromIdx > 0 ? process.argv[voicesFromIdx + 1] : null;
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
  if (!newVoices) {
    const { assetsZip, editKey } = voicesFrom
      ? { assetsZip: readFileSync(join(voicesFrom, "assets.zip")), editKey: JSON.parse(readFileSync(join(voicesFrom, "edit_key.json"), "utf8")) as EditKey }
      : await downloadCurrentMaterials(sb as unknown as Parameters<typeof loadInspectionTarget>[0], taskId);
    const project = job.project as { scenes: { audio: unknown[] }[] };
    const n = writeVoicesFromMaterials({ assetsZip, editKey, scenes: project.scenes, voxDir: workEnv.SCENE_VOX_DIR });
    console.log(`  声は${voicesFrom ? ` ${voicesFrom} ` : "本番の今の素材"}から ${n}本を取り出して使います（作り直しません）`);
  }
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

/** 本番で今配っている支給素材ZIPと答え */
async function downloadCurrentMaterials(sb: Parameters<typeof loadInspectionTarget>[0], taskId: string): Promise<{ assetsZip: Buffer; editKey: EditKey }> {
  const target = await loadInspectionTarget(sb, taskId);
  if (!target || target.kind !== "cut_practice") throw new Error(`案件 ${taskId} の今の素材（カット練習）が見つかりません`);
  const dl = async (path: string) => {
    const { data, error } = await sb.storage.from("materials").download(path);
    if (error || !data) throw new Error(`素材 ${path} を取り出せません: ${error?.message ?? ""}`);
    return Buffer.from(await data.arrayBuffer());
  };
  return { assetsZip: await dl(target.assetsPath), editKey: JSON.parse((await dl(target.editKeyPath)).toString("utf8")) as EditKey };
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
