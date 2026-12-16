/**
 * 効果音の検品の実行（ffmpeg に依存するためワーカー側に置く）。
 * 支給素材の効果音（素材/効果音/*.wav）を、提出動画の音の中から音の指紋で探し、
 * src/lib/video/inspection/soundEffects.ts で判定する（差し戻しはしない。職員確認用の一覧）。
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fingerprint, findClipInTrack, type TrackIndex } from "../../src/lib/audio/fingerprint";
import { checkSoundEffects, type SoundEffectHit } from "../../src/lib/video/inspection/soundEffects";
import type { CheckItem } from "../../src/lib/video/inspection/types";
import { decodePcmMono8k } from "./pcm";
import { readZipEntries } from "./unzip";

const SOUND_EFFECT = /(^|\/)効果音\/([^/]+)\.wav$/;
/**
 * 一致とみなす下限。効果音の入っていない完成見本で、BGM などを取りちがえた一致は 0.47 まで、
 * 効果音を入れた提出では 0.5〜0.8 だった（2026-12-15、囚人のジレンマで実測）
 */
const MIN_SCORE = 0.5;
/** 同じ効果音を何回まで探すか */
const MAX_PER_EFFECT = 40;

export function runSoundEffectCheck(input: {
  workdir: string;
  assetsZip: Buffer;
  index: TrackIndex;
  telopStarts: number[];
  bodySec: number;
}): { check: CheckItem; hits: SoundEffectHit[] } {
  const hits: SoundEffectHit[] = [];
  readZipEntries(input.assetsZip, (n) => SOUND_EFFECT.test(n)).forEach((e, i) => {
    const name = SOUND_EFFECT.exec(e.name)![2];
    const file = join(input.workdir, `se_${i}.wav`);
    writeFileSync(file, e.data);
    const fp = fingerprint(decodePcmMono8k(file, input.workdir));
    for (const m of findClipInTrack(fp, input.index, { maxMatches: MAX_PER_EFFECT, minScore: MIN_SCORE, minCoverage: 0.3 })) {
      hits.push({ name, atSec: m.startSec });
    }
  });
  return { check: checkSoundEffects({ hits, telopStarts: input.telopStarts, bodySec: input.bodySec }), hits };
}
