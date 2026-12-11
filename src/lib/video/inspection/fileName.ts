import type { CheckItem } from "./types";

/**
 * 提出ファイルの名前が、依頼書の「納品のしかた」どおりか（例: video_名前.mp4）。
 *
 * 実際のお仕事では、指定どおりの名前で納品しないと受け取る側が困る。名前がちがっても検品はふつうに行い、
 * この項目で「名前がちがう」と知らせる（2026-12-09 の報告: どんな名前でも検品し、名前のちがいを指摘してほしい）。
 */

/** カット練習の案件の指定（scripts/scene/rawAppTask.ts の FILE_NAME と同じ形） */
export const EXPECTED_FILE_NAME = "video_名前.mp4";
const PATTERN = /^video_.+\.mp4$/i;

export function checkFileName(fileName: string | null): CheckItem {
  const name = (fileName ?? "").trim();
  const base = { key: "file_name", label: "ファイル名", expected: `「${EXPECTED_FILE_NAME}」の形（名前はあなたの名前）` };
  if (!name) return { ...base, status: "unknown", actual: "ファイル名が分かりませんでした" };
  if (PATTERN.test(name)) return { ...base, status: "pass", actual: `「${name}」` };

  const hints: string[] = [];
  if (!/^video_/i.test(name)) hints.push("先頭を「video_」にする");
  if (!/\.mp4$/i.test(name)) hints.push("最後を「.mp4」にする（書き出しのフォーマットを MP4 にする）");
  return {
    ...base,
    status: "fail",
    actual: `「${name}」`,
    message: `ファイル名が依頼とちがいます（あなたのファイル: 「${name}」／依頼: 「${EXPECTED_FILE_NAME}」の形）。${hints.join("、")}。実際のお仕事では、指定どおりの名前で納品します。`,
  };
}
