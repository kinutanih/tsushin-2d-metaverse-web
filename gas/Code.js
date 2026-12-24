const SPREADSHEET_ID = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
// ★ここにあなたのGitHub PagesのURLを入れてください（末尾に / をつける）
const GITHUB_PAGES_URL = "https://kinutanih.github.io/tsushin-2d-metaverse-web/";

/**
 * 初期アクセス（SSO認証後に一時トークンを発行してGitHub Pagesへ自動転送）
 */
function doGet(e) {
  const email = Session.getActiveUser().getEmail();
  if (!email) {
    return HtmlService.createHtmlOutput('<h3>学校のGoogleアカウントでログインしてからアクセスしてください。</h3>');
  }

  const token = Utilities.getUuid();
  CacheService.getScriptCache().put('AUTH_' + token, email, 21600);

  const redirectUrl = GITHUB_PAGES_URL + '?token=' + encodeURIComponent(token);
    const html = '<!DOCTYPE html><html><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1.0">' +
    '</head><body style="font-family:sans-serif;text-align:center;padding:60px 20px;background:#f3f4f6;">' +
    '<div style="background:white;max-width:400px;margin:0 auto;padding:30px;border-radius:12px;box-shadow:0 2px 6px rgba(0,0,0,0.1);">' +
    '<h2 style="font-size:1.2rem;margin-bottom:12px;color:#1f2937;">学校アカウント認証完了</h2>' +
    '<p style="font-size:0.9rem;color:#4b5563;margin-bottom:24px;">ログインユーザー: ' + email + '</p>' +
    '<a href="' + redirectUrl + '" target="_top" style="display:block;background:#2563eb;color:white;padding:16px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:1rem;">2Dメタバース教室へ入る</a>' +
    '</div></body></html>';

  return HtmlService.createHtmlOutput(html).setTitle('ログイン中...');
}


/**
 * GitHub Pages（外部フロントエンド）からのAPIリクエスト受付窓口
 */
function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    const token = req.token || '';
    const email = CacheService.getScriptCache().get('AUTH_' + token);

    if (!email) {
      return createJsonResponse({ success: false, authError: true, message: 'セッションの有効期限が切れました。再度ログインしてください。' });
    }
    // アクセスごとに有効期限を6時間延長
    CacheService.getScriptCache().put('AUTH_' + token, email, 21600);

    let result;
    switch (req.action) {
      case 'getInitialData':
        result = getInitialDataByEmail(email);
        break;
      case 'reserveCourse':
        result = reserveCourseByEmail(email, req.courseId, req.userName);
        break;
      case 'cancelCourse':
        result = cancelCourseByEmail(email, req.courseId);
        break;
      case 'recordEnterRoom':
        recordEnterRoomByEmail(email, req.courseId);
        result = { success: true };
        break;
      case 'updateAttendance':
        result = updateAttendanceByEmail(email, req.rowIndex, req.status);
        break;
      case 'syncPeerRoom':
        result = syncPeerRoomByEmail(email, req.peerId, req.userName);
        break;
      case 'leavePeerRoom':
        leavePeerRoom(req.peerId, email);
        result = { success: true };
        break;
      case 'saveRoomPreset':
        result = saveRoomPresetByEmail(email, req.zones);
        break;
      case 'saveAvatar':
        result = saveAvatarByEmail(email, req.avatar);
        break;
      case 'logout':
        CacheService.getScriptCache().remove('AUTH_' + token);
        if (req.peerId) leavePeerRoom(req.peerId, email);
        result = { success: true };
        break;
      default:
        result = { success: false, message: '不明なリクエストです: [' + req.action + ']' };
    }
    return createJsonResponse(result);

  } catch (err) {
    return createJsonResponse({ success: false, message: 'サーバーエラー: ' + err.message });
  }
}

function createJsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getInitialDataByEmail(email) {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const now = new Date();

  let userName = email.split('@')[0];
  let userClass = '';
  let isTeacher = false;

  const teacherSheet = ss.getSheetByName('教員マスタ');
  if (teacherSheet) {
    const tData = teacherSheet.getDataRange().getValues();
    for (let i = 1; i < tData.length; i++) {
      if (String(tData[i][0]).trim() === email) {
        isTeacher = true;
        if (tData[i][1]) userName = String(tData[i][1]);
        break;
      }
    }
  }

  const studentSheet = ss.getSheetByName('生徒マスタ');
  if (studentSheet && !isTeacher) {
    const sData = studentSheet.getDataRange().getValues();
    for (let i = 1; i < sData.length; i++) {
      if (String(sData[i][0]).trim() === email) {
        if (sData[i][1]) userName = String(sData[i][1]);
        if (sData[i][2]) userClass = String(sData[i][2]);
        break;
      }
    }
  }

  const scheduleSheet = ss.getSheetByName('時間割');
  const reserveSheet = ss.getSheetByName('予約台帳');
  if (!scheduleSheet || !reserveSheet) {
    throw new Error('「時間割」または「予約台帳」シートが見つかりません。');
  }

  const scheduleData = scheduleSheet.getDataRange().getValues();
  const reserveData = reserveSheet.getDataRange().getValues();

  const courses = [];
  for (let i = 1; i < scheduleData.length; i++) {
    const row = scheduleData[i];
    if (!row[0]) continue;

    const courseId = String(row[0]).trim();
    const category = String(row[1] || '平常').trim();
    const startDate = new Date(row[2]);
    if (isNaN(startDate.getTime())) continue;

    const dateTimeStr = Utilities.formatDate(startDate, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm');
    const title = String(row[3] || '');
    const teacher = String(row[4] || '');
    const capacity = Number(row[5]) || 0;
    const meetUrl = String(row[6] || '');
    const recruitStart = row[7] ? new Date(row[7]) : null;
    const recruitEnd = row[8] ? new Date(row[8]) : null;

    let isVisibleToStudent = true;
    let recruitPeriodText = '';
    if (category === '集中' || category === '特別') {
      if (recruitStart && !isNaN(recruitStart.getTime()) && now < recruitStart) isVisibleToStudent = false;
      if (recruitEnd && !isNaN(recruitEnd.getTime()) && now > recruitEnd) isVisibleToStudent = false;
      if (recruitStart && recruitEnd && !isNaN(recruitStart.getTime()) && !isNaN(recruitEnd.getTime())) {
        recruitPeriodText = '募集: ' + Utilities.formatDate(recruitStart, 'Asia/Tokyo', 'MM/dd HH:mm') + ' 〜 ' + Utilities.formatDate(recruitEnd, 'Asia/Tokyo', 'MM/dd HH:mm');
      }
    }

    const deadline = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate(), 8, 0, 0);
    const isPastDeadline = now >= deadline;

    let currentCount = 0;
    let isReserved = false;
    const attendees = [];

    for (let j = 1; j < reserveData.length; j++) {
      if (String(reserveData[j][1]).trim() === courseId && reserveData[j][4] === '予約済') {
        currentCount++;
        const rEmail = String(reserveData[j][2]).trim();
        const rName = String(reserveData[j][3] || rEmail);
        const attStatus = String(reserveData[j][5] || '未確定');
        const enterTime = reserveData[j][6] ? String(reserveData[j][6]) : '';

        if (rEmail === email) isReserved = true;
        if (isTeacher) {
          attendees.push({ rowIndex: j + 1, email: rEmail, name: rName, attendance: attStatus, enterTime: enterTime });
        }
      }
    }

    if (!isTeacher && !isVisibleToStudent && !isReserved) continue;

    courses.push({
      courseId, category, dateTime: dateTimeStr, timestamp: startDate.getTime(),
      title, teacher, capacity, currentCount, isReserved, isPastDeadline,
      recruitPeriodText, meetUrl, attendees: isTeacher ? attendees : []
    });
  }

  courses.sort(function(a, b) { return a.timestamp - b.timestamp; });

  // 空間設定シートの読み込み（なければデフォルト2部屋）
  let zones = [
    { id: 'Z01', name: '大講義室（Google Meet）', type: 'Meet', x: 100, y: 120, w: 500, h: 420, floor: '1F', meetUrl: '' },
    { id: 'Z02', name: '談話室（P2P交流）', type: 'P2P', x: 660, y: 120, w: 500, h: 420, floor: '1F', meetUrl: '' }
  ];
  const spaceSheet = ss.getSheetByName('空間設定');
  if (spaceSheet) {
    const spData = spaceSheet.getDataRange().getValues();
    const loadedZones = [];
    for (let i = 1; i < spData.length; i++) {
      if (!spData[i][0]) continue;
      loadedZones.push({
        id: String(spData[i][0]).trim(),
        name: String(spData[i][1] || '部屋'),
        type: String(spData[i][2] || 'P2P').trim(),
        x: Number(spData[i][3]) || 0,
        y: Number(spData[i][4]) || 0,
        w: Number(spData[i][5]) || 150,
        h: Number(spData[i][6]) || 150,
        floor: String(spData[i][7] || '1F').trim(),
        meetUrl: String(spData[i][8] || '').trim()
      });
    }
    if (loadedZones.length > 0) zones = loadedZones;
  }

  // 保存済みアバター設定の読み込み（どの端末でも同じアカウントなら同期）
  let savedAvatar = null;
  const avatarSheet = ss.getSheetByName('アバター設定');
  if (avatarSheet) {
    const avData = avatarSheet.getDataRange().getValues();
    for (let i = 1; i < avData.length; i++) {
      if (String(avData[i][0]).trim() === email && avData[i][1]) {
        try { savedAvatar = JSON.parse(avData[i][1]); } catch (e) {}
        break;
      }
    }
  }

  return { success: true, user: { email, name: userName, userClass, isTeacher }, courses: courses, zones: zones, avatar: savedAvatar };
}


function reserveCourseByEmail(email, courseId, userName) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const scheduleSheet = ss.getSheetByName('時間割');
    const reserveSheet = ss.getSheetByName('予約台帳');
    const now = new Date();

    const scheduleData = scheduleSheet.getDataRange().getValues();
    let targetCourse = null;
    const courseTimeMap = {};

    for (let i = 1; i < scheduleData.length; i++) {
      const cId = String(scheduleData[i][0]).trim();
      if (!cId) continue;
      const sDate = new Date(scheduleData[i][2]);
      const dateStr = Utilities.formatDate(sDate, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm');
      courseTimeMap[cId] = dateStr;

      if (cId === String(courseId).trim()) {
        targetCourse = {
          category: String(scheduleData[i][1] || '平常').trim(),
          startDate: sDate,
          dateStr: dateStr,
          capacity: Number(scheduleData[i][5]) || 0,
          recruitStart: scheduleData[i][7] ? new Date(scheduleData[i][7]) : null,
          recruitEnd: scheduleData[i][8] ? new Date(scheduleData[i][8]) : null
        };
      }
    }

    if (!targetCourse) return { success: false, message: '講座が見つかりません。' };

    const deadline = new Date(targetCourse.startDate.getFullYear(), targetCourse.startDate.getMonth(), targetCourse.startDate.getDate(), 8, 0, 0);
    if (now >= deadline) return { success: false, message: '予約締切（当日朝8:00）を過ぎているため予約できません。' };

    if (targetCourse.category === '集中' || targetCourse.category === '特別') {
      if ((targetCourse.recruitStart && now < targetCourse.recruitStart) ||
          (targetCourse.recruitEnd && now > targetCourse.recruitEnd)) {
        return { success: false, message: '現在は募集期間外です。' };
      }
    }

    const reserveData = reserveSheet.getDataRange().getValues();
    let currentCount = 0;
    for (let j = 1; j < reserveData.length; j++) {
      if (reserveData[j][4] === '予約済') {
        const rCourseId = String(reserveData[j][1]).trim();
        const rEmail = String(reserveData[j][2]).trim();

        if (rCourseId === String(courseId).trim()) {
          if (rEmail === email) return { success: false, message: 'すでにこの講座は予約済みです。' };
          currentCount++;
        } else if (rEmail === email && courseTimeMap[rCourseId] === targetCourse.dateStr) {
          return { success: false, message: '同じ日時に別の講座をすでに予約しています。' };
        }
      }
    }

    if (currentCount >= targetCourse.capacity) return { success: false, message: '定員に達しているため予約できません。' };

    const nowStr = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
    reserveSheet.appendRow([nowStr, courseId, email, userName, '予約済', '未確定', '']);
    return { success: true, message: '受講予約が完了しました！' };
  } catch (e) {
    return { success: false, message: 'エラー: ' + e.message };
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

function cancelCourseByEmail(email, courseId) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const scheduleSheet = ss.getSheetByName('時間割');
    const reserveSheet = ss.getSheetByName('予約台帳');
    const now = new Date();

    const scheduleData = scheduleSheet.getDataRange().getValues();
    for (let i = 1; i < scheduleData.length; i++) {
      if (String(scheduleData[i][0]).trim() === String(courseId).trim()) {
        const startDate = new Date(scheduleData[i][2]);
        const deadline = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate(), 8, 0, 0);
        if (now >= deadline) return { success: false, message: 'キャンセル締切（当日朝8:00）を過ぎているため取消できません。' };
        break;
      }
    }

    const reserveData = reserveSheet.getDataRange().getValues();
    for (let j = 1; j < reserveData.length; j++) {
      if (String(reserveData[j][1]).trim() === String(courseId).trim() &&
          String(reserveData[j][2]).trim() === email &&
          reserveData[j][4] === '予約済') {
        reserveSheet.getRange(j + 1, 5).setValue('キャンセル');
        return { success: true, message: '予約をキャンセルしました。' };
      }
    }
    return { success: false, message: '有効な予約が見つかりませんでした。' };
  } catch (e) {
    return { success: false, message: 'エラー: ' + e.message };
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

function recordEnterRoomByEmail(email, courseId) {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const reserveSheet = ss.getSheetByName('予約台帳');
  const reserveData = reserveSheet.getDataRange().getValues();
  for (let j = 1; j < reserveData.length; j++) {
    if (String(reserveData[j][1]).trim() === String(courseId).trim() &&
        String(reserveData[j][2]).trim() === email &&
        reserveData[j][4] === '予約済') {
      if (!reserveData[j][6]) {
        const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'HH:mm:ss');
        reserveSheet.getRange(j + 1, 7).setValue(nowStr);
      }
      break;
    }
  }
}

// 出席区分として書き込みを許可する値（予約台帳 F列）
const ATTENDANCE_STATUSES = ['未確定', '出席', '遅刻', '欠席'];

/**
 * 「教員マスタ」A列にメールアドレスが登録されているか（教員権限の唯一の判定方法）
 */
function isTeacherEmail(ss, email) {
  const teacherSheet = ss.getSheetByName('教員マスタ');
  if (!teacherSheet) return false;
  const tData = teacherSheet.getDataRange().getValues();
  for (let i = 1; i < tData.length; i++) {
    if (String(tData[i][0]).trim() === email) return true;
  }
  return false;
}

function updateAttendanceByEmail(email, rowIndex, status) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    if (!isTeacherEmail(ss, email)) {
      return { success: false, message: '教員権限がありません。' };
    }

    const newStatus = String(status || '').trim();
    if (ATTENDANCE_STATUSES.indexOf(newStatus) === -1) {
      return { success: false, message: '出席区分が不正です: [' + newStatus + ']' };
    }

    const row = Number(rowIndex);
    if (!row || row < 2) {
      return { success: false, message: '行番号が不正です: [' + rowIndex + ']' };
    }

    const reserveSheet = ss.getSheetByName('予約台帳');
    if (!reserveSheet) throw new Error('「予約台帳」シートが見つかりません。');
    if (row > reserveSheet.getLastRow()) {
      return { success: false, message: '指定した行に予約データがありません。' };
    }

    // 予約台帳の A〜G列を確認し、「予約済」の実データ行のみを書き換え対象にする
    const target = reserveSheet.getRange(row, 1, 1, 7).getValues()[0];
    if (String(target[1] || '').trim() === '' || String(target[2] || '').trim() === '') {
      return { success: false, message: '指定した行に予約データがありません。' };
    }
    if (String(target[4] || '').trim() !== '予約済') {
      return { success: false, message: '「予約済」の行のみ出席を記録できます。' };
    }

    reserveSheet.getRange(row, 6).setValue(newStatus);
    return { success: true };
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

const ROOM_SHEET_NAME = '在室管理';
const ROOM_HEADERS = ['PeerID', 'メール', '名前', '最終更新'];

/**
 * 「在室管理」シートを取得する。無ければ作成し、1行目に見出し行が無ければ挿入する。
 * （見出し行が無いシートでは走査が1行目を読まないため、peers が常に空になってしまう）
 */
function ensureRoomSheet(ss) {
  let sheet = ss.getSheetByName(ROOM_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(ROOM_SHEET_NAME);
    sheet.appendRow(ROOM_HEADERS);
    return sheet;
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(ROOM_HEADERS);
    return sheet;
  }
  const firstCell = String(sheet.getRange(1, 1).getValue() || '').trim().toLowerCase();
  if (firstCell !== 'peerid') {
    sheet.insertRowBefore(1);
    sheet.getRange(1, 1, 1, ROOM_HEADERS.length).setValues([ROOM_HEADERS]);
  }
  return sheet;
}

function syncPeerRoomByEmail(email, peerId, userName) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const roomSheet = ensureRoomSheet(ss);
    if (!roomSheet) return { success: false, message: '「在室管理」シートが見つかりません。', peers: [] };

    const data = roomSheet.getDataRange().getValues();
    const now = Date.now();
    const activePeers = [];
    let foundRow = -1;

    for (let i = data.length - 1; i >= 1; i--) {
      const rPeerId = String(data[i][0]).trim();
      const rEmail = String(data[i][1]).trim();
      const rName = String(data[i][2]).trim();
      const lastSeen = Number(data[i][3]) || 0;

      if (!rPeerId || (now - lastSeen > 120000)) {
        roomSheet.deleteRow(i + 1);
      } else if (rPeerId === peerId) {
        foundRow = i + 1;
      } else {
        activePeers.push({ peerId: rPeerId, email: rEmail, name: rName });
      }
    }

    if (foundRow === -1 && activePeers.length >= 15) {
      return { success: false, message: 'P2P交流ルームの定員（15名）に達しています。', peers: [] };
    }

    if (foundRow !== -1) {
      roomSheet.getRange(foundRow, 4).setValue(now);
    } else if (peerId) {
      roomSheet.appendRow([peerId, email, userName, now]);
    }

    return { success: true, peers: activePeers };
  } catch (e) {
    return { success: false, message: e.message, peers: [] };
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

/**
 * 在室管理シートから該当 PeerID の行を削除する。
 * email を渡した場合は「その PeerID かつそのメールアドレス」の行のみ削除する（他人の行を消せないようにするため）。
 */
function leavePeerRoom(peerId, email) {
  if (!peerId) return;
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const roomSheet = ss.getSheetByName(ROOM_SHEET_NAME);
    if (!roomSheet) return;
    const data = roomSheet.getDataRange().getValues();
    for (let i = data.length - 1; i >= 1; i--) {
      const matchPeer = String(data[i][0]).trim() === String(peerId).trim();
      const matchEmail = !email || String(data[i][1]).trim() === email;
      if (matchPeer && matchEmail) roomSheet.deleteRow(i + 1);
    }
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}
/**
 * 教員用：空間レイアウトプリセットの保存（「空間設定」シートを上書き）
 * 各ゾーンの meetUrl が undefined の場合は、同じ部屋IDの既存「専用MeetURL」（I列）を保持する。
 */
function saveRoomPresetByEmail(email, zones) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    if (!isTeacherEmail(ss, email)) {
      return { success: false, message: '教員権限がありません。' };
    }
    if (!Array.isArray(zones) || zones.length === 0) {
      return { success: false, message: '保存する部屋（ゾーン）が指定されていません。' };
    }

    let spaceSheet = ss.getSheetByName('空間設定');

    // プリセット適用で各部屋の専用MeetURLが消えないよう、既存値を部屋IDごとに退避する
    const prevMeetUrls = {};
    if (spaceSheet) {
      const oldData = spaceSheet.getDataRange().getValues();
      for (let i = 1; i < oldData.length; i++) {
        const oldId = String(oldData[i][0]).trim();
        if (oldId) prevMeetUrls[oldId] = String(oldData[i][8] || '').trim();
      }
    } else {
      spaceSheet = ss.insertSheet('空間設定');
    }

    spaceSheet.clear();
    spaceSheet.appendRow(['部屋ID', '部屋名', '機能タイプ', 'X座標', 'Y座標', '横幅', '縦幅', '階層', '専用MeetURL']);
    zones.forEach(function(z) {
      const zoneId = String(z.id).trim();
      // meetUrl が undefined → 既存値を保持 / 空文字を明示 → クリア
      const meetUrl = (z.meetUrl === undefined) ? (prevMeetUrls[zoneId] || '') : String(z.meetUrl || '');
      spaceSheet.appendRow([z.id, z.name, z.type, z.x, z.y, z.w, z.h, z.floor || '1F', meetUrl]);
    });
    return { success: true, message: '空間レイアウトを更新しました！' };
  } catch (e) {
    return { success: false, message: e.message };
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

/**
 * 生徒向け・教職員向けの2つの運用マニュアルをGoogleドキュメントとして自動生成する関数
 */
function createManualDocs() {
  // 1. 生徒向け操作マニュアルの作成
  const studentDoc = DocumentApp.create('【生徒用】オンラインスクーリング＆2D教室 操作マニュアル');
  const sBody = studentDoc.getBody();

  sBody.appendParagraph('オンラインスクーリング＆2D教室 操作マニュアル（生徒用）')
       .setHeading(DocumentApp.ParagraphHeading.TITLE);
  sBody.appendParagraph('本システムは、通信制高校のオンラインスクーリングの受講予約および2Dメタバース教室での学習・交流を行うためのWebアプリです。スマホ・iPad・PCから利用できます。');

  sBody.appendParagraph('1. ログイン方法').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  sBody.appendListItem('Google Classroom等で案内された「ログイン専用URL」を開きます。');
  sBody.appendListItem('必ず学校から配布されたGoogleアカウント（@school.ed.jp など）でログインしてください。');
  sBody.appendListItem('認証完了画面が表示されたら、「2Dメタバース教室へ入る」ボタンをタップします。');

  sBody.appendParagraph('2. スクーリングの受講予約とキャンセル').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  sBody.appendListItem('画面下の「📅 受講予約」タブから、開講予定の講座一覧を確認できます。');
  sBody.appendListItem('「すべて」「予約済み」「平常スクーリング」「集中・特別」のボタンで絞り込みができます。');
  sBody.appendListItem('受講したい講座の「受講を予約する」をタップすると予約が完了します（同じ日時の重複予約はできません）。');
  sBody.appendListItem('【重要】予約およびキャンセルの締切は、講座開催日の「当日 朝8:00」です。8:00を過ぎると画面上での操作ができなくなります。');

  sBody.appendParagraph('3. 2D教室への入室と出席打刻').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  sBody.appendListItem('授業当日になったら、予約済み講座の「教室へ入る」をタップします（この時点で入室時刻が自動記録されます）。');
  sBody.appendListItem('画面の行きたい場所をタップ（PCはクリック）すると、アバターがその場所へ歩いて移動します。');
  sBody.appendListItem('画面左上の「1F」「2F」「3F」ボタンで階数を切り替え、右下の「＋」「−」ボタンや2本指のピンチ操作で画面の拡大・縮小ができます。');
  sBody.appendListItem('右上の「👕 着せ替え」から、髪の色・長さ・服の色・メガネや帽子、自分の顔アイコン画像を設定できます。');

  sBody.appendParagraph('4. 講義室（授業）と談話室（グループ交流）の使い方').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  sBody.appendListItem('【講義室エリア（青枠）】部屋に入ると画面上部に「Google Meet 授業に参加する」ボタンが出現します。タップして授業に参加してください。');
  sBody.appendListItem('【談話室エリア（緑枠）】部屋に入ると「🎤 マイク」「📷 手元カメラ」「🖥️ 画面共有」ボタンが出現します。同じ部屋にいるメンバー同士だけで音声通話やノート共有ができます。');
  sBody.appendListItem('【弾幕チャット＆リアクション】画面下部の入力欄からコメントを送信すると、ニコニコ動画のように画面上に文字が流れます。「👏 拍手」「❓ 質問」「💡 なるほど」などのボタンでワンタップ反応も可能です（※同じ部屋・同じフロアの廊下にいるメンバーにのみ表示されます）。');

  studentDoc.saveAndClose();

  // 2. 教職員向け運用マニュアルの作成
  const teacherDoc = DocumentApp.create('【教職員用】オンラインスクーリング＆2D教室 運用・管理マニュアル');
  const tBody = teacherDoc.getBody();

  tBody.appendParagraph('オンラインスクーリング＆2D教室 運用・管理マニュアル（教職員用）')
       .setHeading(DocumentApp.ParagraphHeading.TITLE);
  tBody.appendParagraph('本マニュアルでは、講座の登録・出欠確認・2D空間のレイアウト変更など、教職員向けの管理手順を説明します。');

  tBody.appendParagraph('1. 教員権限の付与方法').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  tBody.appendListItem('管理用Googleスプレッドシートの「教員マスタ」シートに、教員のメールアドレスと表示名を登録します。');
  tBody.appendListItem('登録されたアカウントでログインすると、画面下部に「👩‍🏫 出欠管理」タブが自動的に表示されます。');

  tBody.appendParagraph('2. 講座（時間割）の登録と募集期間の設定').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  tBody.appendListItem('スプレッドシートの「時間割」シートに、講座ID・講座種別（平常／集中／特別）・開催日時・科目名・担当教員・定員・MeetURLを入力します。');
  tBody.appendListItem('「平常」スクーリングはシート記載と同時に生徒へ公開されます。');
  tBody.appendListItem('「集中」「特別」スクーリングは、H列（募集開始日時）・I列（募集終了日時）の期間内のみ生徒の画面に表示されます。');

  tBody.appendParagraph('3. 予約者一覧の確認と出欠チェック').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  tBody.appendListItem('アプリ下部の「👩‍🏫 出欠管理」タブを開き、上部のプルダウンから対象講座を選択します。');
  tBody.appendListItem('予約している生徒の一覧と、生徒が「教室へ入る」を押した入室時刻が表示されます。');
  tBody.appendListItem('各生徒の横にある「出席」「遅刻」「欠席」ボタンをタップすると、スプレッドシートの「予約台帳」へ即座に記録されます。');

  tBody.appendParagraph('4. 2D空間のレイアウト変更（プリセット＆自由設計）').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  tBody.appendListItem('【かんたん切替】「👩‍🏫 出欠管理」タブの下部にある「2D空間レイアウト切替」から、標準・グループ学習（4班）・フリー交流・3階建て校舎をワンタップで切り替えられます。');
  tBody.appendListItem('【自由カスタマイズ】スプレッドシートの「空間設定」シートを直接編集することで、部屋数・サイズ（X, Y, 横幅, 縦幅）・階層（1F〜何階でも）・部屋ごとの専用MeetURLを自由に追加・変更できます。');

  teacherDoc.saveAndClose();

  Logger.log('生徒用マニュアルURL: ' + studentDoc.getUrl());
  Logger.log('教職員用マニュアルURL: ' + teacherDoc.getUrl());
}

/**
 * 管理者向け：別アカウント・後任担当者へのシステム移行手順書をGoogleドキュメントとして生成する関数
 */
function createMigrationDoc() {
  const doc = DocumentApp.create('【管理者用】オンラインスクーリング＆2D教室 アカウント移行・引継ぎ手順書');
  const body = doc.getBody();

  body.appendParagraph('オンラインスクーリング＆2D教室 アカウント移行・引継ぎ手順書')
      .setHeading(DocumentApp.ParagraphHeading.TITLE);
  body.appendParagraph('本手順書は、本システム（Googleスプレッドシート、Google Apps Script、GitHub Pages）を別のGoogleアカウント（学校公式アカウント・後任担当者）および別のGitHubアカウントへ完全移行するための手順をまとめたものです。');

  // 第1章
  body.appendParagraph('1. Googleスプレッドシート（データベース）の移行').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  body.appendListItem('移行元のスプレッドシートを移行先アカウントに共有し、移行先アカウントでログインした状態で「ファイル」＞「コピーを作成」を実行します。');
  body.appendListItem('コピーしたスプレッドシートの「ファイル」＞「設定」を開き、タイムゾーンが「(GMT+09:00) 日本標準時 - 東京」になっていることを確認します。');
  body.appendListItem('ブラウザのURL欄から、新しいスプレッドシートID（/d/ と /edit の間の長い英数字）をコピーして控えます。');
  body.appendListItem('新しいスプレッドシートの「教員マスタ」シートに、移行先管理者のメールアドレスを登録します。');

  // 第2章
  body.appendParagraph('2. GitHubリポジトリ（フロントエンド画面）の移行').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  body.appendListItem('移行先のGitHubアカウントで新しいPublic（公開）リポジトリ（例：schooling-metaverse-web）を作成します。');
  body.appendListItem('移行元の公開リポジトリから「index.html」をダウンロード（またはコピー）し、新しいリポジトリのルート直下にアップロードします。');
  body.appendListItem('新しいリポジトリの「Settings」＞「Pages」を開き、Sourceを「Deploy from a branch」、Branchを「main（/root）」に設定して「Save」を押します。');
  body.appendListItem('1〜2分後に画面上部に表示される新しいGitHub Pages URL（https://github.io）をコピーして控えます。');

  // 第3章
  body.appendParagraph('3. Google Apps Script（バックエンド）の移行と2重デプロイ').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  body.appendListItem('ステップ1でコピーした新しいスプレッドシートのメニューから「拡張機能」＞「Apps Script」を開きます。');
  body.appendListItem('左メニューの「プロジェクトの設定（歯車アイコン）」を開き、一番下の「スクリプト プロパティ」にプロパティ名「SPREADSHEET_ID」、値に「ステップ1で控えた新しいスプレッドシートID」を登録して保存します。');
  body.appendListItem('エディタ画面に戻り、コード内の定数「GITHUB_PAGES_URL」を「ステップ2で控えた新しいGitHub Pages URL」に書き換えて保存します。');
  body.appendListItem('【重要：デプロイ①（API通信用）】右上の「デプロイ」＞「新しいデプロイ」＞種類「ウェブアプリ」を選択し、次のユーザーとして実行「自分」、アクセスできるユーザー「全員」に設定してデプロイします。発行されたURL（API用URL）を控えます。');
  body.appendListItem('【重要：デプロイ②（生徒ログイン入口用）】再度「デプロイ」＞「新しいデプロイ」＞種類「ウェブアプリ」を選択し、次のユーザーとして実行「自分」、アクセスできるユーザー「（学校ドメイン名）内の全員」に設定してデプロイします。発行されたURL（ログイン用URL）を控えます。');

  // 第4章
  body.appendParagraph('4. フロントエンド（index.html）の接続先URL更新').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  body.appendListItem('ステップ2で作成した新しいGitHubリポジトリの「index.html」を開きます。');
  body.appendListItem('コード内の定数「GAS_API_URL」に「デプロイ①（全員公開のAPI用URL）」を貼り付けます。');
  body.appendListItem('コード内の定数「GAS_LOGIN_URL」に「デプロイ②（組織内限定のログイン用URL）」を貼り付けて保存（Commit changes）します。');

  // 第5章
  body.appendParagraph('5. 移行後の最終動作確認').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  body.appendListItem('1〜2分待ってから、ブラウザで「デプロイ②（組織内限定のログイン用URL）」にアクセスします。');
  body.appendListItem('認証画面から「2Dメタバース教室へ入る」を押し、新しいGitHub PagesのURLへ移動して講座一覧が表示されることを確認します。');
  body.appendListItem('「2D教室」タブで談話室に入り、マイク・手元カメラの許可ダイアログが正常に動作することを確認します。');
  body.appendListItem('確認完了後、生徒および教職員へ新しい「ログイン用URL（デプロイ②）」を周知します。');

  doc.saveAndClose();
  Logger.log('アカウント移行手順書URL: ' + doc.getUrl());
}

/**
 * ユーザーごとのアバター設定をスプレッドシートに永続保存する
 */
function saveAvatarByEmail(email, avatarObj) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    let avatarSheet = ss.getSheetByName('アバター設定');
    if (!avatarSheet) {
      avatarSheet = ss.insertSheet('アバター設定');
      avatarSheet.appendRow(['メールアドレス', 'アバターJSON', '更新日時']);
    }

    const data = avatarSheet.getDataRange().getValues();
    const jsonStr = JSON.stringify(avatarObj);
    const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');

    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === email) {
        avatarSheet.getRange(i + 1, 2).setValue(jsonStr);
        avatarSheet.getRange(i + 1, 3).setValue(nowStr);
        return { success: true };
      }
    }

    avatarSheet.appendRow([email, jsonStr, nowStr]);
    return { success: true };
  } catch (e) {
    return { success: false, message: e.message };
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}
