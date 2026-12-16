# 常駐ワーカーを、いつも最新の版で動かし続ける（start-worker.bat から、ワーカーごとに1つずつ起動される）。
#   1. GitHub から最新を取り込む（git pull）。依存が変わっていれば npm install
#   2. ワーカーを動かす（WORKER_AUTO_UPDATE=1 を付ける。scripts/workerUpdate.ts）
#   3. ワーカーが「新しい版がある」（終了コード 75）で終わったら、1 に戻る。
#      ほかの理由で止まったときも、1分待って起動し直す（窓を閉じれば止まる）
# 2026-12-14、職員が更新を押すまで古い検品が動き続け、直したはずの誤判定が出続けたため。
param(
  [Parameter(Mandatory = $true)][string]$Script,   # npm のスクリプト名（video:inspect-worker / scene:worker）
  [Parameter(Mandatory = $true)][string]$Label     # 窓に出す名前
)

$ErrorActionPreference = "Continue"
$UpdateExitCode = 75
$Root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $Root
$host.UI.RawUI.WindowTitle = "絆ワーカー（$Label）"

function Update-Code {
  # 2つのワーカーが同時に git / npm を動かさないよう、順番に行う
  $mutex = New-Object System.Threading.Mutex($false, "Global\KizunaWorkerUpdate")
  [void]$mutex.WaitOne()
  try {
    $before = (& git rev-parse HEAD) 2>$null
    & git pull --ff-only -q
    if ($LASTEXITCODE -ne 0) {
      Write-Host "  最新の取り込みができませんでした（インターネットを確かめてください）。今の版のまま動かします" -ForegroundColor Yellow
      return
    }
    $after = (& git rev-parse HEAD) 2>$null
    if ($before -ne $after) {
      Write-Host ("  最新にしました: " + (& git rev-parse --short HEAD)) -ForegroundColor Green
      $changed = & git diff --name-only $before $after -- package.json package-lock.json
      if ($changed) {
        Write-Host "  部品が変わったので入れ直します（npm install）"
        & npm install --no-audit --no-fund --loglevel=error
      }
    }
  } finally {
    $mutex.ReleaseMutex()
  }
}

while ($true) {
  Write-Host ""
  Write-Host ("[" + (Get-Date -Format "MM/dd HH:mm") + "] $Label を起動します") -ForegroundColor Cyan
  Update-Code
  $env:WORKER_AUTO_UPDATE = "1"
  & npm run $Script -- --watch
  $code = $LASTEXITCODE
  if ($code -eq $UpdateExitCode) { continue }
  Write-Host "$Label が止まりました（終了コード $code）。1分後に起動し直します。止めるときはこの窓を閉じてください" -ForegroundColor Yellow
  Start-Sleep -Seconds 60
}
