import { describe, expect, test } from "vitest";
import { buildTrackIndex, fingerprint, FINGERPRINT_SAMPLE_RATE } from "./fingerprint";
import { findSpeechInTrack } from "./findSpeech";

const SR = FINGERPRINT_SAMPLE_RATE;

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/** 声っぽい信号（fingerprint.test.ts と同じ作り） */
function voiceLike(seconds: number, seed: number): Float32Array {
  const rand = rng(seed);
  const n = Math.round(seconds * SR);
  const out = new Float32Array(n);
  let f0 = 120 + rand() * 120;
  let phase = 0;
  for (let i = 0; i < n; i++) {
    if (i % 800 === 0) f0 = Math.max(90, Math.min(300, f0 + (rand() - 0.5) * 40));
    phase += (2 * Math.PI * f0) / SR;
    let v = 0;
    for (let h = 1; h <= 8; h++) v += Math.sin(phase * h + h) / h;
    out[i] = v * 0.25 + (rand() - 0.5) * 0.02;
  }
  return out;
}

const silence = (seconds: number) => new Float32Array(Math.round(seconds * SR));

function concat(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

// 3つの文を、文の間に 1.2秒の沈黙をはさんで話した1つのセリフ（録ったままの声）
const s1 = voiceLike(3, 101);
const s2 = voiceLike(3.5, 102);
const s3 = voiceLike(3, 103);
const rawLine = concat([s1, silence(1.2), s2, silence(1.2), s3]);
const other = voiceLike(6, 200);
const index = (track: Float32Array) => buildTrackIndex(fingerprint(track));

describe("findSpeechInTrack", () => {
  test("そのまま入っていれば見つかる", () => {
    const m = findSpeechInTrack(rawLine, index(concat([other, silence(1), rawLine, silence(1), other])));
    expect(m).not.toBeNull();
    expect(m!.startSec).toBeCloseTo(7, 0);
  });

  test("セリフの中の文の間を詰めてあっても見つかり、終わりは詰めた分だけ手前になる", () => {
    // 依頼書どおり文の間を 0.25秒に詰めた提出（2026-12-09 の報告で、この形を見落としていた）
    const tightened = concat([s1, silence(0.25), s2, silence(0.25), s3]);
    const m = findSpeechInTrack(rawLine, index(concat([other, silence(1), tightened, silence(1), other])));
    expect(m).not.toBeNull();
    expect(m!.startSec).toBeCloseTo(7, 0);
    expect(m!.endSec).toBeLessThan(7 + rawLine.length / SR - 1);
    expect(m!.longestMissingSec).toBeLessThan(3);
  });

  test("セリフをまるごと切ってあれば見つからない", () => {
    expect(findSpeechInTrack(rawLine, index(concat([other, silence(1), voiceLike(9, 300), silence(1), other])))).toBeNull();
  });

  test("途中の文をまるごと切ってあれば、見つからない部分の長さが出る", () => {
    const cutMiddle = concat([s1, silence(0.25), s3]);
    const m = findSpeechInTrack(rawLine, index(concat([other, silence(1), cutMiddle, silence(1), other])));
    expect(m).not.toBeNull();
    expect(m!.longestMissingSec).toBeGreaterThanOrEqual(3);
  });
});
