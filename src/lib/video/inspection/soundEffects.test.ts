import { describe, expect, it } from "vitest";
import { checkSoundEffects } from "./soundEffects";

describe("checkSoundEffects", () => {
  it("強調テロップのたびに効果音が鳴っていれば合格", () => {
    const item = checkSoundEffects({ hits: [{ name: "ポン_テロップが出るとき", atSec: 36 }, { name: "キラーン_大事な所", atSec: 217 }], telopStarts: [36.5, 216], bodySec: 340 });
    expect(item.status).toBe("pass");
    expect(item.actual).toContain("ポン_テロップが出るとき");
  });
  it("聞き取れなければ、差し戻さず職員確認", () => {
    const item = checkSoundEffects({ hits: [], telopStarts: [36], bodySec: 340 });
    expect(item.status).toBe("unknown");
  });
  it("強調テロップの所で聞き取れなければ職員確認（時刻を出す）", () => {
    const item = checkSoundEffects({ hits: [{ name: "ポン", atSec: 100 }], telopStarts: [36], bodySec: 340 });
    expect(item.status).toBe("unknown");
    expect(item.actual).toContain("36秒");
  });
  it("鳴らしすぎは職員確認", () => {
    const hits = Array.from({ length: 40 }, (_, i) => ({ name: "ポン", atSec: i * 5 }));
    const item = checkSoundEffects({ hits, telopStarts: [], bodySec: 200 });
    expect(item.status).toBe("unknown");
    expect(item.actual).toContain("鳴らしすぎ");
  });
});
