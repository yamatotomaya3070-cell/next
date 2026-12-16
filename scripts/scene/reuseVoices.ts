// 案件を作り直すときに、いま配っている素材の声をそのまま使うための準備。
//
// 声は AI で作るので、作り直すたびに少しずつ違う声になる。声が変わると、作り直す前の素材で編集した
// 動画が、答え（edit_key.json）と照合できなくなる（2026-12-11 の作り直しで、提出済みの動画の
// セリフ45本がすべて「見つからない」になった）。そこで、配っている「録ったままの声」から
// セリフ1本ずつを切り出し、render_project.mjs の声の置き場（SCENE_VOX_DIR）に先に置いておく。
// 置いてあるセリフは合成し直されないので、作り直しても同じ声になる。
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EditKey } from "./buildRawPackage";
import { readZipEntries } from "../video/unzip";
import { dbToGain, readWav, writeWav, type Pcm } from "./wav";

/**
 * 素材を作るとき、セリフの声は合成した声より 3dB 下げて配っている（poc/scene/build_materials.mjs の VOICE_GAIN_DB）。
 * 取り出した声を元の大きさに戻さないと、作り直した完成見本が 3dB 小さくなり、検品の「音量」が合わなくなる
 */
const PACKAGE_VOICE_GAIN_DB = -3;

/** 録ったままの声のファイル（フォルダ名の文字化けに備え、ファイル名だけで判定する） */
const RAW_VOICE = /(^|\/)S(\d{2})_収録\.wav$/;

export interface ProjectScene {
  audio: unknown[];
}

/**
 * 配っている素材（支給素材ZIPと答え）から、セリフ1本ずつの声を voxDir に書き出す。
 * 設計図のセリフの数と答えのセリフの数が合わなければ、新しい声が混ざらないよう止める。
 * @returns 書き出したセリフの数
 */
export function writeVoicesFromMaterials(input: {
  assetsZip: Buffer;
  editKey: EditKey;
  scenes: ProjectScene[];
  voxDir: string;
}): number {
  const { assetsZip, editKey, scenes, voxDir } = input;
  if (editKey.scenes.length !== scenes.length) {
    throw new Error(`設計図の場面の数（${scenes.length}）と、答えの場面の数（${editKey.scenes.length}）が合いません`);
  }
  const raw = new Map<number, Pcm>();
  const scratch = join(tmpdir(), `kizuna-reuse-voices-${Date.now()}`);
  mkdirSync(scratch, { recursive: true });
  for (const e of readZipEntries(assetsZip, (n) => RAW_VOICE.test(n))) {
    const no = Number(RAW_VOICE.exec(e.name)![2]);
    const file = join(scratch, `S${no}.wav`);
    writeFileSync(file, e.data);
    raw.set(no, readWav(file));
  }

  mkdirSync(voxDir, { recursive: true });
  let written = 0;
  editKey.scenes.forEach((scene, si) => {
    const pcm = raw.get(scene.no);
    if (!pcm) throw new Error(`場面${scene.no}の録ったままの声が素材にありません`);
    const want = scenes[si].audio.length;
    const kept = [...scene.kept].sort((a, b) => a.li - b.li);
    if (kept.length !== want || kept.some((k, i) => k.li !== i)) {
      throw new Error(`場面${scene.no}: 設計図のセリフ ${want}本と、答えのセリフ ${kept.length}本が合いません`);
    }
    // 録ったままの声は、場面ごとに大きさを変えてあり（gainDb）、素材にするとき 3dB 下げてある。元の大きさに戻してから置く
    const undo = 1 / dbToGain(scene.gainDb + PACKAGE_VOICE_GAIN_DB);
    const tag = String(si + 1).padStart(3, "0");
    for (const k of kept) {
      const from = Math.round(k.startSec * pcm.rate);
      const to = Math.round(k.endSec * pcm.rate);
      const samples = pcm.samples.slice(from, to).map((v) => v * undo);
      writeWav(join(voxDir, `s${tag}_l${k.li}.wav`), { rate: pcm.rate, samples });
      written++;
    }
  });
  return written;
}
