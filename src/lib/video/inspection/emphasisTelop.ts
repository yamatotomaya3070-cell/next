import { formatSec } from "./structure";
import type { CheckItem } from "./types";

/**
 * 強調テロップの検品（純関数。ffmpeg や文字認識には触れない）。
 *
 * 依頼書: 「大事な数字や結論を、画面の上に大きく出す。30秒に1〜2回くらい、10文字くらいまで」。
 * 図や表の場面は、素材の映像の上のほうに見出しの文字が最初から入っているので、見分けられない。
 * そこで、上に文字の無い会話の場面だけで、画面の上の文字を読んで確かめる。
 *   - あるか・回数        … 機械で判定（無ければ差し戻し）
 *   - 長さ                … 長すぎれば差し戻し、少し長いだけなら職員確認
 *   - 中身（台本と合うか）… 決めきれないので職員確認にとどめる
 * （2026-12-09 の報告: 強調テロップを関係のない言葉・ちがう場所にしても、検品が何も言わなかった）
 */

export interface TelopWindow {
  scene: number;
  startSec: number;
  endSec: number;
  /** その場面で話しているセリフ（中身の確認用） */
  lines: string[];
}

export interface TopFrame {
  atSec: number;
  /** 画面の上に読めた文字（無ければ ""） */
  text: string;
}

export interface EmphasisTelop {
  text: string;
  startSec: number;
  endSec: number;
  scene: number;
}

/** 依頼書の「30秒に1〜2回」。会話の場面の長さに対して、これより少なければ少なすぎる（1分に1回を下限にする） */
export const MIN_TELOP_PER_SEC = 1 / 60;
/** これを下回ると「少ない」ではなく「ほぼ無い」とみなし差し戻す（下限の半分） */
const FAIL_RATIO = 0.5;
/** 長さ（文字数。空白・記号を除く）。依頼は「10文字くらいまで」 */
export const LENGTH_DOUBT = 13;
export const LENGTH_FAIL = 20;
/** これより短い会話の場面ばかりなら、数えるには足りない（秒） */
const MIN_WINDOW_TOTAL_SEC = 20;

const norm = (s: string) => s.replace(/[\s　、。，．,.!！?？「」『』（）()・…:：\-ー〜~]/g, "");
const len = (s: string) => [...norm(s)].length;

/** 続けて同じ文字が読めた所を、1つのテロップにまとめる */
export function groupTelops(windows: TelopWindow[], frames: TopFrame[], stepSec: number): EmphasisTelop[] {
  const out: EmphasisTelop[] = [];
  const sorted = [...frames].sort((a, b) => a.atSec - b.atSec);
  for (const f of sorted) {
    const text = f.text.trim();
    if (!norm(text)) continue;
    const w = windows.find((x) => f.atSec >= x.startSec && f.atSec <= x.endSec);
    if (!w) continue;
    const last = out[out.length - 1];
    if (last && norm(last.text) === norm(text) && f.atSec - last.endSec <= stepSec * 1.5) {
      out[out.length - 1] = { ...last, endSec: f.atSec };
    } else {
      out.push({ text, startSec: f.atSec, endSec: f.atSec, scene: w.scene });
    }
  }
  return out;
}

/** 2文字ずつの並びが、セリフと1つでも重なるか（ゆるい「関係がある」の目安） */
function sharesBigram(telop: string, lines: string[]): boolean {
  const t = norm(telop);
  if ([...t].length < 2) return true;
  const body = norm(lines.join(""));
  const chars = [...t];
  for (let i = 0; i + 1 < chars.length; i++) if (body.includes(chars[i] + chars[i + 1])) return true;
  return false;
}

const quote = (t: EmphasisTelop) => `${formatSec(t.startSec)}「${t.text}」`;
const listUp = (xs: string[], max = 3) => (xs.length > max ? `${xs.slice(0, max).join("、")} ほか${xs.length - max}件` : xs.join("、"));

export function checkEmphasisTelops(windows: TelopWindow[], telops: EmphasisTelop[]): CheckItem {
  const base = { key: "emphasis_telop", label: "強調テロップ", expected: "会話の場面で、画面の上に 30秒に1〜2回・10文字くらいまで" };
  const totalSec = windows.reduce((n, w) => n + Math.max(0, w.endSec - w.startSec), 0);
  if (totalSec < MIN_WINDOW_TOTAL_SEC) {
    return { ...base, status: "unknown", actual: "確かめられる会話の場面が短すぎました" };
  }
  const want = totalSec * MIN_TELOP_PER_SEC;
  const summary = `会話の場面 ${Math.round(totalSec)}秒で ${telops.length}回`;

  if (telops.length < want * FAIL_RATIO) {
    return {
      ...base,
      status: "fail",
      actual: telops.length ? `${summary}: ${listUp(telops.map(quote))}` : `${summary}（画面の上に文字が見つかりません）`,
      message: `会話の場面で、画面の上に強調テロップが${telops.length ? "少なすぎます" : "見つかりません"}（${summary}）。大事な数字や結論を、画面の上に大きく、30秒に1〜2回くらい出してください。下の字幕とは別に入れます。`,
    };
  }

  const tooLong = telops.filter((t) => len(t.text) > LENGTH_FAIL);
  if (tooLong.length) {
    return {
      ...base,
      status: "fail",
      actual: `${summary} / 長すぎる: ${listUp(tooLong.map(quote))}`,
      message: `強調テロップが長すぎます（${listUp(tooLong.map(quote))}）。ひと目で読めるよう、10文字くらいまでの短い言葉にしてください。`,
    };
  }

  const doubts: string[] = [];
  const longish = telops.filter((t) => len(t.text) > LENGTH_DOUBT);
  if (longish.length) doubts.push(`やや長い: ${listUp(longish.map(quote))}`);
  if (telops.length < want) doubts.push("回数がやや少ない");
  const unrelated = telops.filter((t) => !sharesBigram(t.text, windows.find((w) => w.scene === t.scene)?.lines ?? []));
  if (unrelated.length) doubts.push(`セリフと重なる言葉が無い（中身を職員が確認）: ${listUp(unrelated.map(quote))}`);

  return {
    ...base,
    status: doubts.length ? "unknown" : "pass",
    actual: [`${summary}: ${listUp(telops.map(quote), 4)}`, ...doubts].join(" / "),
  };
}
