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
  it("セリフと関係の無い言葉は、決めきれないので職員確認", () => {
    const item = checkEmphasisTelops(windows, [telop("今日の天気", 30), telop("協力できない", 130, 6)]);
    expect(item.status).toBe("unknown");
    expect(item.actual).toContain("今日の天気");
  });
  it("会話の場面が短すぎれば確かめない", () => {
    expect(checkEmphasisTelops([{ scene: 1, startSec: 0, endSec: 10, lines: [] }], []).status).toBe("unknown");
  });
});
