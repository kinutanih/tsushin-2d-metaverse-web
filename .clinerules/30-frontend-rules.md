# 30. フロントエンド（index.html）実装ルール

## 構成

- 単一ファイル。`<style>` → `<body>` → `<script>` の順。ビルド不要、npm 不使用
- 依存は CDN の PeerJS のみ: `<script src="https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js"></script>`（バージョンは固定。`https://unpkg.com` だけの書き方は不可）
- 設定定数は `<script>` 冒頭の `GAS_API_URL` / `GAS_LOGIN_URL`
- 主要な状態: `appData`（`user` / `courses`）、`zones`、`currentFloor`、`myAvatar`、`authToken`、`peer`、`myPeerId`、`dataConns`、`remoteUsers`、`localStream`、`myCurrentZoneId`、`syncIntervalId`、`isSyncing`

## GAS 呼び出し

- `callGasApi(payload)` のみを使う（token 自動付与・`authError` 処理・例外 throw を集約）
- **必ず `res.success` を確認**し、失敗時は `alert` または `addDanmaku` で通知して UI 状態を戻す（失敗を握り潰さない）
- ページ離脱の通知は `sendGasBeacon()`（`navigator.sendBeacon` / `text/plain`）。`beforeunload` で `fetch` を呼ばない
- 座標同期・チャット・リアクション・メディアは PeerJS のみ。GAS に送らない

## PeerJS / P2P

- 初期化は `initP2P()`（`peer` があれば何もしない）。`typeof Peer !== 'function'` なら通知して中止
- ICE: `{ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }`
- 在室同期: `syncIntervalId = setInterval(syncRoomWithGAS, 45000)`。`handleLogout()` で `clearInterval(syncIntervalId)` → `peer.destroy()` → `peer = null; myPeerId = ''`
- `syncRoomWithGAS()` は `isSyncing` ガードで多重実行を防ぐ。`(res.peers || []).forEach(...)` で安全に反復
- **接続の一本化**: 在室一覧の相手には `peer.connect()` を試みる（双方が張るので2本開くことがある）。`open` 時に既存の接続があれば、**両端で同じ値になる `conn.connectionId` が小さい方を残し、もう一方を閉じる**（`dataConns[peer]` を先に差し替えてから旧を閉じる）。接続試行は `pendingConns`（`{conn, at}`）で30秒管理し、`open`/`close`/`error` で解放
- `conn.on('close')` は `if (dataConns[conn.peer] !== conn) return;` で**差し替わった接続の状態を消さない**
- `peer.on('disconnected')` → `peer.reconnect()`（シグナリング切断の回復）
- 座標送信は `sendMyState()`（`type:'pos'`）。送信内容: `name=getDisplayName()`, `isTeacher`, `x, y, dirX, dirY, floor, zoneId, avatar`。移動中は4フレーム毎、**静止中も120フレーム（約2秒）毎に再送**
- 受信側の表示名は **送信者の `avatar.nickname` 優先**、無ければ `data.name`（`setupDataConn` の `pos` 処理）
- メディアは `callPeerMedia(peerId, stream)`（送出コールは `outgoingMediaCalls` に保持）＋ `handleMediaCall(call)`（受信コールは `incomingMediaCalls`）。`stopLocalMedia()` は送出コールを閉じ、`{type:'media-off'}` をブロードキャストして相手側タイルも消す。`getDisplayMedia()` 不可端末向けに「📷 カメラ」を用意
- カメラは `toggleCamera()` → `startCamera(deviceId)`、切替は `switchCamera()`（`camDevices`/`camDeviceIndex`/`cameraFacing` を保持）。映像は `getUserMedia({video, audio:false})`、マイクは `getUserMedia({audio:true, video:false})` の**別リクエスト**にして、マイクが無いPCでも映像だけ配信できるようにする。`facingMode` の exact 指定が失敗したら制約なし（端末の既定カメラ）へフォールバックする（PC の Web カメラ未認識対策）。自タイルのラベルは `updateSelfTileLabel()`（インカメラ／アウトカメラ／画面共有）
- 映像タイルの拡大表示は**アプリ内オーバーレイ**（`#video-zoom`、`.canvas-wrapper` 内 `position:absolute; inset:0; z-index:30`）。ブラウザの `requestFullscreen()` は使わない（iOS 非対応・UI が端末でバラつくため）。各タイル右上の「⛶」ボタンで `openVideoZoom(id)`、閉じるのは「✕ 閉じる」/ ESC（`closeVideoZoom()`）。ダブルタップでは開かない（誤操作防止）
- 拡大中の状態は `zoomTileId` の1変数で管理。`syncVideoZoom()` が元タイルの `srcObject`/`muted`/ラベルを拡大側へコピーする（`addVideoTile` で同一 id 更新時、`updateSelfTileLabel()`、`applyLocalStream()` から呼ぶ）。`removeVideoTile(id)` と `updateAudioVideoVisibility()` の非表示分岐で該当タイルの拡大を自動で閉じる。`applyLocalStream()` は自分を拡大中なら切替後も開き直す
- 弾幕は `drawDanmakuLayer(ctx, w, h, clearFirst)` でメインキャンバス（`clearFirst=false`）と拡大用の透過キャンバス `#zoom-danmaku`（`clearFirst=true`、y はキャンバス高さに比例スケール）の両方へ描く。`gameLoop` は拡大中だけ `#zoom-danmaku` にも描画する。チャット入力バーは `.canvas-wrapper` の外なので拡大中もそのまま使える
- `peer.on('error')` は `peer-unavailable` を無視（相手退室時にも発火するため）。それ以外は弾幕で通知
- デバッグ: `?debug=1` のときだけ右上に `myPeerId` / `dataConns` / `remoteUsers` / 最終同期結果を表示（`ensureDebugOverlay` / `updateDebugOverlay`）

## 表示名と本名の使い分け（重要）

- 2D空間・弾幕・チャット送信者名 → `getDisplayName()`（`myAvatar.nickname` 優先、空なら本名）
- 予約（`userName`）・出席・アバター保存 → `appData.user.name`（本名）
- **他人の画面に出る名前は必ず `getDisplayName()` 経由**。本名を直接 `sendMyState` に載せない

## ゾーン・フロア

- `zones` は `{id, name, type, x, y, w, h, floor, meetUrl}`。`type:'Meet'` は青枠＋Meetリンク、`'P2P'` は緑枠＋音声/カメラ
- 現在地判定は `gameLoop()` 内でゾーン矩形から `myCurrentZoneId` を算出。どの矩形にも入らなければ `'corridor'`
- 階層切替（`changeFloor`）時は `myCurrentZoneId = 'corridor'` にリセット
- プリセット適用（`applyPreset`）は **`meetUrl` を送らない**（GAS が既存値を保持）。成功後ローカルでも既存の `meetUrl` を引き継ぐ
- 描画は `requestAnimationFrame` の `gameLoop()`。キャラクター・名札は `ctx.roundRect` を使う（古い iPad では未対応＝既知の課題）

## UI/UX 規約

- モバイルファースト。タップで移動、ピンチ/＋−ボタンでズーム、左上に階数ボタン
- 入力欄は 16px 以上（iOS の自動ズーム防止）
- 破壊的操作（プリセット適用など）は `confirm()` で確認する
- 通知色: エラー `#dc2626`、成功 `#059669`、主色 `#2563eb`
- モーダルは開閉で状態を戻す（`openAvatarModal` / `closeAvatarModal` の対を保つ）
