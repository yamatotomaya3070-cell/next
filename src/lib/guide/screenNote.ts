/**
 * 画面の画像・動画は Windows 版で撮っている。Mac や DaVinci の版のちがいで、ボタンの名前や場所がちがうことがある
 * （2026-12-15 の報告: 書き出しの［固定ビットレート］が見当たらず迷った。注釈があれば混乱しにくい）
 */
export const SCREEN_VERSION_NOTE =
  "※ 画面の画像と動画は Windows 版の DaVinci Resolve です。Mac や、DaVinci の版（バージョン）によって、ボタンの名前や場所が少しちがうことがあります。見つからないときは、教科書の手順の「Mac のとき」を見るか、質問してください。";

/** 書き出しの手順に足す、Mac のときの設定 */
export const MAC_EXPORT_NOTE =
  "Mac では［Rate Control］がありません。代わりに［品質］を「制限」にして、右の欄を「600」Kb/s にします。";
