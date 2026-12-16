@echo off
REM このファイルは Shift-JIS（CP932）・CRLF で保存する。UTF-8 や LF だと、cmd が日本語の行を読みちがえてコマンドとして実行してしまう
REM つなぐワークス ワーカー（常駐）
REM このファイルをダブルクリックすると、次の2つのワーカーが別々のウィンドウで動き続けます。
REM   1. YouTube動画生成ワーカー … テーマ入力で登録された動画生成ジョブを処理する
REM   2. 提出動画の検品ワーカー … 利用者が提出した動画を完成見本と自動で照合し、
REM                               明らかな間違いがあれば自動で差し戻す
REM どちらのウィンドウも閉じるとそのワーカーが止まります。開いたままにしてください。
REM どちらも scripts\worker-setup\worker-loop.ps1 の中で動き、新しい版が出ると自分で最新にして起動し直します。
title 絆ワーカー（起動）
cd /d "%~dp0"
echo ================================================
echo  つなぐワークス ワーカー起動
echo  2つのウィンドウが開きます。どちらも閉じないでください。
echo  新しい版が出ると、自動で最新にして起動し直します。
echo ================================================
start "絆ワーカー（提出動画の検品）" powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\worker-setup\worker-loop.ps1" -Script video:inspect-worker -Label 提出動画の検品
title 絆ワーカー（YouTube動画生成）
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\worker-setup\worker-loop.ps1" -Script scene:worker -Label YouTube動画生成
echo.
echo ワーカーが停止しました。何かキーを押すと閉じます。
pause >nul
