import { formatSec } from "./structure";
import type { CheckItem } from "./types";

/**
 * 効果音の検品（純関数）。依頼書: 「強調テロップが出る所などに入れてください。鳴らしすぎないように」。
 *
 * 支給した効果音（素材/効果音）が提出動画のどこで鳴っているかを音の指紋で探す。
 * 短い効果音は BGM や声に埋もれて見つけにくく、「無い」と言い切れないので、差し戻しはしない。
 * どれがいつ鳴ったかを一覧にして職員が確かめられるようにし、明らかによい時だけ合格にする。
 * （2026-12-15 の報告: 効果音を適切に使えているか、システムが判断できているのか分からない）
 */

export interface SoundEffectHit {
  /** 効果音のファイル名から取った名前（例: ポン_テロップが出るとき） */
  name: string;
  atSec: number;
}

/** 強調テロップの出始めから、この秒数以内に鳴っていれば「テロップと一緒に鳴っている」 */
export const NEAR_TELOP_SEC = 1.5;
/** これより多く鳴っていれば「鳴らしすぎかも」（1分あたりの回数） */
export const MAX_PER_MIN = 6;

const listUp = (xs: string[], max = 4) => (xs.length > max ? `${xs.slice(0, max).join("、")} ほか${xs.length - max}件` : xs.join("、"));

export function checkSoundEffects(input: {
  hits: SoundEffectHit[];
  /** 強調テロップの出始め（秒） */
  telopStarts: number[];
  /** 本編の長さ（秒） */
  bodySec: number;
}): CheckItem {
  const base = { key: "sound_effects", label: "効果音", expected: "強調テロップが出る所などに、鳴らしすぎない程度（職員が確認）" };
  const hits = [...input.hits].sort((a, b) => a.atSec - b.atSec);
  if (!hits.length) {
    return { ...base, status: "unknown", actual: "支給した効果音が聞き取れませんでした（入っていないか、小さすぎる・短すぎる。職員が確認）" };
  }
  const listed = listUp(hits.map((h) => `${formatSec(h.atSec)} ${h.name}`));
  const doubts: string[] = [];
  const bare = input.telopStarts.filter((t) => !hits.some((h) => Math.abs(h.atSec - t) <= NEAR_TELOP_SEC));
  if (bare.length) doubts.push(`効果音が聞き取れなかった強調テロップ: ${listUp(bare.map(formatSec))}`);
  if (input.bodySec > 0 && (hits.length / input.bodySec) * 60 > MAX_PER_MIN) doubts.push("鳴らしすぎかもしれません");
  return {
    ...base,
    status: doubts.length ? "unknown" : "pass",
    actual: [`${hits.length}回: ${listed}`, ...doubts].join(" / "),
  };
}
