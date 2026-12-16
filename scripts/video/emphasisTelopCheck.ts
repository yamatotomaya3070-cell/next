/**
 * 強調テロップの検品の実行（ffmpeg と Gemini に依存するためワーカー側に置く）。
 * 会話の場面（素材/映像/Sxx_会話.mp4）が提出動画のどこにあるかをセリフの位置から出し、
 * その間の画面の上を一定の間隔で読んで、src/lib/video/inspection/emphasisTelop.ts で判定する。
 */
import {
  checkEmphasisTelops,
  groupTelops,
  type EmphasisTelop,
  type TelopWindow,
  type TopFrame,
} from "../../src/lib/video/inspection/emphasisTelop";
import type { CheckItem } from "../../src/lib/video/inspection/types";
import type { CutLineObservation } from "../../src/lib/video/inspection/cutPractice";
import { extractTopStrip, isOcrAvailable, ocrTopStrips } from "./telopOcr";
import { readZipEntries } from "./unzip";

/** 会話の場面の映像（上に文字が入っていない場面） */
const CONVERSATION_VIDEO = /(^|\/)S(\d{2})_会話\.mp4$/;
/** 画面を読む間隔（秒）。テロップは2秒以上は出るので、これで見落とさない */
export const TOP_SAMPLE_STEP_SEC = 2;

export function conversationScenes(assetsZip: Buffer): Set<number> {
  const out = new Set<number>();
  for (const e of readZipEntries(assetsZip, (n) => CONVERSATION_VIDEO.test(n))) {
    out.add(Number(CONVERSATION_VIDEO.exec(e.name)![2]));
  }
  return out;
}

/** 会話の場面ごとに、最初のセリフの始まりから最後のセリフの終わりまで */
export function conversationWindows(lines: CutLineObservation[], scenes: Set<number>): TelopWindow[] {
  const out: TelopWindow[] = [];
  for (const scene of scenes) {
    const found = lines.filter((l): l is CutLineObservation & { startSec: number } => l.scene === scene && l.startSec !== null);
    if (!found.length) continue;
    const startSec = Math.min(...found.map((l) => l.startSec));
    const endSec = Math.max(...found.map((l) => l.endSec ?? l.startSec + l.durationSec));
    out.push({ scene, startSec, endSec, lines: lines.filter((l) => l.scene === scene).map((l) => l.text) });
  }
  return out.sort((a, b) => a.startSec - b.startSec);
}

export interface EmphasisTelopResult {
  check: CheckItem;
  telops: EmphasisTelop[];
}

export async function runEmphasisTelopCheck(input: {
  workdir: string;
  submissionFile: string;
  assetsZip: Buffer;
  lines: CutLineObservation[];
}): Promise<EmphasisTelopResult> {
  const unknown = (actual: string): EmphasisTelopResult => ({
    check: { key: "emphasis_telop", label: "強調テロップ", status: "unknown", expected: "会話の場面で、画面の上に 30秒に1〜2回・10文字くらいまで", actual },
    telops: [],
  });
  if (!isOcrAvailable()) return unknown("文字認識（GEMINI_API_KEY）が使えないため確かめていません");
  const windows = conversationWindows(input.lines, conversationScenes(input.assetsZip));
  if (!windows.length) return unknown("会話の場面が見つからないため確かめていません");

  const times = windows.flatMap((w) => {
    const ts: number[] = [];
    for (let t = w.startSec + TOP_SAMPLE_STEP_SEC / 2; t < w.endSec; t += TOP_SAMPLE_STEP_SEC) ts.push(t);
    return ts;
  });
  const images = times.map((t) => extractTopStrip(input.submissionFile, input.workdir, t));
  const texts = await ocrTopStrips(images);
  if (!texts) return unknown("文字認識が使えないため確かめていません");
  const frames: TopFrame[] = times.map((atSec, i) => ({ atSec, text: texts[i]?.text ?? "", position: texts[i]?.position }));
  const telops = groupTelops(windows, frames, TOP_SAMPLE_STEP_SEC);
  return { check: checkEmphasisTelops(windows, telops, input.lines.map((l) => l.text)), telops };
}
