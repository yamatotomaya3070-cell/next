import { describe, expect, it } from "vitest";
import { checkEmphasisTelops, groupTelops, type EmphasisTelop, type TelopWindow } from "./emphasisTelop";

const windows: TelopWindow[] = [
  { scene: 2, startSec: 20, endSec: 80, lines: ["みんなが得するはずなのに、みんなで損してしまう", "それが囚人のジレンマです"] },
  { scene: 6, startSec: 120, endSec: 180, lines: ["相手を信じきれないと、協力できない"] },
];
const telop = (text: string, startSec: number, scene = 2): EmphasisTelop => ({ text, startSec, endSec: startSec + 3, scene });

describe("groupTelops", () => {
  it("続けて同じ文字が読めた所を1つにまとめ、会話の場面の外は数えない", () => {
    const frames = [
      { atSec: 30, text: "みんなで損する？" },
      { atSec: 32, text: "みんなで損する?" },
      { atSec: 34, text: "" },
      { atSec: 100, text: "図の見出し" },
      { atSec: 130, text: "協力できない" },
    ];
    const g = groupTelops(windows, frames, 2);
    expect(g.map((t) => t.text)).toEqual(["みんなで損する？", "協力できない"]);
    expect(g[0].endSec).toBe(32);
  });
  it("一度でも真ん中に出ていれば、そのテロップは真ん中とみなす", () => {
    const g2 = groupTelops(windows, [
      { atSec: 30, text: "協力", position: "top" as const },
      { atSec: 32, text: "協力", position: "middle" as const },
    ], 2);
    expect(g2).toHaveLength(1);
    expect(g2[0].position).toBe("middle");
  });
});

describe("checkEmphasisTelops", () => {
  it("回数・長さ・中身がよければ合格", () => {
    expect(checkEmphasisTelops(windows, [telop("みんなで損する？", 30), telop("協力できない", 130, 6)]).status).toBe("pass");
  });
  it("1つも無ければ差し戻し", () => {
    const item = checkEmphasisTelops(windows, []);
    expect(item.status).toBe("fail");
    expect(item.message).toContain("見つかりません");
  });
  it("長すぎれば差し戻し", () => {
    const item = checkEmphasisTelops(windows, [telop("みんなが得するはずなのにみんなで損してしまうのです", 30), telop("協力できない", 130, 6)]);
    expect(item.status).toBe("fail");
    expect(item.message).toContain("10文字");
  });
  it("台本のどこにも無い言葉は差し戻し", () => {
    const item = checkEmphasisTelops(windows, [telop("今日の天気", 30), telop("協力できない", 130, 6)]);
    expect(item.status).toBe("fail");
    expect(item.message).toContain("今日の天気");
  });
  it("2行のテロップで、1行だけ台本に無い言葉でも差し戻し（2026-12-15「囚人のジレンマ／あいうえお」）", () => {
    const item = checkEmphasisTelops(windows, [telop("囚人のジレンマ\nあいうえお", 30), telop("協力できない", 130, 6)]);
    expect(item.status).toBe("fail");
    expect(item.message).toContain("「あいうえお」");
    expect(item.message).not.toContain("「囚人のジレンマ」");
  });
  it("文字認識が1行で返した「囚人のジレンマ あいうえお」でも、台本に無い言葉を差し戻す（2026-12-18 本番で見逃し）", () => {
    const script = ["囚人のジレンマというのは、みんなが得する道があるのに", "相手を信じきれないと、協力できないということです"];
    const item = checkEmphasisTelops(windows, [telop("囚人のジレンマ あいうえお", 30), telop("協力できない", 130, 6)], script);
    expect(item.status).toBe("fail");
    expect(item.message).toContain("「あいうえお」");
    expect(item.message).not.toContain("「囚人のジレンマ」");
  });
  it("よくある2文字（「いう」など）が台本と重なるだけでは、台本の言葉とみなさない", () => {
    const script = ["それはどういうことかというと、という話です", "協力できない"];
    const item = checkEmphasisTelops(windows, [telop("あいうえお", 30), telop("協力できない", 130, 6)], script);
    expect(item.status).toBe("fail");
    expect(item.message).toContain("「あいうえお」");
  });
  it("台本の言葉を言い換えた問いかけは、台本の言葉とみなす", () => {
    const script = ["どうして協力できないんでしょう", "相手を信じきれないと、協力できない"];
    const item = checkEmphasisTelops(windows, [telop("なぜ協力できない？", 30), telop("協力できない", 130, 6)], script);
    expect(item.message ?? "").not.toContain("台本に無い言葉");
  });
  it("台本にはあるが、その場面のセリフには無い言葉は、決めきれないので職員確認", () => {
    const item = checkEmphasisTelops(windows, [telop("協力できない", 30), telop("協力できない", 130, 6)]);
    expect(item.status).toBe("unknown");
    expect(item.actual).toContain("職員が確認");
  });
  it("位置と台本に無い言葉は、まとめて伝える（2026-12-15 の 0:37「囚人のジレンマ／あいうえお」を真ん中に置いた動画）", () => {
    const item = checkEmphasisTelops(windows, [{ ...telop("囚人のジレンマ\nあいうえお", 30), position: "middle" }, telop("協力できない", 130, 6)]);
    expect(item.status).toBe("fail");
    expect(item.message).toContain("画面の上に出してください");
    expect(item.message).toContain("「あいうえお」");
  });
  it("画面の真ん中に出ていれば差し戻し", () => {
    const item = checkEmphasisTelops(windows, [{ ...telop("みんなで損する？", 30), position: "middle" }, telop("協力できない", 130, 6)]);
    expect(item.status).toBe("fail");
    expect(item.message).toContain("画面の上に出してください");
  });
  it("台本を渡せば、ほかの場面の言葉も台本の言葉として扱う", () => {
    const item = checkEmphasisTelops(windows, [telop("長期的な視点", 30), telop("協力できない", 130, 6)], ["何より長期的な視点です", "相手を信じきれないと、協力できない"]);
    expect(item.message ?? "").not.toContain("台本に無い言葉");
  });
  it("会話の場面が短すぎれば確かめない", () => {
    expect(checkEmphasisTelops([{ scene: 1, startSec: 0, endSec: 10, lines: [] }], []).status).toBe("unknown");
  });
});
