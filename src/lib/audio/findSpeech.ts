/**
 * 1つのセリフ（いくつかの文を続けて話した声）が、提出動画の音のどこにあるかを探す。
 *
 * findClipInTrack はクリップ全体が「同じずれ」で入っている前提で探す。ところがカット練習では、
 * 受講者は依頼書どおり文と文の間（セリフの中の沈黙）も詰めるので、1つのセリフの前半と後半で
 * ずれが変わる。全体で探すと一致が割れて「見つからない」になる（2026-12-09 の報告。11本を見落とした）。
 *
 * そこで、セリフを短い区切り（CHUNK_SEC）に分けて1つずつ探し、
 * 「区切りが台本の順に、間を詰めた程度のずれで並んでいる」ものを数える。十分な数がそろえば入っているとみなす。
 */
import { findClipInTrack, fingerprint, FINGERPRINT_SAMPLE_RATE, type Fingerprint, type TrackIndex } from "./fingerprint";

/** 区切りの長さ（秒）。短すぎると手がかりが減り、長すぎると区切りの中で間を詰められてしまう */
export const CHUNK_SEC = 1.5;
/** 最後の区切りがこれより短ければ、1つ前の区切りにつなげる（秒） */
const MIN_LAST_CHUNK_SEC = 0.75;
/** 1つの区切りにつき、候補をいくつまで残すか（似た声への見まちがいを、並び方でふるい落とす） */
const CANDIDATES_PER_CHUNK = 3;
/**
 * 隣どうしの区切りの間が、もとの声より何秒までのびてよいか。
 * 受講者は間を詰めるのが仕事だが、文の間を少しあける人もいるので、長い間の基準（2秒）まで許す
 */
const MAX_STRETCH_SEC = 2.0;
/**
 * 区切り1つの一致の下限。全体で探すときの 0.25 より下げる（短い区切りは BGM や再エンコードで 0.15〜0.25 に落ちることがある）。
 * 別の声への見まちがいは、区切りどうしが台本の順に並ぶことを求めて落とす
 */
const CHUNK_MIN_SCORE = 0.15;
/** 区切りのうち、これだけの割合が順に見つかれば、セリフは入っているとみなす */
export const MIN_FOUND_RATIO = 0.6;
/** 全体で探して見つからなかったとき、ほぼ全体が合っていれば入っているとみなす（従来の救済） */
const NEAR_MISS_OPTIONS = { maxMatches: 1, minScore: 0.12, minCoverage: 0.85 } as const;

export interface SpeechMatch {
  /** 提出動画の中でセリフが始まる秒 */
  startSec: number;
  /** 提出動画の中でセリフが終わる秒（文の間を詰めていれば startSec + 元の長さ より手前になる） */
  endSec: number;
  /** 見つかった区切りの割合（全体で見つかったときは 1） */
  foundRatio: number;
  method: "whole" | "chunks";
  /** 見つからなかった区切りが続いたいちばん長い長さ（秒）。セリフの途中を切りすぎたときに長くなる */
  longestMissingSec: number;
}

interface Chunk {
  /** セリフの頭からの秒 */
  offsetSec: number;
  durationSec: number;
  candidates: number[]; // 提出側の開始秒
}

function splitChunks(durationSec: number): { offsetSec: number; durationSec: number }[] {
  const out: { offsetSec: number; durationSec: number }[] = [];
  for (let t = 0; t < durationSec - 1e-6; t += CHUNK_SEC) {
    out.push({ offsetSec: t, durationSec: Math.min(CHUNK_SEC, durationSec - t) });
  }
  if (out.length >= 2 && out[out.length - 1].durationSec < MIN_LAST_CHUNK_SEC) {
    const last = out.pop()!;
    out[out.length - 1].durationSec += last.durationSec;
  }
  return out;
}

/** 隣り合う（間に抜けがあってもよい）2つの区切りが、間を詰めた程度のずれで並んでいるか */
function fits(a: { chunk: Chunk; pos: number }, b: { chunk: Chunk; pos: number }): boolean {
  const gotDiff = b.pos - a.pos;
  const srcDiff = b.chunk.offsetSec - a.chunk.offsetSec;
  return gotDiff > 0 && gotDiff <= srcDiff + MAX_STRETCH_SEC;
}

/** 区切りの候補から、順に並ぶいちばん長い組み合わせを選ぶ（区切りは十数個なので素直な DP で足りる） */
function longestChain(chunks: Chunk[]): { chunk: Chunk; pos: number }[] {
  const nodes = chunks.flatMap((chunk) => chunk.candidates.map((pos) => ({ chunk, pos })));
  const best: number[] = nodes.map(() => 1);
  const prev: number[] = nodes.map(() => -1);
  for (let j = 0; j < nodes.length; j++) {
    for (let i = 0; i < j; i++) {
      if (nodes[i].chunk.offsetSec >= nodes[j].chunk.offsetSec) continue;
      if (!fits(nodes[i], nodes[j])) continue;
      if (best[i] + 1 > best[j]) {
        best[j] = best[i] + 1;
        prev[j] = i;
      }
    }
  }
  let end = -1;
  for (let j = 0; j < nodes.length; j++) if (end < 0 || best[j] > best[end]) end = j;
  const chain: { chunk: Chunk; pos: number }[] = [];
  for (let j = end; j >= 0; j = prev[j]) chain.unshift(nodes[j]);
  return chain;
}

/** 全体で探す（従来の探し方）。区切りで探せないときの予備 */
function findWhole(fp: Fingerprint, track: TrackIndex): SpeechMatch | null {
  const whole = findClipInTrack(fp, track, { maxMatches: 1 })[0] ?? findClipInTrack(fp, track, NEAR_MISS_OPTIONS)[0];
  return whole ? { startSec: whole.startSec, endSec: whole.startSec + fp.durationSec, foundRatio: 1, method: "whole", longestMissingSec: 0 } : null;
}

/**
 * セリフの声（8kHz モノラル）が提出動画の音（索引）のどこにあるか。見つからなければ null。
 * 区切りごとに探すのを先にする（全体で探すと、文の間を詰めたときに一部の文だけで一致して、始まりを取りちがえることがある）。
 * 区切りでそろわなかったときだけ、全体で探す。
 */
export function findSpeechInTrack(speech: Float32Array, track: TrackIndex): SpeechMatch | null {
  const fp = fingerprint(speech);
  const sr = FINGERPRINT_SAMPLE_RATE;
  const pieces = splitChunks(fp.durationSec);
  if (pieces.length < 2) return findWhole(fp, track); // 1区切りしかない短いセリフは、全体で探す
  const chunks: Chunk[] = pieces.map((c) => {
    const part = speech.subarray(Math.floor(c.offsetSec * sr), Math.ceil((c.offsetSec + c.durationSec) * sr));
    const found = findClipInTrack(fingerprint(part), track, { maxMatches: CANDIDATES_PER_CHUNK, minScore: CHUNK_MIN_SCORE });
    return { ...c, candidates: found.map((m) => m.startSec) };
  });
  const chain = longestChain(chunks);
  const foundRatio = chain.length / chunks.length;
  if (chain.length === 0 || foundRatio < MIN_FOUND_RATIO) return findWhole(fp, track);

  const first = chain[0];
  const last = chain[chain.length - 1];
  // 頭や終わりの区切りが見つからなかったときは、もとの長さぶんを足して見積もる
  const startSec = Math.max(0, first.pos - first.chunk.offsetSec);
  const tailSec = fp.durationSec - (last.chunk.offsetSec + last.chunk.durationSec);
  const endSec = last.pos + last.chunk.durationSec + tailSec;
  const inChain = new Set(chain.map((c) => c.chunk));
  let longestMissingSec = 0;
  let run = 0;
  for (const c of chunks) {
    run = inChain.has(c) ? 0 : run + c.durationSec;
    longestMissingSec = Math.max(longestMissingSec, run);
  }
  return { startSec, endSec, foundRatio, method: "chunks", longestMissingSec };
}
