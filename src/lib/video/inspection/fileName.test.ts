import { describe, expect, it } from "vitest";
import { checkFileName } from "./fileName";

describe("checkFileName", () => {
  it("依頼どおりの名前なら合格", () => {
    expect(checkFileName("video_利用者 花子.mp4").status).toBe("pass");
    expect(checkFileName("VIDEO_hanako.MP4").status).toBe("pass");
  });
  it("拡張子が無ければ不合格で、.mp4 を付けるよう知らせる", () => {
    const item = checkFileName("video_利用者 花子");
    expect(item.status).toBe("fail");
    expect(item.message).toContain(".mp4");
  });
  it("先頭が video_ でなければ不合格", () => {
    const item = checkFileName("花子_完成.mp4");
    expect(item.status).toBe("fail");
    expect(item.message).toContain("video_");
  });
  it("名前が分からなければ職員確認", () => {
    expect(checkFileName(null).status).toBe("unknown");
  });
});
