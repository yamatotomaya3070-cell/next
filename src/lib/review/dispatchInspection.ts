// 提出されたら、すぐに GitHub Actions の検品（.github/workflows/inspect-submissions.yml）を起動する。
//
// 検品は10分ごとの定期実行で動かすつもりだったが、GitHub の定期実行は混んでいると大きく遅れ、
// 実際には1日に数回しか動かなかった（2026-12-09: 提出から結果まで 2時間16分。
// 利用者は「レビューが届かない」と思ってファイル名を変えて出し直した）。
// 定期実行は取りこぼしの拾い直しとして残し、提出のたびに workflow_dispatch で起動する。
//
// 必要な環境変数（Vercel）:
//   GITHUB_INSPECT_DISPATCH_TOKEN … このリポジトリの Actions に書き込める fine-grained token
//   GITHUB_INSPECT_REPO           … owner/name（省略時は本番のリポジトリ）
// token が無ければ何もしない（定期実行だけで動く。提出は止めない）。

const DEFAULT_REPO = "yamatotomaya3070-cell/next";
const WORKFLOW_FILE = "inspect-submissions.yml";
const REF = "main";
const TIMEOUT_MS = 10_000;

export type DispatchResult = "dispatched" | "skipped_no_token" | "failed";

export async function dispatchInspection(fetchImpl: typeof fetch = fetch): Promise<DispatchResult> {
  const token = process.env.GITHUB_INSPECT_DISPATCH_TOKEN;
  if (!token) {
    console.info("[inspect] GITHUB_INSPECT_DISPATCH_TOKEN が無いので、検品は定期実行を待ちます");
    return "skipped_no_token";
  }
  const repo = process.env.GITHUB_INSPECT_REPO || DEFAULT_REPO;
  try {
    const res = await fetchImpl(`https://api.github.com/repos/${repo}/actions/workflows/${WORKFLOW_FILE}/dispatches`, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ref: REF }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 204) return "dispatched";
    console.error(`[inspect] 検品の起動に失敗しました（HTTP ${res.status}）: ${(await res.text()).slice(0, 300)}`);
    return "failed";
  } catch (err) {
    console.error("[inspect] 検品の起動に失敗しました（定期実行で拾い直します）:", err);
    return "failed";
  }
}
