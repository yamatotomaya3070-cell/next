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
 *
 * 2026-12-15 の報告で、画面の真ん中に置いた「あいうえお」を見逃した（上の 36% しか読んでいなかった）。
 * 字幕の上までを読み、置いた位置（上か真ん中か）と、台本に無い言葉かどうかも機械で判定する。
 *   - 位置                … 真ん中に出ていれば差し戻し（依頼は「画面の上」）
 *   - 台本に無い言葉      … 台本のどこにも無い言葉の行があれば差し戻し
 */

export interface TelopWindow {
  scene: number;
  startSec: number;
  endSec: number;
  /** その場面で話しているセリフ（中身の確認用） */
  lines: string[];
}

/** 文字が出ていた位置。top = 画面の上（依頼どおり）、middle = 画面の真ん中あたり */
export type TelopPosition = "top" | "middle";

export interface TopFrame {
  atSec: number;
  /** 字幕より上に重ねて出ていた文字（無ければ ""）。行は改行で区切る */
  text: string;
  /** 文字の位置（分からなければ省略） */
  position?: TelopPosition;
}

export interface EmphasisTelop {
  text: string;
  startSec: number;
  endSec: number;
  scene: number;
  position?: TelopPosition;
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
      out[out.length - 1] = { ...last, endSec: f.atSec, position: last.position === "middle" ? "middle" : (f.position ?? last.position) };
    } else {
      out.push({ text, startSec: f.atSec, endSec: f.atSec, scene: w.scene, position: f.position });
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

const quote = (t: EmphasisTelop) => `${formatSec(t.startSec)}「${t.text.replace(/\s*\n\s*/g, " ")}」`;

/** 台本の言葉と重なる文字の割合がこれ未満なら「台本に無い言葉」。
 * 実データ（囚人のジレンマ 45本）で、台本から作った言い換え（「なぜ協力できない？」0.88 など）は 0.8 以上、
 * 「あいうえお」「今日の天気」は 0.4。「という」の「いう」のような、よくある2文字だけが重なる言葉を通さないため */
export const SCRIPT_COVERAGE_MIN = 0.6;

/** 文字のうち、台本に出てくる2文字の並びに含まれる文字の割合 */
function scriptCoverage(chunk: string, body: string): number {
  const chars = [...norm(chunk)];
  if (chars.length < 3) return 1;
  const hit = new Array<boolean>(chars.length).fill(false);
  for (let i = 0; i + 1 < chars.length; i++) {
    if (body.includes(chars[i] + chars[i + 1])) hit[i] = hit[i + 1] = true;
  }
  return hit.filter(Boolean).length / chars.length;
}

/** 台本のどこにも無い言葉のかたまり（「あいうえお」のような、関係の無い言葉）。
 * 文字認識は2行のテロップを「囚人のジレンマ あいうえお」と1行で返すことがあるので、空白でも区切る（2026-12-18） */
function offScriptLines(telop: string, script: string[]): string[] {
  const body = norm(script.join(""));
  return telop
    .split(/[\s\u3000]+/)
    .map((l) => l.trim())
    .filter((l) => norm(l) && scriptCoverage(l, body) < SCRIPT_COVERAGE_MIN);
}
const listUp = (xs: string[], max = 3) => (xs.length > max ? `${xs.slice(0, max).join("、")} ほか${xs.length - max}件` : xs.join("、"));

/**
 * @param script 台本の全部のセリフ（台本に無い言葉を見つけるため）。省略すると、会話の場面のセリフだけを使う
 */
export function checkEmphasisTelops(windows: TelopWindow[], telops: EmphasisTelop[], script?: string[]): CheckItem {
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

  // 長さ・位置・台本に無い言葉は、まとめて伝える（1つ直して出し直したら別の指摘、とならないように）
  const allLines = script && script.length ? script : windows.flatMap((w) => w.lines);
  const tooLong = telops.filter((t) => len(t.text) > LENGTH_FAIL);
  const misplaced = telops.filter((t) => t.position === "middle");
  const offScript = telops.flatMap((t) => offScriptLines(t.text, allLines).map((line) => `${formatSec(t.startSec)}「${line}」`));
  const problems: { actual: string; message: string }[] = [];
  if (tooLong.length) problems.push({ actual: `長すぎる: ${listUp(tooLong.map(quote))}`, message: `長すぎます（${listUp(tooLong.map(quote))}）。ひと目で読めるよう、10文字くらいまでの短い言葉にしてください。` });
  if (misplaced.length) problems.push({ actual: `画面の真ん中: ${listUp(misplaced.map(quote))}`, message: `画面の真ん中に出ています（${listUp(misplaced.map(quote))}）。依頼書のとおり、画面の上に出してください。` });
  if (offScript.length) problems.push({ actual: `台本に無い言葉: ${listUp(offScript)}`, message: `台本に無い言葉があります（${listUp(offScript)}）。大事な数字や結論を、台本の言葉から選んでください。` });
  if (problems.length) {
    return {
      ...base,
      status: "fail",
      actual: [summary, ...problems.map((x) => x.actual)].join(" / "),
      message: `強調テロップ: ${problems.map((x) => x.message).join(" ")}`,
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
