// 常駐PCのワーカーが、古いプログラムのまま動き続けないようにする。
//
// 2026-12-14、御所PCの検品ワーカーが12-11の修正前のまま動いていて、提出のたびに先に検品し、
// 直したはずの誤判定を出し続けた（職員が「更新（職員用）.bat」を押すまで直らない作りだった）。
// そこで、ワーカーは手が空いているときに GitHub の main が進んでいないかを確かめ、進んでいれば
// UPDATE_EXIT_CODE で終わる。scripts/worker-setup/worker-loop.ps1 がそれを受けて最新にし、起動し直す。
// WORKER_AUTO_UPDATE=1（worker-loop.ps1 が付ける）のときだけ動く。開発機で手で動かすときは何もしない。
import { spawnSync } from "node:child_process";

/** 「新しい版があるので終わった」ことを worker-loop.ps1 に伝える終了コード */
export const UPDATE_EXIT_CODE = 75;
/** 確かめる間隔（ミリ秒） */
const CHECK_INTERVAL_MS = Number(process.env.WORKER_UPDATE_CHECK_MS) || 10 * 60_000;

let lastCheckAt = 0;

function git(args: string[]): string | null {
  const r = spawnSync("git", args, { encoding: "utf8", timeout: 60_000 });
  if (r.status !== 0) return null;
  return r.stdout.trim();
}

/**
 * main に新しい版があるか（間隔をあけて確かめる。ネットが無いときなどは「無い」とみなし、動き続ける）。
 * 手が空いているとき（処理中の仕事が無いとき）だけ呼ぶ。
 */
export function hasNewerVersion(now = Date.now()): boolean {
  if (process.env.WORKER_AUTO_UPDATE !== "1") return false;
  if (now - lastCheckAt < CHECK_INTERVAL_MS) return false;
  lastCheckAt = now;
  if (git(["fetch", "-q", "origin", "main"]) === null) return false;
  const head = git(["rev-parse", "HEAD"]);
  const remote = git(["rev-parse", "origin/main"]);
  if (!head || !remote || head === remote) return false;
  // 手元が main より先に進んでいる（手で直している最中など）ときは、入れ替えない
  const behind = git(["rev-list", "--count", `HEAD..origin/main`]);
  return behind !== null && Number(behind) > 0;
}

/** 新しい版があれば、知らせて UPDATE_EXIT_CODE で終わる */
export function exitIfNewerVersion(workerName: string): void {
  if (!hasNewerVersion()) return;
  console.log(`${workerName}: 新しい版があるので、いったん終わって最新にします`);
  process.exit(UPDATE_EXIT_CODE);
}
