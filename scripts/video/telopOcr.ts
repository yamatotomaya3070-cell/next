/**
 * 字幕の文字認識（OCR）。ffmpeg で画面下部を切り出し、Gemini に画像として読ませる。
 *
 * 1リクエストに複数の画像を入れて、画像ごとの文字を JSON で返してもらう（呼び出し回数を減らす）。
 * GEMINI_API_KEY が無い環境では null を返し、呼び出し側は「字幕は確認できなかった」扱いにする。
 */
import { spawnSync } from "node:child_process";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_OCR_MODEL = "gemini-2.5-flash";
/** 1リクエストあたりの画像数 */
export const OCR_BATCH_SIZE = 12;
/** 切り出す高さ（画面の下から何割か）。見本の字幕は下端から 15% 前後に出るが、置き方の個人差を見込む */
const STRIP_HEIGHT_RATIO = 0.3;
const STRIP_WIDTH = 720;

/** 動画の t 秒の画面下部を PNG で返す（幅 STRIP_WIDTH に縮小） */
export function extractSubtitleStrip(file: string, cwd: string, atSec: number): Buffer {
  const vf = `crop=iw:ih*${STRIP_HEIGHT_RATIO}:0:ih*${1 - STRIP_HEIGHT_RATIO},scale=${STRIP_WIDTH}:-2`;
  const result = spawnSync(
    "ffmpeg",
    ["-v", "error", "-ss", atSec.toFixed(3), "-i", file, "-frames:v", "1", "-vf", vf, "-f", "image2", "-c:v", "png", "-"],
    { cwd, maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.error) throw new Error(`ffmpeg の実行に失敗しました（${file}）: ${result.error.message}`);
  const png = result.stdout as Buffer;
  if (!png || png.length === 0) {
    throw new Error(`${file} の ${atSec.toFixed(1)}秒 の画面を取り出せませんでした: ${(result.stderr as Buffer | undefined)?.toString("utf8").slice(-300)}`);
  }
  return png;
}

export function isOcrAvailable(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

const PROMPT = `これらは動画の画面の下の部分（字幕が出る場所）を切り出した画像です。画像は「画像1」「画像2」…の順に並んでいます。
各画像について、字幕（セリフの文）として表示されている文字を、一字一句そのまま書き出してください。
- 字幕の上や横にある小さな話者名のラベル（例: ナレーション、ミナ先生）は含めない
- 字幕が無い、または文字が読めないときは空文字 "" にする
- 推測で補わない。見えている文字だけを書く
JSON 配列だけを返してください: [{"index": 1, "text": "..."}, ...]`;

interface OcrRow {
  index?: number;
  text?: string;
  /** 強調テロップのときだけ: 文字の縦の位置 */
  pos?: string;
}

/** OCR の結果の文字に位置を添えて返すときの区切り（文字には出てこない制御文字） */
const POS_SEPARATOR = "\u0001";

/** 通信エラー・429・5xx のときの再試行回数と待ち時間（一時的な切断1回で検品全体を落とさないため） */
const OCR_RETRY_LIMIT = 3;
const OCR_RETRY_BASE_MS = 2000;

class RetryableOcrError extends Error {}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableOcrError(err: unknown): boolean {
  if (err instanceof RetryableOcrError) return true;
  return err instanceof TypeError && /fetch failed/.test(err.message);
}

async function ocrBatch(images: Buffer[], apiKey: string, model: string, prompt: string = PROMPT): Promise<string[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await ocrBatchOnce(images, apiKey, model, prompt);
    } catch (err) {
      if (!isRetryableOcrError(err) || attempt >= OCR_RETRY_LIMIT) throw err;
      const waitMs = OCR_RETRY_BASE_MS * attempt;
      const reason = err instanceof Error ? err.message.slice(0, 120) : String(err);
      console.warn(`  Gemini OCR を再試行します（${attempt}/${OCR_RETRY_LIMIT - 1}、${waitMs}ms 後）: ${reason}`);
      await sleep(waitMs);
    }
  }
}

async function ocrBatchOnce(images: Buffer[], apiKey: string, model: string, prompt: string): Promise<string[]> {
  const parts: Array<Record<string, unknown>> = [];
  images.forEach((png, i) => {
    parts.push({ text: `画像${i + 1}:` });
    parts.push({ inline_data: { mime_type: "image/png", data: png.toString("base64") } });
  });
  parts.push({ text: prompt });

  const res = await fetch(`${API_BASE}/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: { responseMimeType: "application/json", temperature: 0 },
    }),
  });
  if (!res.ok) {
    const message = `Gemini OCR エラー (${res.status}): ${(await res.text()).slice(0, 400)}`;
    if (res.status === 429 || res.status >= 500) throw new RetryableOcrError(message);
    throw new Error(message);
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  if (!text) throw new Error("Gemini OCR が空応答でした");
  let rows: OcrRow[];
  try {
    const parsed = JSON.parse(text) as unknown;
    rows = Array.isArray(parsed) ? (parsed as OcrRow[]) : [];
  } catch {
    throw new Error(`Gemini OCR の応答が JSON ではありません: ${text.slice(0, 200)}`);
  }
  const out = new Array<string>(images.length).fill("");
  for (const r of rows) {
    const i = Number(r.index) - 1;
    if (Number.isInteger(i) && i >= 0 && i < images.length) {
      const t = String(r.text ?? "").trim();
      out[i] = r.pos ? `${t}${POS_SEPARATOR}${r.pos}` : t;
    }
  }
  return out;
}

/**
 * 画像ごとの字幕テキストを返す（順序は入力と同じ）。API キーが無ければ null。
 * 1バッチが失敗しても他のバッチは続け、失敗した画像は "" ではなく例外にする
 * （「文字なし」と「読めなかった」を混同すると入れ忘れの誤判定になるため）。
 */
export async function ocrSubtitleStrips(images: Buffer[]): Promise<string[] | null> {
  return ocrAll(images, PROMPT);
}

async function ocrAll(images: Buffer[], prompt: string): Promise<string[] | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const model = process.env.GEMINI_OCR_MODEL || process.env.GEMINI_VIDEO_MODEL || DEFAULT_OCR_MODEL;
  const out: string[] = [];
  for (let i = 0; i < images.length; i += OCR_BATCH_SIZE) {
    const batch = images.slice(i, i + OCR_BATCH_SIZE);
    out.push(...(await ocrBatch(batch, apiKey, model, prompt)));
  }
  return out;
}

/**
 * 強調テロップを探すときに切り出す高さ（画面の上から何割か）。
 * 字幕（画面の下 25% くらい）より上を全部読む。上だけを読むと、真ん中に置いたテロップを見逃す（2026-12-15 の報告）。
 * 話者名のラベル（ハル・ミナ先生）は入るので、読ませるときに除くよう指示する。
 */
const TOP_STRIP_HEIGHT_RATIO = 0.72;

/** 動画の t 秒の画面の上の部分を PNG で返す（強調テロップ用） */
export function extractTopStrip(file: string, cwd: string, atSec: number): Buffer {
  const vf = `crop=iw:ih*${TOP_STRIP_HEIGHT_RATIO}:0:0,scale=${STRIP_WIDTH}:-2`;
  const result = spawnSync(
    "ffmpeg",
    ["-v", "error", "-ss", atSec.toFixed(3), "-i", file, "-frames:v", "1", "-vf", vf, "-f", "image2", "-c:v", "png", "-"],
    { cwd, maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.error) throw new Error(`ffmpeg の実行に失敗しました（${file}）: ${result.error.message}`);
  const png = result.stdout as Buffer;
  if (!png || png.length === 0) {
    throw new Error(`${file} の ${atSec.toFixed(1)}秒 の画面を取り出せませんでした: ${(result.stderr as Buffer | undefined)?.toString("utf8").slice(-300)}`);
  }
  return png;
}

const TOP_PROMPT = `これらは動画の画面の、下の字幕より上の部分を切り出した画像です。画像は「画像1」「画像2」…の順に並んでいます。
背景は黒板で、人物が立っていることがあります。各画像について、黒板の上に重ねて表示された文字（強調テロップ）を、一字一句そのまま書き出してください。
- 黒板の枠・線・図形・人物の絵は文字ではないので含めない
- 人物の頭の上にある小さな名前のラベル（例: ハル、ミナ先生）は含めない
- 文字が何行かに分かれていれば、行ごとに改行（\\n）で区切る
- 文字のまとまりの縦の位置を "pos" に書く。まとまりの中心が画像の上半分にあれば "top"、下半分にあれば "middle"
- 文字が無い、または読めないときは text を空文字 "" にし、pos は "top" にする
- 推測で補わない。見えている文字だけを書く
JSON 配列だけを返してください: [{"index": 1, "text": "...", "pos": "top"}, ...]`;

export interface TopStripText {
  text: string;
  position: "top" | "middle";
}

/**
 * 画像ごとの、字幕より上に出ている文字と位置（順序は入力と同じ）。API キーが無ければ null。
 * 位置は、切り出した画像の上半分（画面全体の上 36%）なら top、下半分なら middle。
 */
export async function ocrTopStrips(images: Buffer[]): Promise<TopStripText[] | null> {
  const raw = await ocrAll(images, TOP_PROMPT);
  if (!raw) return null;
  return raw.map((cell) => {
    const [text, pos] = cell.split(POS_SEPARATOR);
    return { text: text ?? "", position: pos === "middle" ? "middle" : "top" };
  });
}
