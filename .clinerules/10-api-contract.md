# 10. API 契約（フロント ⇔ GAS）

## 共通仕様

- エンドポイント: `GAS_API_URL`（GAS Webアプリ / POSTのみ）
- リクエスト: `Content-Type: text/plain;charset=utf-8`、body は JSON 文字列。**`token` を必ず含める**（`callGasApi()` が自動付与）
- レスポンス: JSON。`{success:true, ...}` または `{success:false, message:'...'}`
- 認証失敗: `{success:false, authError:true, message:'セッションの有効期限が切れました。再度ログインしてください。'}` → フロントは `GAS_LOGIN_URL` へ遷移
- 想定外の例外: `{success:false, message:'サーバーエラー: ...'}`（`doPost` が捕捉）
- 未知 action: `{success:false, message:'不明なリクエストです: [action]'}`

## 権限ルール

- 教員判定は `教員マスタ` A列のメール一致のみ（`isTeacherEmail(ss, email)`）。フロントの `isTeacher` は表示制御用で信頼しない
- 教員以外の `updateAttendance` / `saveRoomPreset` は `{success:false, message:'教員権限がありません。'}`
- `leavePeerRoom` / `logout` は「token から解決したメール」が在室管理 B列と一致する行のみ削除（他人の行は消せない）

## action 一覧（全10種）

### getInitialData

- req: `{action:'getInitialData'}`
- res: `{success:true, user:{email,name,userClass,isTeacher}, courses:[...], zones:[{id,name,type,x,y,w,h,floor,meetUrl}], avatar: object|null}`
- `courses` 要素: `{courseId, category, dateTime, timestamp, title, teacher, capacity, currentCount, isReserved, isPastDeadline, recruitPeriodText, meetUrl, attendees}`
  - `attendees` は**教員のみ**。要素は `{rowIndex, email, name, attendance, enterTime}`（`rowIndex` は1始まりのシート行番号）。生徒には `[]`
  - 「集中」「特別」で募集期間外、かつ自分が未予約の講座は `courses` に含まれない
  - `courses` は `timestamp` 昇順

### reserveCourse

- req: `{action:'reserveCourse', courseId, userName}`
- res: `{success:true, message:'受講予約が完了しました！'}`
- 失敗: 講座が見つかりません。/ 予約締切（当日朝8:00）を過ぎているため予約できません。/ 現在は募集期間外です。/ すでにこの講座は予約済みです。/ 同じ日時に別の講座をすでに予約しています。/ 定員に達しているため予約できません。
- `LockService`（waitLock 10s）。追記内容は `[予約日時, courseId, email, userName, '予約済', '未確定', '']`

### cancelCourse

- req: `{action:'cancelCourse', courseId}` → 予約台帳 E列を `キャンセル` に変更
- res: `{success:true, message:'予約をキャンセルしました。'}` / 失敗: キャンセル締切（当日朝8:00）を過ぎているため取消できません。 / 有効な予約が見つかりませんでした。

### recordEnterRoom

- req: `{action:'recordEnterRoom', courseId}`
- 予約台帳 G列に初回入室時刻 `HH:mm:ss` を記録（既に値があれば上書きしない）
- res: `{success:true}`（message なし）。対象は「その講座・そのメール・状態が `予約済`」の行のみ

### updateAttendance（教員のみ）

- req: `{action:'updateAttendance', rowIndex:number, status}`
- `status` は `ATTENDANCE_STATUSES = ['未確定','出席','遅刻','欠席']` のみ許可
- res: `{success:true}` / 失敗 `{success:false, message}`
  - 教員権限がありません。 / 出席区分が不正です: [x] / 行番号が不正です: [x] / 指定した行に予約データがありません。 / 「予約済」の行のみ出席を記録できます。
- 検証: `rowIndex >= 2`、行が存在、B列（講座ID）とC列（メール）が非空、E列が `予約済`

### syncPeerRoom

- req: `{action:'syncPeerRoom', peerId, userName}`
- res: `{success:true, peers:[{peerId,email,name}]}`（自分は含まない）
- 既存行は D列を `Date.now()` で更新、新規は行追加。最終更新が120秒超の行は削除
- 自分以外が15名以上なら新規参入は `{success:false, message:'P2P交流ルームの定員（15名）に達しています。', peers:[]}`
- シートが無い／1行目に見出し行が無い場合は `ensureRoomSheet(ss)` が自動で作成・補正する（`{success:false, message:'「在室管理」シートが見つかりません。', peers:[]}` になるのは作成に失敗した場合のみ）

### leavePeerRoom

- req: `{action:'leavePeerRoom', peerId}` → 本人の行を削除。res: `{success:true}`
- ページ離脱時は `sendGasBeacon({action:'leavePeerRoom', peerId})` を使う（`fetch` は破棄される）

### saveRoomPreset（教員のみ）

- req: `{action:'saveRoomPreset', zones:[{id,name,type,x,y,w,h,floor,meetUrl?}]}`
- res: `{success:true, message:'空間レイアウトを更新しました！'}`
- **`meetUrl` が undefined のゾーンは「空間設定」I列の既存値を保持**（部屋IDで突き合わせ）。空文字を明示した場合のみクリア
  - プリセット定義は意図的に `meetUrl` を持たせていない（適用で専用URLが消えないように）
- `zones` が空 → `{success:false, message:'保存する部屋（ゾーン）が指定されていません。'}`

### saveAvatar

- req: `{action:'saveAvatar', avatar:{...}}` → JSON文字列化して「アバター設定」B列に保存
- res: `{success:true}` / 失敗 `{success:false, message}`

### logout

- req: `{action:'logout', peerId?}` → `AUTH_<token>` 削除。`peerId` があれば在室行も削除
- res: `{success:true}`

## フロント実装ルール

- GAS 呼び出しは `callGasApi()` のみ。`fetch` を直接書かない
- `callGasApi()` は `authError` を処理して throw、通信/解析エラーは alert + throw。**呼び出し側は `res.success` を必ず判定**し、失敗を握り潰さない
- 座標・チャット・リアクション・メディアは GAS に送らない（PeerJS のみ）
