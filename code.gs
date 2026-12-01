/**
 * All Books 통합 Google Apps Script (Code.gs · v210)
 *
 * [시트 1: 전체_도서_리스트 — 통합 22열 구조 (내 서재 + 북마크 · 태그 단일화)]
 *  - 기본 서지 (A~I): A:책 제목, B:저자, C:저자 외, D:출판사, E:출간연도, F:ISBN, G:분류, H:시리즈, I:시리즈 넘버
 *  - 보관·상태 (J~Q): J:소장 상태(북마크/소장/대여 중/반납/판매), K:eBook, L:소장·대여처, M:반납예정일, N:독서 상태, O:평점, P:시작일, Q:완독일
 *  - 분류·기록 (R~U): R:태그, S:한줄평, T:메모
 *  - 미디어·상세 (V~W): U:표지URL, V:줄거리
 *
 * [시트 2: 앱_동기화] (A:key, B:value, C:updatedAt)
 */

const COVER_FOLDER_NAME = 'AllBooks_Covers';
const LIBRARY_SHEET_NAME = '전체_도서_리스트';
const LEGACY_BOOKMARK_SHEET_NAME = '북마크';
const SYNC_SHEET_NAME = '앱_동기화';

const LIBRARY_HEADERS = [
  '책 제목', '저자', '저자 외', '출판사', '출간연도', 'ISBN', '분류', '시리즈', '시리즈 넘버',
  '소장 상태', 'eBook', '소장·대여처', '반납예정일',
  '독서 상태', '평점', '시작일', '완독일',
  '태그', '한줄평', '메모',
  '표지URL', '줄거리'
];

const COL = Object.freeze({
  title: LIBRARY_HEADERS.indexOf('책 제목'),
  author: LIBRARY_HEADERS.indexOf('저자'),
  translator: LIBRARY_HEADERS.indexOf('저자 외'),
  publisher: LIBRARY_HEADERS.indexOf('출판사'),
  pubYear: LIBRARY_HEADERS.indexOf('출간연도'),
  isbn: LIBRARY_HEADERS.indexOf('ISBN'),
  kdc: LIBRARY_HEADERS.indexOf('분류'),
  series: LIBRARY_HEADERS.indexOf('시리즈'),
  vol: LIBRARY_HEADERS.indexOf('시리즈 넘버'),
  ownership: LIBRARY_HEADERS.indexOf('소장 상태'),
  ebook: LIBRARY_HEADERS.indexOf('eBook'),
  source: LIBRARY_HEADERS.indexOf('소장·대여처'),
  dueDate: LIBRARY_HEADERS.indexOf('반납예정일'),
  status: LIBRARY_HEADERS.indexOf('독서 상태'),
  rating: LIBRARY_HEADERS.indexOf('평점'),
  startDate: LIBRARY_HEADERS.indexOf('시작일'),
  finishDate: LIBRARY_HEADERS.indexOf('완독일'),
  tags: LIBRARY_HEADERS.indexOf('태그'),
  review: LIBRARY_HEADERS.indexOf('한줄평'),
  memo: LIBRARY_HEADERS.indexOf('메모'),
  cover: LIBRARY_HEADERS.indexOf('표지URL'),
  description: LIBRARY_HEADERS.indexOf('줄거리')
});

const BOOKMARK_STATUS_VALUE = '북마크';
const SYNC_HEADERS = ['key', 'value', 'updatedAt'];

function getSecret_(key) {
  return String(PropertiesService.getScriptProperties().getProperty(key) || '').trim();
}

function isPinAuthorized_(providedPin) {
  const configuredPin = getSecret_('WRITE_PIN');
  // 보안: WRITE_PIN 미설정 시 Fail-open 방지 (반드시 스크립트 속성에 WRITE_PIN 설정 필요)
  if (!configuredPin) return false;
  return String(providedPin || '').trim() === configuredPin;
}

const SCRIPT_CACHE_TTL_SEC = 21600; // 6시간 (Apps Script CacheService 최대치)
const SCRIPT_CACHE_MAX_BYTES = 95000;

function makeCacheKey_(prefix, rawKey) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, String(rawKey || ''), Utilities.Charset.UTF_8);
  const hex = digest.map(b => ('0' + ((b + 256) % 256).toString(16)).slice(-2)).join('');
  return prefix + '_' + hex;
}

function getScriptCacheText_(key) {
  try {
    return CacheService.getScriptCache().get(key);
  } catch (e) {
    return null;
  }
}

function setScriptCacheText_(key, text, ttlSec) {
  try {
    const str = String(text || '');
    if (!str || Utilities.newBlob(str).getBytes().length > SCRIPT_CACHE_MAX_BYTES) return;
    CacheService.getScriptCache().put(key, str, ttlSec || SCRIPT_CACHE_TTL_SEC);
  } catch (e) {}
}

function getScriptCacheJson_(key) {
  const raw = getScriptCacheText_(key);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

function setScriptCacheJson_(key, obj, ttlSec) {
  try {
    setScriptCacheText_(key, JSON.stringify(obj), ttlSec);
  } catch (e) {}
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getOrCreateSheet(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
  }
  return sheet;
}

function ensureLibraryHeaders(sheet) {
  const headerRange = sheet.getRange(1, 1, 1, LIBRARY_HEADERS.length);
  const current = headerRange.getValues()[0];
  // 아직 구버전(A열=ISBN) 구조라면 1행 헤더를 덮어쓰지 않고 보호
  if (String(current[0] || '').trim().toUpperCase() === 'ISBN') return;
  let changed = false;
  for (let i = 0; i < LIBRARY_HEADERS.length; i++) {
    if (!String(current[i] || '').trim()) {
      current[i] = LIBRARY_HEADERS[i];
      changed = true;
    }
  }
  if (changed) headerRange.setValues([current]);
}

function formatDateCell(val) {
  if (!val) return '';
  if (val instanceof Date && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return String(val).trim();
}

function sanitizeSeriesNumber_(val) {
  const m = String(val || '').match(/\d+/);
  return m ? m[0] : '';
}

function normalizeIsbnServer_(raw) {
  return String(raw || '').replace(/[^0-9Xx]/g, '').toUpperCase();
}

function normalizeTitleForDup(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/^\d{1,3}\s+(?=\D)/, '')
    .split(/\s*=\s*|[:：]|\s+[-–—―]\s+/)[0]
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .replace(/[\s·・.,!?'"~()\[\]{}\-_/:;：–—―]+/g, '');
}

function hasAuthorOverlapServer_(a, b) {
  const clean = s => String(s || '').toLowerCase().replace(/[^a-z0-9가-힣]/g, '');
  const ca = clean(a);
  const cb = clean(b);
  return !!(ca && cb && (ca.includes(cb) || cb.includes(ca)));
}

function stripHtmlServer_(raw) {
  return String(raw || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

function parseEbookFlag(rawVal, tags, series, memo, title) {
  const v = String(rawVal || '').trim().toLowerCase();
  if (['y', 'true', '전자책', 'ebook', '1'].includes(v)) return true;
  if (['n', 'false', '종이책', '0'].includes(v)) return false;
  const legacy = `${tags || ''} ${series || ''} ${memo || ''} ${title || ''}`.toLowerCase();
  return legacy.includes('전자책') || legacy.includes('ebook') || legacy.includes('e-book');
}

function isBookmarkStatusVal_(raw) {
  const low = String(raw || '').trim().toLowerCase();
  return low === '북마크' || low === 'bookmark';
}

function rowArrayToBookObject_(r, rowNum) {
  const title = String(r[COL.title] || '').trim();
  const author = String(r[COL.author] || '').trim();
  const translator = String(r[COL.translator] || '').trim();
  const publisher = String(r[COL.publisher] || '').trim();
  const pubYear = String(r[COL.pubYear] || '').trim();
  const isbn = String(r[COL.isbn] || '').replace(/[\r\n\s]+/g, '').trim();
  const kdc = String(r[COL.kdc] || '').trim();
  const series = String(r[COL.series] || '').trim();
  const vol = sanitizeSeriesNumber_(r[COL.vol]);

  const ownRaw = String(r[COL.ownership] || '').trim();
  const ownLow = ownRaw.toLowerCase();
  const isBookmark = isBookmarkStatusVal_(ownRaw);
  const isSold = !isBookmark && (ownLow === '판매' || ownLow === 'sold');
  const isReturned = !isBookmark && (ownLow === '반납' || ownLow === 'returned');
  const isBorrowed = !isBookmark && !!ownLow && !['n', 'false', '0', '소장', '아니오', '판매', 'sold', '반납', 'returned'].includes(ownLow);

  const tags = String(r[COL.tags] || '').trim();
  const memo = String(r[COL.memo] || '').trim();
  const isEbook = parseEbookFlag(r[COL.ebook], tags, series, memo, title);

  const srcCol = String(r[COL.source] || '').trim();
  const source = srcCol || (
    (!ownRaw || ['y', 'true', '대여', '대여중', '대여 중', '1', 'n', 'false', '0', '소장', '아니오', '판매', 'sold', '반납', 'returned', '북마크', 'bookmark'].includes(ownLow))
      ? ''
      : ownRaw
  );

  return {
    row: rowNum,
    title: title,
    author: author,
    translator: translator,
    publisher: publisher,
    pubYear: pubYear,
    isbn: isbn,
    kdc: kdc,
    series: series,
    vol: vol,
    isBookmark: isBookmark,
    isSold: isSold,
    isReturned: isReturned,
    isBorrowed: isBorrowed,
    isEbook: isEbook,
    source: source,
    dueDate: formatDateCell(r[COL.dueDate]),
    status: String(r[COL.status] || '').trim(),
    rating: String(r[COL.rating] || '').trim(),
    startDate: formatDateCell(r[COL.startDate]),
    finishDate: formatDateCell(r[COL.finishDate]),
    tags: tags,
    review: String(r[COL.review] || '').trim(),
    memo: memo,
    cover: String(r[COL.cover] || '').trim(),
    description: String(r[COL.description] || '').trim()
  };
}

function rowObjectToBookmarkItem_(obj) {
  return {
    row: obj.row,
    isbn: obj.isbn,
    title: obj.title,
    cover: obj.cover,
    memo: obj.memo,
    author: obj.author,
    pubYear: obj.pubYear,
    tags: obj.tags || '',
    description: obj.description || ''
  };
}

function normalizeSourceNameServer_(raw) {
  const compact = String(raw || '').replace(/\s+/g, '').trim();
  if (!compact) return '';
  if (/^알라딘e-?book$/i.test(compact)) return '알라딘eBook';
  if (/^교보e-?book$/i.test(compact)) return '교보eBook';
  if (compact === '마포아현분관') return '마포평생아현분관';
  return compact;
}

function buildLibraryRowArray(book) {
  const row = new Array(LIBRARY_HEADERS.length).fill('');
  row[COL.title] = String(book.title || '').trim();
  row[COL.author] = String(book.author || '').trim();
  row[COL.translator] = String(book.translator || '').trim();
  row[COL.publisher] = String(book.publisher || '').trim();
  row[COL.pubYear] = String(book.pubYear || '').trim();
  row[COL.isbn] = String(book.isbn || '').trim();
  row[COL.kdc] = String(book.kdc || '').trim();
  row[COL.series] = String(book.series || book.note || '').trim();
  row[COL.vol] = sanitizeSeriesNumber_(book.vol);
  row[COL.ownership] = book.isBookmark
    ? BOOKMARK_STATUS_VALUE
    : (book.isSold ? '판매' : (book.isReturned ? '반납' : (book.isBorrowed ? '대여 중' : '소장')));
  row[COL.ebook] = book.isEbook ? 'Y' : '';
  row[COL.source] = normalizeSourceNameServer_(book.source || book.borrowSource || '');
  row[COL.dueDate] = String(book.dueDate || '').trim();
  row[COL.status] = String(book.status || '').trim();
  row[COL.rating] = String(book.rating || '').trim();
  row[COL.startDate] = String(book.startDate || '').trim();
  row[COL.finishDate] = String(book.finishDate || '').trim();
  row[COL.tags] = String(book.tags || '').trim();
  row[COL.review] = String(book.review || '').trim();
  row[COL.memo] = String(book.memo || '').trim();
  row[COL.cover] = String(book.cover || '').trim();
  row[COL.description] = String(book.description || '').trim().slice(0, 4500);
  return row;
}

function readSingleLibraryBook_(sheet, rowNum) {
  const r = sheet.getRange(rowNum, 1, 1, LIBRARY_HEADERS.length).getValues()[0];
  return rowArrayToBookObject_(r, rowNum);
}

function readAllUnifiedRows_(ss) {
  const sheet = getOrCreateSheet(ss, LIBRARY_SHEET_NAME, LIBRARY_HEADERS);
  ensureLibraryHeaders(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { books: [], bookmarks: [] };

  const values = sheet.getRange(2, 1, lastRow - 1, LIBRARY_HEADERS.length).getValues();
  const books = [];
  const bookmarks = [];
  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    if (!String(r[COL.title] || '').trim() && !String(r[COL.isbn] || '').trim()) continue;
    const obj = rowArrayToBookObject_(r, i + 2);
    if (obj.isBookmark) bookmarks.push(rowObjectToBookmarkItem_(obj));
    else books.push(obj);
  }
  return { books: books, bookmarks: bookmarks };
}

function readLibraryBooks(ss) {
  return readAllUnifiedRows_(ss).books;
}

function readBookmarks(ss) {
  return readAllUnifiedRows_(ss).bookmarks;
}

function readSyncState(ss) {
  const sheet = getOrCreateSheet(ss, SYNC_SHEET_NAME, SYNC_HEADERS);
  const lastRow = sheet.getLastRow();
  const state = {
    ignoredDuplicates: [],
    recentBooks: [],
    apiUsage: null,
    fixedTargetLibCodes: {},
    followedAuthors: [],
    dismissedNewReleases: [],
    authorPhotos: {},
    authorCustomMeta: {},
    hiddenAuthorBooks: {}
  };
  if (lastRow < 2) return state;

  const values = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
  for (let i = 0; i < values.length; i++) {
    const key = String(values[i][0] || '').trim();
    const raw = String(values[i][1] || '').trim();
    if (!key || !raw) continue;
    try {
      const parsed = JSON.parse(raw);
      if (key === 'ignoredDuplicates' && Array.isArray(parsed)) state.ignoredDuplicates = parsed;
      else if (key === 'recentBooks' && Array.isArray(parsed)) state.recentBooks = parsed;
      else if (key === 'apiUsage' && parsed && typeof parsed === 'object') state.apiUsage = parsed;
      else if (key === 'fixedTargetLibCodes' && parsed && typeof parsed === 'object') state.fixedTargetLibCodes = parsed;
      else if (key === 'followedAuthors' && Array.isArray(parsed)) state.followedAuthors = parsed;
      else if (key === 'dismissedNewReleases' && Array.isArray(parsed)) state.dismissedNewReleases = parsed;
      else if (key === 'authorPhotos' && parsed && typeof parsed === 'object') state.authorPhotos = parsed;
      else if (key === 'authorCustomMeta' && parsed && typeof parsed === 'object') state.authorCustomMeta = parsed;
      else if (key === 'hiddenAuthorBooks' && parsed && typeof parsed === 'object') state.hiddenAuthorBooks = parsed;
    } catch (e) {}
  }
  return state;
}

function writeSyncState(ss, incoming) {
  if (!incoming || typeof incoming !== 'object') return readSyncState(ss);
  const sheet = getOrCreateSheet(ss, SYNC_SHEET_NAME, SYNC_HEADERS);
  const current = readSyncState(ss);

  const mergedFixedLibs = Object.assign(
    {},
    current.fixedTargetLibCodes || {},
    (incoming.fixedTargetLibCodes && typeof incoming.fixedTargetLibCodes === 'object') ? incoming.fixedTargetLibCodes : {}
  );

  const mergedAuthorPhotos = Object.assign(
    {},
    current.authorPhotos || {},
    (incoming.authorPhotos && typeof incoming.authorPhotos === 'object') ? incoming.authorPhotos : {}
  );
  Object.keys(mergedAuthorPhotos).forEach(k => {
    if (!mergedAuthorPhotos[k]) delete mergedAuthorPhotos[k];
  });

  const next = {
    ignoredDuplicates: Array.isArray(incoming.ignoredDuplicates) ? incoming.ignoredDuplicates : current.ignoredDuplicates,
    recentBooks: Array.isArray(incoming.recentBooks) ? incoming.recentBooks.slice(0, 10) : current.recentBooks,
    apiUsage: current.apiUsage,
    fixedTargetLibCodes: mergedFixedLibs,
    followedAuthors: Array.isArray(incoming.followedAuthors) ? incoming.followedAuthors : current.followedAuthors,
    dismissedNewReleases: Array.isArray(incoming.dismissedNewReleases) ? incoming.dismissedNewReleases.slice(-300) : current.dismissedNewReleases,
    authorPhotos: mergedAuthorPhotos,
    authorCustomMeta: (incoming.authorCustomMeta && typeof incoming.authorCustomMeta === 'object') ? incoming.authorCustomMeta : (current.authorCustomMeta || {}),
    hiddenAuthorBooks: (incoming.hiddenAuthorBooks && typeof incoming.hiddenAuthorBooks === 'object') ? incoming.hiddenAuthorBooks : (current.hiddenAuthorBooks || {})
  };

  if (incoming.apiUsage && incoming.apiUsage.date && typeof incoming.apiUsage.count === 'number') {
    if (current.apiUsage && current.apiUsage.date === incoming.apiUsage.date) {
      next.apiUsage = {
        date: incoming.apiUsage.date,
        count: Math.max(Number(current.apiUsage.count) || 0, Number(incoming.apiUsage.count) || 0)
      };
    } else {
      next.apiUsage = { date: String(incoming.apiUsage.date), count: Number(incoming.apiUsage.count) || 0 };
    }
  }

  const nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  const rows = [
    ['ignoredDuplicates', JSON.stringify(next.ignoredDuplicates || []), nowStr],
    ['recentBooks', JSON.stringify(next.recentBooks || []), nowStr],
    ['apiUsage', JSON.stringify(next.apiUsage || {}), nowStr],
    ['fixedTargetLibCodes', JSON.stringify(next.fixedTargetLibCodes || {}), nowStr],
    ['followedAuthors', JSON.stringify(next.followedAuthors || []), nowStr],
    ['dismissedNewReleases', JSON.stringify(next.dismissedNewReleases || []), nowStr],
    ['authorPhotos', JSON.stringify(next.authorPhotos || {}), nowStr],
    ['authorCustomMeta', JSON.stringify(next.authorCustomMeta || {}), nowStr],
    ['hiddenAuthorBooks', JSON.stringify(next.hiddenAuthorBooks || {}), nowStr]
  ];
  const range = sheet.getRange(2, 1, rows.length, 3);
  range.setNumberFormat('@');
  range.setValues(rows);
  return next;
}

function findLibraryRow(sheet, rowHint, origTitle, origAuthor, origIsbn, origIsEbook) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;

  if (rowHint && rowHint >= 2 && rowHint <= lastRow) {
    const checkTitle = String(sheet.getRange(rowHint, COL.title + 1).getValue() || '').trim();
    if (!origTitle || checkTitle === String(origTitle).trim()) return rowHint;
  }

  const values = sheet.getRange(2, 1, lastRow - 1, LIBRARY_HEADERS.length).getValues();
  const targetTitle = String(origTitle || '').trim();
  const targetAuthor = String(origAuthor || '').trim();
  const targetIsbn = normalizeIsbnServer_(origIsbn);
  const hasEbookHint = (typeof origIsEbook === 'boolean');

  let bestRow = -1;
  let bestScore = -1;
  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    if (isBookmarkStatusVal_(r[COL.ownership])) continue;
    if (String(r[COL.title] || '').trim() !== targetTitle) continue;
    if (targetAuthor && String(r[COL.author] || '').trim() !== targetAuthor) continue;

    let score = 1;
    const rowIsbn = normalizeIsbnServer_(r[COL.isbn]);
    if (targetIsbn && rowIsbn && rowIsbn === targetIsbn) score += 4;
    if (hasEbookHint) {
      const rowEbook = parseEbookFlag(r[COL.ebook], r[COL.tags], r[COL.series], r[COL.memo], r[COL.title]);
      if (rowEbook === origIsEbook) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      bestRow = i + 2;
    }
  }
  return bestRow;
}

function findMatchingBookmarkRows_(sheet, isbn, title, author) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const targetIsbn = normalizeIsbnServer_(isbn);
  const targetTitleNorm = normalizeTitleForDup(title);
  const values = sheet.getRange(2, 1, lastRow - 1, LIBRARY_HEADERS.length).getValues();
  const matched = [];
  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    if (!isBookmarkStatusVal_(r[COL.ownership])) continue;
    const rowIsbn = normalizeIsbnServer_(r[COL.isbn]);
    const rowTitleNorm = normalizeTitleForDup(r[COL.title]);
    const isbnHit = !!(targetIsbn && rowIsbn && rowIsbn === targetIsbn);
    const titleHit = !!(targetTitleNorm && rowTitleNorm && rowTitleNorm === targetTitleNorm &&
      (!author || !r[COL.author] || hasAuthorOverlapServer_(author, r[COL.author])));
    if (isbnHit || titleHit) matched.push({ rowNum: i + 2, vals: r });
  }
  return matched;
}

// v219 P1: 다중 행 삭제 시 3건 이상이면 일괄 재작성(1회 setValues + 1회 deleteRows)으로 RPC 절감
function deleteRowsBatch_(sheet, rowNumsDesc) {
  if (!Array.isArray(rowNumsDesc) || rowNumsDesc.length === 0) return 0;
  const uniqDesc = Array.from(new Set(rowNumsDesc.map(Number).filter(r => r >= 2))).sort((a, b) => b - a);
  if (uniqDesc.length <= 2) {
    for (let i = 0; i < uniqDesc.length; i++) {
      sheet.deleteRow(uniqDesc[i]);
    }
    return uniqDesc.length;
  }
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  const delSet = {};
  for (let i = 0; i < uniqDesc.length; i++) delSet[uniqDesc[i]] = true;
  const numCols = LIBRARY_HEADERS.length;
  const vals = sheet.getRange(2, 1, lastRow - 1, numCols).getValues();
  const kept = [];
  for (let i = 0; i < vals.length; i++) {
    if (!delSet[i + 2]) kept.push(vals[i]);
  }
  const removedCount = vals.length - kept.length;
  if (removedCount <= 0) return 0;
  if (kept.length > 0) {
    sheet.getRange(2, 1, kept.length, numCols).setValues(kept);
  }
  sheet.deleteRows(2 + kept.length, removedCount);
  return removedCount;
}

function removeMatchingBookmarksFromUnified_(sheet, isbn, title, author) {
  const matches = findMatchingBookmarkRows_(sheet, isbn, title, author);
  return deleteRowsBatch_(sheet, matches.map(m => m.rowNum));
}

function syncSiblingBooksFields_(sheet, excludeRow, book, siblingRowsHint) {
  const normTitle = normalizeTitleForDup(book.title);
  if (!normTitle) return [];
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const authorStr = String(book.author || '').trim();
  const ratingVal = String(book.rating || '').trim();
  const reviewVal = String(book.review || '').trim();
  const memoVal = String(book.memo || '').trim();
  const updatedBooks = [];

  if (Array.isArray(siblingRowsHint) && siblingRowsHint.length > 0) {
    const seen = {};
    for (let k = 0; k < siblingRowsHint.length; k++) {
      const rowNum = Number(siblingRowsHint[k]);
      if (!rowNum || rowNum < 2 || rowNum > lastRow || rowNum === excludeRow || seen[rowNum]) continue;
      seen[rowNum] = true;
      const rowRange = sheet.getRange(rowNum, 1, 1, LIBRARY_HEADERS.length);
      const r = rowRange.getValues()[0];
      if (isBookmarkStatusVal_(r[COL.ownership])) continue;
      const rowTitle = String(r[COL.title] || '').trim();
      if (!rowTitle || normalizeTitleForDup(rowTitle) !== normTitle) continue;
      const rowAuthor = String(r[COL.author] || '').trim();
      if (authorStr && rowAuthor && !hasAuthorOverlapServer_(authorStr, rowAuthor)) continue;

      if (String(r[COL.rating] || '').trim() === ratingVal &&
          String(r[COL.review] || '').trim() === reviewVal &&
          String(r[COL.memo] || '').trim() === memoVal) {
        continue;
      }
      r[COL.rating] = ratingVal;
      r[COL.review] = reviewVal;
      r[COL.memo] = memoVal;
      rowRange.setValues([r]);
      updatedBooks.push(rowArrayToBookObject_(r, rowNum));
    }
    return updatedBooks;
  }

  const values = sheet.getRange(2, 1, lastRow - 1, LIBRARY_HEADERS.length).getValues();
  for (let i = 0; i < values.length; i++) {
    const rowNum = i + 2;
    if (rowNum === excludeRow) continue;
    const r = values[i];
    if (isBookmarkStatusVal_(r[COL.ownership])) continue;
    const rowTitle = String(r[COL.title] || '').trim();
    if (!rowTitle || normalizeTitleForDup(rowTitle) !== normTitle) continue;
    const rowAuthor = String(r[COL.author] || '').trim();
    if (authorStr && rowAuthor && !hasAuthorOverlapServer_(authorStr, rowAuthor)) continue;

    if (String(r[COL.rating] || '').trim() === ratingVal &&
        String(r[COL.review] || '').trim() === reviewVal &&
        String(r[COL.memo] || '').trim() === memoVal) {
      continue;
    }
    r[COL.rating] = ratingVal;
    r[COL.review] = reviewVal;
    r[COL.memo] = memoVal;
    sheet.getRange(rowNum, 1, 1, LIBRARY_HEADERS.length).setValues([r]);
    updatedBooks.push(rowArrayToBookObject_(r, rowNum));
  }
  return updatedBooks;
}

function removeBookmarkByIsbn(ss, isbn) {
  const sheet = getOrCreateSheet(ss, LIBRARY_SHEET_NAME, LIBRARY_HEADERS);
  const target = normalizeIsbnServer_(isbn);
  if (!target) return;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  const vals = sheet.getRange(2, 1, lastRow - 1, LIBRARY_HEADERS.length).getValues();
  for (let i = vals.length - 1; i >= 0; i--) {
    if (isBookmarkStatusVal_(vals[i][COL.ownership]) && normalizeIsbnServer_(vals[i][COL.isbn]) === target) {
      sheet.deleteRow(i + 2);
    }
  }
}

/* =========================================================
 * 외부 도서 API (카카오 공통 헬퍼 · 다음 상세 · 국립중앙도서관 · 정보나루 프록시)
 * ========================================================= */
function fetchKakaoApi_(queryParams) {
  const kakaoKey = getSecret_('KAKAO_REST_API_KEY');
  if (!kakaoKey) return [];
  const url = 'https://dapi.kakao.com/v3/search/book?' + queryParams;
  try {
    const res = UrlFetchApp.fetch(url, {
      method: 'get',
      headers: { Authorization: 'KakaoAK ' + kakaoKey },
      muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) return [];
    const data = JSON.parse(res.getContentText() || '{}');
    return Array.isArray(data.documents) ? data.documents : [];
  } catch (e) {
    return [];
  }
}

function parseKakaoDocBase_(d, fallbackIsbn) {
  const isbnParts = String(d.isbn || '').trim().split(/\s+/).filter(Boolean);
  const isbn13 = isbnParts.find(x => normalizeIsbnServer_(x).length === 13) || isbnParts[isbnParts.length - 1] || fallbackIsbn || '';
  const dt = String(d.datetime || '').trim();
  const rawTr = Array.isArray(d.translators) ? d.translators.filter(Boolean).join(', ') : String(d.translators || '').trim();
  const translator = rawTr
    ? (/(?:옮김|감수|편집|엮음|그림|기획|해설)$/.test(rawTr) ? rawTr : rawTr + ' 옮김')
    : '';
  return {
    title: String(d.title || '').trim(),
    author: Array.isArray(d.authors) ? d.authors.filter(Boolean).join(', ') : String(d.authors || '').trim(),
    translator: translator,
    publisher: String(d.publisher || '').trim(),
    isbn: normalizeIsbnServer_(isbn13),
    pubYear: dt.length >= 4 ? dt.slice(0, 4) : '',
    pubDate: dt.length >= 10 ? dt.slice(0, 10) : '',
    cover: String(d.thumbnail || '').trim().replace(/^http:\/\//i, 'https://'),
    url: String(d.url || '').trim(),
    description: String(d.contents || '').trim().slice(0, 5000)
  };
}

function parseDaumBookDetailHtml_(html) {
  const out = { description: '', authorBio: '' };
  if (!html) return out;
  const descPatterns = [
    /<h[234][^>]*>\s*책\s*소개\s*<\/h[234]>[\s\S]{0,400}?<p[^>]*class="[^"]*desc[^"]*"[^>]*>([\s\S]*?)<\/p>/i,
    /<div[^>]*id="[^"]*bookIntro[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
    /"description"\s*:\s*"([^"]{80,5000})"/i
  ];
  for (let i = 0; i < descPatterns.length; i++) {
    const m = html.match(descPatterns[i]);
    if (m && m[1]) {
      const cleaned = stripHtmlServer_(m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"'));
      if (cleaned.length > out.description.length) out.description = cleaned;
    }
  }
  const bioPatterns = [
    /<h[234][^>]*>\s*(?:저자\s*소개|작가\s*소개|지은이\s*소개)\s*<\/h[234]>[\s\S]{0,400}?<p[^>]*class="[^"]*desc[^"]*"[^>]*>([\s\S]*?)<\/p>/i,
    /<div[^>]*id="[^"]*authorIntro[^"]*"[^>]*>([\s\S]*?)<\/div>/i
  ];
  for (let i = 0; i < bioPatterns.length; i++) {
    const m = html.match(bioPatterns[i]);
    if (m && m[1]) {
      const cleaned = stripHtmlServer_(m[1]);
      if (cleaned.length >= 15) {
        out.authorBio = cleaned;
        break;
      }
    }
  }
  return out;
}

function fetchDaumBookDetailExtras_(daumUrl) {
  const out = { description: '', authorBio: '' };
  if (!daumUrl || daumUrl.indexOf('http') !== 0) return out;
  try {
    const res = UrlFetchApp.fetch(daumUrl, {
      method: 'get',
      muteHttpExceptions: true,
      followRedirects: true,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });
    if (res.getResponseCode() !== 200) return out;
    return parseDaumBookDetailHtml_(res.getContentText('UTF-8') || '');
  } catch (e) {}
  return out;
}

function lookupBookFromKakao_(isbn, title, author) {
  const cleanIsbn = normalizeIsbnServer_(isbn);
  const cleanTitle = String(title || '').replace(/^\d{1,3}\s+(?=\D)/, '').replace(/\([^)]*\)/g, '').trim();
  if (!cleanIsbn && !cleanTitle) return null;

  const docs = fetchKakaoApi_('target=' + (cleanIsbn ? 'isbn' : 'title') + '&size=10&query=' + encodeURIComponent(cleanIsbn || cleanTitle));
  if (docs.length === 0) return null;

  const picked = cleanIsbn
    ? docs[0]
    : (author
        ? (docs.find(d => hasAuthorOverlapServer_(Array.isArray(d.authors) ? d.authors.join(', ') : String(d.authors || ''), author)) || null)
        : docs[0]);
  if (!picked) return null;

  const base = parseKakaoDocBase_(picked, cleanIsbn);
  const needsExtra = !base.description || base.description.length < 150 || /([.]{3}|…)\s*$/.test(base.description);
  const extras = needsExtra ? fetchDaumBookDetailExtras_(base.url) : { description: '', authorBio: '' };
  if (extras.description && extras.description.length > base.description.length) {
    base.description = extras.description.slice(0, 5000);
  }
  return Object.assign(base, {
    source: 'kakao',
    authorBio: extras.authorBio ? extras.authorBio.slice(0, 1200) : '',
    series: '',
    vol: '',
    kdc: ''
  });
}

function splitNlAuthorRoles_(rawAuthor) {
  const s = String(rawAuthor || '').trim();
  if (!s) return { author: '', others: '' };
  const parts = s.split(/\s*[;|\/]\s*/).map(p => p.trim()).filter(Boolean);
  const authors = [];
  const others = [];
  const otherRoleRe = /(옮김|옮긴이|역자|번역|감수|감역|엮음|엮은이|편저|편집|엮어|그림|그린이|일러스트|해설|기획|감수자|공역|역)/;
  const authorPrefixRe = /^(?:지은이|저자|글쓴이|글|원작|원저)\s*[:：]\s*/;
  const authorSuffixRe = /\s*(?:지음|저|글|원작|원저|공저)$/;
  parts.forEach(p => {
    if (otherRoleRe.test(p)) {
      others.push(p.replace(/\s+/g, ' ').trim());
    } else {
      const cleaned = p.replace(authorPrefixRe, '').replace(authorSuffixRe, '').trim();
      if (cleaned) authors.push(cleaned);
    }
  });
  return {
    author: authors.join(', ') || (others.length === 0 ? s : ''),
    others: others.join(', ')
  };
}

function mergeOtherContributors_(a, b) {
  const list = [];
  const seen = {};
  [a, b].forEach(chunk => {
    String(chunk || '').split(/\s*,\s*/).map(x => x.trim()).filter(Boolean).forEach(item => {
      const key = item.replace(/\s+/g, '').toLowerCase();
      if (!seen[key]) {
        seen[key] = true;
        list.push(item);
      }
    });
  });
  return list.join(', ');
}

function lookupBookFromNL_(isbn, title, author) {
  const nlKey = getSecret_('NL_API_KEY');
  if (!nlKey) return null;
  const cleanIsbn = normalizeIsbnServer_(isbn);
  const cleanTitle = String(title || '').replace(/^\d{1,3}\s+(?=\D)/, '').replace(/\([^)]*\)/g, '').trim();
  if (!cleanIsbn && !cleanTitle) return null;

  const param = cleanIsbn ? ('isbn=' + encodeURIComponent(cleanIsbn)) : ('title=' + encodeURIComponent(cleanTitle));
  const url = 'https://www.nl.go.kr/seoji/SearchApi.do?cert_key=' + encodeURIComponent(nlKey) + '&result_style=json&page_no=1&page_size=5&' + param;
  try {
    const res = UrlFetchApp.fetch(url, { method: 'get', muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return null;
    const docs = (JSON.parse(res.getContentText() || '{}').docs) || [];
    if (docs.length === 0) return null;

    const picked = cleanIsbn
      ? docs[0]
      : (author ? (docs.find(d => hasAuthorOverlapServer_(d.AUTHOR || '', author)) || null) : docs[0]);
    if (!picked) return null;

    const rawDate = String(picked.PUBLISH_PREDATE || picked.REAL_PUBLISH_DATE || '').replace(/[^0-9]/g, '');
    const KDC_MAP = { '0': '총류', '1': '철학', '2': '종교', '3': '사회과학', '4': '자연과학', '5': '기술과학', '6': '예술', '7': '언어', '8': '문학', '9': '역사' };
    const kdcCode = String(picked.KDC || '').trim();
    let subj = String(picked.SUBJECT || '').trim();
    if (/^[0-9]$/.test(subj) && KDC_MAP[subj]) subj = KDC_MAP[subj];
    if (!subj && kdcCode && KDC_MAP[kdcCode.charAt(0)]) subj = KDC_MAP[kdcCode.charAt(0)];

    const parsedRoles = splitNlAuthorRoles_(picked.AUTHOR || '');
    return {
      source: 'nl',
      title: String(picked.TITLE || '').trim(),
      author: parsedRoles.author,
      translator: parsedRoles.others,
      publisher: String(picked.PUBLISHER || '').trim(),
      isbn: normalizeIsbnServer_(picked.EA_ISBN || picked.SET_ISBN || cleanIsbn),
      pubYear: rawDate.length >= 4 ? rawDate.slice(0, 4) : '',
      cover: '',
      description: '',
      series: String(picked.SERIES_TITLE || '').trim(),
      vol: sanitizeSeriesNumber_(picked.VOL),
      kdc: subj || ''
    };
  } catch (e) {
    return null;
  }
}

function lookupBookCombined_(isbn, title, author) {
  const rawIsbn = normalizeIsbnServer_(isbn);
  const validIsbn = (/^\d{10}$/.test(rawIsbn) || /^\d{13}$/.test(rawIsbn)) ? rawIsbn : '';
  const cleanTitle = String(title || '').trim();

  // 1순위: 유효한 ISBN으로 카카오 조회 → 실패 시 제목+저자로 2차 카카오 조회 (전자책 ISBN 대응)
  let kakaoBook = validIsbn ? lookupBookFromKakao_(validIsbn, '', author) : null;
  if (!kakaoBook && cleanTitle) {
    kakaoBook = lookupBookFromKakao_('', cleanTitle, author);
  }

  if (kakaoBook) {
    const nlIsbn = normalizeIsbnServer_(kakaoBook.isbn || validIsbn);
    if (!kakaoBook.kdc || !kakaoBook.series || !kakaoBook.vol || !kakaoBook.translator) {
      let nlSup = (/^\d{10}$/.test(nlIsbn) || /^\d{13}$/.test(nlIsbn)) ? lookupBookFromNL_(nlIsbn, '', '') : null;
      if (!nlSup && cleanTitle) nlSup = lookupBookFromNL_('', cleanTitle, author);
      if (nlSup) {
        if (!kakaoBook.kdc && nlSup.kdc) kakaoBook.kdc = nlSup.kdc;
        if (!kakaoBook.series && nlSup.series) kakaoBook.series = nlSup.series;
        if (!kakaoBook.vol && nlSup.vol) kakaoBook.vol = sanitizeSeriesNumber_(nlSup.vol);
        if (nlSup.translator) kakaoBook.translator = mergeOtherContributors_(kakaoBook.translator, nlSup.translator);
      }
    }
    return kakaoBook;
  }

  // 2순위: 국립중앙도서관 ISBN 조회 → 실패 시 제목+저자 조회
  let nlBook = validIsbn ? lookupBookFromNL_(validIsbn, '', author) : null;
  if (!nlBook && cleanTitle) nlBook = lookupBookFromNL_('', cleanTitle, author);
  return nlBook;
}

function lookupAuthorBooksFromKakao_(author) {
  const cleanAuthor = String(author || '').trim();
  if (!cleanAuthor) return [];
  const normPerson = (s) => String(s || '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .replace(/(지은이|저자|지음|글|그림|옮김|옮긴이|감수|엮음)\s*[:：]?/g, '')
    .replace(/[\s·・.,\-_]+/g, '')
    .toLowerCase()
    .trim();
  const targetKey = normPerson(cleanAuthor);
  const docs = fetchKakaoApi_('target=person&size=30&sort=latest&query=' + encodeURIComponent(cleanAuthor));
  const seen = {};
  const out = [];
  docs.forEach(d => {
    const rawAuthors = Array.isArray(d.authors) ? d.authors : [String(d.authors || '')];
    // 주 저자(authors) 배열에 정확히 일치하는 이름이 있는 경우만 허용 + 단체 공저(4인 이상)·큰글자 중복·수험서 노이즈 필터링
    if (rawAuthors.length >= 4) return;
    const exactMatch = rawAuthors.some(a => normPerson(a) === targetKey);
    if (!exactMatch) return;
    const base = parseKakaoDocBase_(d, '');
    if (!base.title) return;
    if (/(큰글자도서|큰글자책|큰글씨책|기출문제집|수험서|모의고사|필기시험|자격증)/.test(base.title)) return;
    const key = normalizeTitleForDup(base.title);
    if (key && seen[key]) return;
    if (key) seen[key] = true;
    out.push(base);
  });
  return out.slice(0, 20);
}


function lookupAuthorPhoto_(authorName) {
  const clean = String(authorName || '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/(지은이|저자|지음|글|그림|옮김|옮긴이|감수|엮음)\s*[:：]?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';

  const fetchWikiThumb = (baseUrl, qs) => {
    try {
      const res = UrlFetchApp.fetch(baseUrl + '?' + qs, { method: 'get', muteHttpExceptions: true });
      if (res.getResponseCode() !== 200) return '';
      const data = JSON.parse(res.getContentText() || '{}');
      const pages = data && data.query && data.query.pages ? Object.values(data.query.pages) : [];
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        if (p && p.thumbnail && p.thumbnail.source) {
          return String(p.thumbnail.source);
        }
      }
    } catch (e) {}
    return '';
  };

  const koBase = 'https://ko.wikipedia.org/w/api.php';
  // 1) 한국어 위키백과 정확 제목 매칭
  let photo = fetchWikiThumb(
    koBase,
    'action=query&titles=' + encodeURIComponent(clean) + '&prop=pageimages&piprop=thumbnail&pithumbsize=160&redirects=1&format=json'
  );
  if (photo) return photo;

  // 2) 동명이인/직업 괄호 문서 검색 (예: '한강 (소설가)', '장대익 (과학철학자)')
  try {
    const res = UrlFetchApp.fetch(
      koBase + '?action=query&generator=search&gsrsearch=' + encodeURIComponent(clean + ' 작가') + '&gsrlimit=4&prop=pageimages&piprop=thumbnail&pithumbsize=160&format=json',
      { method: 'get', muteHttpExceptions: true }
    );
    if (res.getResponseCode() === 200) {
      const data = JSON.parse(res.getContentText() || '{}');
      const pages = data && data.query && data.query.pages ? Object.values(data.query.pages) : [];
      const compactClean = clean.replace(/\s+/g, '').toLowerCase();
      pages.sort((a, b) => (a.index || 99) - (b.index || 99));
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        const t = String((p && p.title) || '').replace(/\s+/g, '').toLowerCase();
        if (p && p.thumbnail && p.thumbnail.source && t.indexOf(compactClean) !== -1) {
          return String(p.thumbnail.source);
        }
      }
    }
  } catch (e) {}

  // 3) 일반 검색 폴백
  try {
    const res = UrlFetchApp.fetch(
      koBase + '?action=query&generator=search&gsrsearch=' + encodeURIComponent(clean) + '&gsrlimit=3&prop=pageimages&piprop=thumbnail&pithumbsize=160&format=json',
      { method: 'get', muteHttpExceptions: true }
    );
    if (res.getResponseCode() === 200) {
      const data = JSON.parse(res.getContentText() || '{}');
      const pages = data && data.query && data.query.pages ? Object.values(data.query.pages) : [];
      const compactClean = clean.replace(/\s+/g, '').toLowerCase();
      pages.sort((a, b) => (a.index || 99) - (b.index || 99));
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        const t = String((p && p.title) || '').replace(/\s+/g, '').toLowerCase();
        if (p && p.thumbnail && p.thumbnail.source && t.indexOf(compactClean) === 0) {
          return String(p.thumbnail.source);
        }
      }
    }
  } catch (e) {}

  return '';
}

function searchAuthorImagesFromKakao_(query, enName, exactMode) {
  const kakaoKey = getSecret_('KAKAO_REST_API_KEY');
  const cleanQ = String(query || '').trim();
  const cleanEn = String(enName || '').trim();
  if (!kakaoKey || (!cleanQ && !cleanEn)) return [];

  const BOOKSTORE_SITE_RE = /(교보문고|알라딘|예스24|yes24|인터파크|리디|영풍문고|반디앤루니스|네이버\s*(책|도서)|밀리의\s*서재|밀리의서재|윌라|북큐브|부크크|쿠팡|11번가|옥션|지마켓|g마켓|ssg|롯데온|위메프|티몬|스마트스토어|서점|도서몰|독서|책리뷰|서평)/i;
  const BOOKSTORE_URL_RE = /(aladin\.co\.kr|yes24\.com|kyobobook\.co\.kr|interpark\.com|ridibooks\.com|bookthumb-phinf|shopping-phinf|ypbooks\.co\.kr|bandinlunis\.com|millie\.co\.kr|books\.google|bookdb\.co\.kr|coupangcdn\.com|gmarket\.co\.kr|11st\.co\.kr|ssgcdn\.com|bookcover|book_cover)/i;
  const NEWS_SITE_RE = /(뉴스|일보|신문|방송|연합뉴스|한겨레|경향|중앙|동아|조선|매일경제|한국경제|kbs|mbc|sbs|jtbc|ytn|위키|나무위키|wikimedia|wikipedia|ted|인터뷰|매거진|채널예스|youtube|유튜브)/i;

  const queries = [];
  if (exactMode) {
    if (cleanQ) queries.push(cleanQ);
  } else {
    if (cleanQ) {
      queries.push(cleanQ + ' 인터뷰');
      queries.push(cleanQ + ' 인물');
    }
    if (cleanEn && cleanEn.toLowerCase() !== cleanQ.toLowerCase()) {
      queries.push(cleanEn + ' portrait');
    }
  }

  const scored = [];
  const seen = {};

  const fetchBatch = (qStr, size) => {
    const url = 'https://dapi.kakao.com/v2/search/image?size=' + size + '&sort=accuracy&query=' + encodeURIComponent(qStr);
    try {
      const res = UrlFetchApp.fetch(url, {
        method: 'get',
        headers: { Authorization: 'KakaoAK ' + kakaoKey },
        muteHttpExceptions: true
      });
      if (res.getResponseCode() !== 200) return;
      const data = JSON.parse(res.getContentText() || '{}');
      const docs = Array.isArray(data.documents) ? data.documents : [];
      docs.forEach((d, idx) => {
        const thumb = String(d.thumbnail_url || '').trim().replace(/^http:\/\//i, 'https://');
        const full = String(d.image_url || '').trim().replace(/^http:\/\//i, 'https://');
        const docUrl = String(d.doc_url || '').trim();
        const site = String(d.display_sitename || '').trim();
        const col = String(d.collection || '').toLowerCase();
        const key = thumb || full;
        if (!key || seen[key]) return;
        if (BOOKSTORE_SITE_RE.test(site) || BOOKSTORE_URL_RE.test(full) || BOOKSTORE_URL_RE.test(docUrl)) return;

        const w = Number(d.width) || 0;
        const h = Number(d.height) || 0;
        if (w > 0 && h > 0 && (w < 80 || h < 80)) return;

        let score = 50 - Math.min(idx, 25);
        if (col === 'news') score += 35;
        if (NEWS_SITE_RE.test(site)) score += 20;
        if (w > 0 && h > 0) {
          const ratio = h / w;
          // 책 표지 비율(약 1.35~1.62)인 일반 블로그 이미지는 후순위로 내림
          if (col !== 'news' && ratio >= 1.35 && ratio <= 1.62) score -= 28;
          // 인물 사진에 흔한 정사각형~가로형 뉴스컷은 소폭 우대
          if (ratio >= 0.55 && ratio <= 1.25) score += 8;
        }

        seen[key] = true;
        scored.push({
          score: score,
          item: {
            title: site || (col === 'news' ? '뉴스' : '이미지'),
            description: '',
            photoUrl: thumb || full,
            fullUrl: full || thumb,
            lang: col === 'news' ? 'NEWS' : 'IMG'
          }
        });
      });
    } catch (e) {}
  };

  queries.forEach(q => fetchBatch(q, 25));
  if (scored.length < 6 && cleanQ && !exactMode) {
    fetchBatch(cleanQ + ' 사진', 25);
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 14).map(x => x.item);
}

function lookupAuthorPhotoCandidates_(authorName) {
  const clean = String(authorName || '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/(지은이|저자|지음|글|그림|옮김|옮긴이|감수|엮음)\s*[:：]?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return [];

  const results = [];
  const seen = {};

  const queryWiki = (lang, queryStr, limit) => {
    const base = 'https://' + lang + '.wikipedia.org/w/api.php';
    const url = base + '?action=query&generator=search&gsrsearch=' + encodeURIComponent(queryStr) +
      '&gsrlimit=' + limit + '&prop=pageimages|description|extracts&exintro=1&explaintext=1&exsentences=1&piprop=thumbnail&pithumbsize=240&format=json';
    try {
      const res = UrlFetchApp.fetch(url, { method: 'get', muteHttpExceptions: true });
      if (res.getResponseCode() !== 200) return;
      const data = JSON.parse(res.getContentText() || '{}');
      const pages = data && data.query && data.query.pages ? Object.values(data.query.pages) : [];
      pages.sort((a, b) => (a.index || 99) - (b.index || 99));
      pages.forEach(p => {
        if (!p || !p.title) return;
        const key = lang + ':' + p.title;
        if (seen[key]) return;
        seen[key] = true;
        results.push({
          title: String(p.title),
          description: String(p.description || p.extract || '').slice(0, 90),
          photoUrl: (p.thumbnail && p.thumbnail.source) ? String(p.thumbnail.source) : '',
          lang: lang,
          pageUrl: 'https://' + lang + '.wikipedia.org/wiki/' + encodeURIComponent(String(p.title).replace(/ /g, '_'))
        });
      });
    } catch (e) {}
  };

  queryWiki('ko', clean, 8);
  if (results.filter(r => r.photoUrl).length < 4) {
    queryWiki('ko', clean + ' 작가', 5);
  }
  return results.slice(0, 12);
}

function searchBooksFromKakao_(query) {
  const cleanQ = String(query || '').trim();
  if (!cleanQ) return [];
  const seen = {};
  const out = [];
  const appendDocs = (docs) => {
    (docs || []).forEach(d => {
      const b = parseKakaoDocBase_(d, '');
      if (!b || !b.title) return;
      const key = b.isbn || (b.title + '|' + b.publisher + '|' + b.pubYear);
      if (seen[key]) return;
      seen[key] = true;
      out.push(b);
    });
  };

  // 1) 제목 우선 검색 (최대 25권)
  appendDocs(fetchKakaoApi_('target=title&size=25&query=' + encodeURIComponent(cleanQ)));

  // 2) 결과가 적으면 통합 검색 보강
  if (out.length < 10) {
    appendDocs(fetchKakaoApi_('size=25&query=' + encodeURIComponent(cleanQ)));
  }

  // 3) 띄어쓰기 차이(예: '셜록 홈즈의 귀환' vs '셜록홈즈의 귀환')로 누락되는 판본 보강
  if (out.length < 10 && /\s+/.test(cleanQ)) {
    const compactQ = cleanQ.replace(/\s+/g, '');
    if (compactQ.length >= 2) {
      appendDocs(fetchKakaoApi_('size=25&query=' + encodeURIComponent(compactQ)));
    }
  }

  return out.slice(0, 30);
}

function handleData4LibProxy_(params) {
  const d4lKey = getSecret_('DATA4LIB_API_KEY');
  if (!d4lKey) return jsonResponse({ status: 'error', message: '스크립트 속성에 DATA4LIB_API_KEY가 설정되지 않았습니다.' });
  const allowed = ['srchBooks', 'srchDtlList', 'recommandList', 'libSrch', 'bookExist', 'keywordList'];
  const endpoint = String(params.endpoint || '').trim();
  if (allowed.indexOf(endpoint) === -1) return jsonResponse({ status: 'error', message: '허용되지 않은 정보나루 엔드포인트입니다.' });

  const qs = ['authKey=' + encodeURIComponent(d4lKey), 'format=json'];
  const skip = { action: true, endpoint: true, authKey: true, format: true, pin: true };
  Object.keys(params).forEach(k => {
    if (skip[k]) return;
    const v = String(params[k] || '').trim();
    if (v !== '') qs.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
  });
  const useServerCache = (endpoint !== 'bookExist');
  const cacheKey = useServerCache ? makeCacheKey_('d4l', endpoint + '?' + qs.slice(2).sort().join('&')) : '';
  if (useServerCache) {
    const cachedText = getScriptCacheText_(cacheKey);
    if (cachedText) {
      return ContentService.createTextOutput(cachedText).setMimeType(ContentService.MimeType.JSON);
    }
  }
  try {
    const res = UrlFetchApp.fetch('https://data4library.kr/api/' + endpoint + '?' + qs.join('&'), { method: 'get', muteHttpExceptions: true });
    const text = res.getContentText() || '{}';
    if (useServerCache && res.getResponseCode() === 200 && text.length > 2) {
      setScriptCacheText_(cacheKey, text, SCRIPT_CACHE_TTL_SEC);
    }
    return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return jsonResponse({ status: 'error', message: String(err) });
  }
}

function uploadCoverImageToDrive_(imageDataUrl, fileName) {
  const match = String(imageDataUrl || '').trim().match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,(.+)$/i);
  if (!match) throw new Error('지원되는 이미지 형식(JPG/PNG/WebP/GIF)이 아닙니다.');
  const mime = match[1].toLowerCase();
  const bytes = Utilities.base64Decode(match[2]);
  if (bytes.length > 3 * 1024 * 1024) {
    throw new Error('표지 이미지는 최대 3MB 이하만 업로드할 수 있습니다.');
  }
  const extMap = { 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/jpeg': '.jpg', 'image/jpg': '.jpg' };
  const ext = extMap[mime] || '.jpg';
  const safeName = (String(fileName || 'cover').replace(/[^a-zA-Z0-9가-힣._-]/g, '_') || 'cover') + '_' + Date.now() + ext;
  const blob = Utilities.newBlob(bytes, mime, safeName);

  const folders = DriveApp.getFoldersByName(COVER_FOLDER_NAME);
  const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(COVER_FOLDER_NAME);
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return 'https://lh3.googleusercontent.com/d/' + file.getId() + '=w400';
}

/* =========================================================
 * Web App 엔드포인트 (doGet / doPost)
 * ========================================================= */

function isAllowedCoverHost_(urlStr) {
  const m = String(urlStr || '').match(/^https?:\/\/([^\/:?#]+)/i);
  if (!m) return false;
  const host = m[1].toLowerCase();
  if (host === 'localhost' || /^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host.indexOf(':') !== -1) return false;
  const allowedDomains = [
    'aladin.co.kr', 'kyobobook.co.kr', 'yes24.com', 'ridibooks.com', 'millie.co.kr',
    'naver.com', 'pstatic.net', 'daum.net', 'kakao.com', 'kakaocdn.net',
    'nl.go.kr', 'data4library.kr', 'google.com', 'googleapis.com', 'googleusercontent.com',
    'amazon.com', 'interpark.com', 'bookcube.com', 'ypbooks.co.kr', 'seoul.go.kr'
  ];
  return allowedDomains.some(d => host === d || host.endsWith('.' + d));
}

function extractBookCoverFromUrl_(pageUrl) {
  const cleanUrl = String(pageUrl || '').trim();
  if (!/^https?:\/\//i.test(cleanUrl) || !isAllowedCoverHost_(cleanUrl)) return '';
  if (/\.(jpe?g|png|webp|gif)(\?.*)?$/i.test(cleanUrl)) {
    return cleanUrl.replace(/^http:\/\//i, 'https://');
  }
  try {
    const res = UrlFetchApp.fetch(cleanUrl, {
      method: 'get',
      followRedirects: true,
      muteHttpExceptions: true,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36'
      }
    });
    if (res.getResponseCode() !== 200) return '';
    const html = res.getContentText() || '';
    const patterns = [
      /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i,
      /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image["']/i,
      /(https?:\/\/image\.aladin\.co\.kr\/product\/[^"'\s<>]+\.(?:jpg|jpeg|png|webp))/i
    ];
    for (let i = 0; i < patterns.length; i++) {
      const m = html.match(patterns[i]);
      if (m && m[1]) {
        let imgUrl = String(m[1]).trim().replace(/&amp;/g, '&').replace(/^http:\/\//i, 'https://');
        if (imgUrl.indexOf('//') === 0) imgUrl = 'https:' + imgUrl;
        // 알라딘 썸네일이면 고화질(cover500)로 승격
        imgUrl = imgUrl.replace(/\/(coversum|cover150|cover200)\//i, '/cover500/');
        return imgUrl;
      }
    }
  } catch (e) {}
  return '';
}

function doGet(e) {
  const params = (e && e.parameter) ? e.parameter : {};
  if (!isPinAuthorized_(params.pin)) {
    return jsonResponse({ status: 'unauthorized', message: 'PIN이 일치하지 않습니다.' });
  }

  const action = params.action ? String(params.action).trim() : '';
  if (action === 'd4lProxy') return handleData4LibProxy_(params);
  if (action === 'searchBooks') return jsonResponse({ status: 'ok', source: 'kakao', books: searchBooksFromKakao_(params.query || '') });
  if (action === 'authorProfile') {
    const authorName = String(params.author || '').trim();
    if (!authorName) return jsonResponse({ status: 'ok', author: '', authorBio: '', books: [] });
    const pfKey = makeCacheKey_('apf4', authorName);
    const cachedPf = getScriptCacheJson_(pfKey);
    if (cachedPf) return jsonResponse({ status: 'ok', author: authorName, authorBio: cachedPf.authorBio || '', books: cachedPf.books || [] });

    const aKey = makeCacheKey_('ab2', authorName);
    let books = getScriptCacheJson_(aKey);
    if (!books) {
      books = lookupAuthorBooksFromKakao_(authorName);
      if (books && books.length > 0) setScriptCacheJson_(aKey, books, SCRIPT_CACHE_TTL_SEC);
    }
    books = Array.isArray(books) ? books : [];

    // v219 P1: 다음 도서 상세(최대 3건) + 위키피디아를 UrlFetchApp.fetchAll로 1회 병렬 요청
    let authorBio = '';
    try {
      const reqs = [];
      const reqTypes = [];
      for (let i = 0; i < Math.min(books.length, 3); i++) {
        const u = String((books[i] && books[i].url) || '').trim();
        if (!u || u.indexOf('http') !== 0) continue;
        reqs.push({
          url: u,
          method: 'get',
          muteHttpExceptions: true,
          followRedirects: true,
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' }
        });
        reqTypes.push('daum');
      }
      reqs.push({
        url: 'https://ko.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(authorName),
        method: 'get',
        muteHttpExceptions: true,
        followRedirects: true,
        headers: { 'User-Agent': 'AllBooksApp/1.0' }
      });
      reqTypes.push('wiki');

      const responses = UrlFetchApp.fetchAll(reqs);
      let wikiBio = '';
      for (let i = 0; i < responses.length; i++) {
        const res = responses[i];
        if (!res || res.getResponseCode() !== 200) continue;
        if (reqTypes[i] === 'daum' && !authorBio) {
          const extras = parseDaumBookDetailHtml_(res.getContentText('UTF-8') || '');
          if (extras && extras.authorBio) authorBio = extras.authorBio;
        } else if (reqTypes[i] === 'wiki') {
          try {
            const wData = JSON.parse(res.getContentText('UTF-8') || '{}');
            if (wData && wData.type !== 'disambiguation' && wData.extract) {
              wikiBio = String(wData.extract).trim();
            }
          } catch (wikiParseErr) {}
        }
      }
      if (!authorBio && wikiBio) authorBio = wikiBio;
    } catch (bioFetchErr) {}
    const slimBooks = books.slice(0, 30);
    setScriptCacheJson_(pfKey, { authorBio: authorBio, books: slimBooks }, SCRIPT_CACHE_TTL_SEC);
    return jsonResponse({ status: 'ok', author: authorName, authorBio: authorBio, books: slimBooks });
  }
  if (action === 'authorBooks') {
    const aKey = makeCacheKey_('ab', params.author || '');
    let books = getScriptCacheJson_(aKey);
    if (!books) {
      books = lookupAuthorBooksFromKakao_(params.author || '');
      if (books && books.length > 0) setScriptCacheJson_(aKey, books, SCRIPT_CACHE_TTL_SEC);
    }
    return jsonResponse({ status: 'ok', source: 'kakao', books: books });
  }
  if (action === 'authorPhoto') {
    const pKey = makeCacheKey_('ap', params.author || '');
    const cachedPhoto = getScriptCacheJson_(pKey);
    const photoUrl = (cachedPhoto !== null && typeof cachedPhoto.url === 'string') ? cachedPhoto.url : lookupAuthorPhoto_(params.author || '');
    if (cachedPhoto === null && photoUrl) setScriptCacheJson_(pKey, { url: photoUrl }, SCRIPT_CACHE_TTL_SEC);
    return jsonResponse({ status: 'ok', photoUrl: photoUrl });
  }
  if (action === 'authorPhotoCandidates') return jsonResponse({ status: 'ok', candidates: lookupAuthorPhotoCandidates_(params.author || '') });
  if (action === 'searchAuthorImages') return jsonResponse({ status: 'ok', images: searchAuthorImagesFromKakao_(params.query || '', params.enName || '', params.exact === '1') });
  if (action === 'extractCoverUrl') return jsonResponse({ status: 'ok', coverUrl: extractBookCoverFromUrl_(params.url || '') });
  if (action === 'lookupBook') {
    const lKey = makeCacheKey_('lb', (params.isbn || '') + '|' + (params.title || '') + '|' + (params.author || ''));
    let book = getScriptCacheJson_(lKey);
    if (!book) {
      book = lookupBookCombined_(params.isbn || '', params.title || '', params.author || '');
      if (book) setScriptCacheJson_(lKey, book, SCRIPT_CACHE_TTL_SEC);
    }
    return jsonResponse({ status: 'ok', source: book ? book.source : 'none', book: book });
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const unified = readAllUnifiedRows_(ss);
  return jsonResponse({
    status: 'ok',
    books: unified.books,
    bookmarks: unified.bookmarks,
    syncState: readSyncState(ss)
  });
}

function doPost(e) {
  let payload;
  try {
    payload = JSON.parse((e && e.postData && e.postData.contents) ? e.postData.contents : '{}');
  } catch (parseErr) {
    return jsonResponse({ status: 'error', message: '잘못된 JSON 요청입니다.' });
  }
  if (!isPinAuthorized_(payload.pin)) {
    return jsonResponse({ status: 'unauthorized', message: 'PIN이 일치하지 않습니다.' });
  }

  const action = payload.action;
  // Drive 업로드는 시트 락을 점유하지 않도록 락 획득 전 처리
  if (action === 'uploadCoverImage') {
    try {
      return jsonResponse({ status: 'ok', url: uploadCoverImageToDrive_(payload.imageDataUrl, payload.fileName) });
    } catch (upErr) {
      return jsonResponse({ status: 'error', message: String(upErr) });
    }
  }

  const lock = LockService.getScriptLock();
  let lockAcquired = false;
  try {
    lock.waitLock(15000);
    lockAcquired = true;
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (action === 'saveSyncState') {
      return jsonResponse({ status: 'ok', syncState: writeSyncState(ss, payload.syncState || {}) });
    }

    const sheet = getOrCreateSheet(ss, LIBRARY_SHEET_NAME, LIBRARY_HEADERS);
    ensureLibraryHeaders(sheet);

    if (action === 'lib_patch_meta') {
      const targetRow = findLibraryRow(sheet, payload.row, payload.origTitle, payload.origAuthor, payload.origIsbn, payload.origIsEbook);
      if (targetRow === -1) return jsonResponse({ status: 'error', message: '보강할 책 행을 찾지 못했습니다.' });

      const rowRange = sheet.getRange(targetRow, 1, 1, LIBRARY_HEADERS.length);
      const rowVals = rowRange.getValues()[0];
      if (payload.translator) rowVals[COL.translator] = String(payload.translator).trim();
      if (payload.pubYear) rowVals[COL.pubYear] = String(payload.pubYear).trim();
      if (payload.kdc) rowVals[COL.kdc] = String(payload.kdc).trim();
      if (payload.vol) rowVals[COL.vol] = sanitizeSeriesNumber_(payload.vol);
      if (payload.cover) rowVals[COL.cover] = String(payload.cover).trim();
      if (payload.description) rowVals[COL.description] = String(payload.description).trim().slice(0, 4500);
      rowRange.setValues([rowVals]);

      return jsonResponse({ status: 'ok', updatedBook: rowArrayToBookObject_(rowVals, targetRow) });
    }

    if (action === 'lib_add' || action === 'moveBookmarkToLibrary') {
      const book = Object.assign({}, payload.book || {}, { isBookmark: false });
      const normNew = normalizeTitleForDup(book.title);

      if (!payload.force && normNew) {
        const existing = readLibraryBooks(ss);
        if (existing.some(b => normalizeTitleForDup(b.title) === normNew)) {
          return jsonResponse({ status: 'duplicate', message: '비슷한 제목의 책이 이미 존재합니다.' });
        }
      }

      // 북마크에 동일 책이 있으면 자동 해제하며 기존 주제/태그/메모/표지 이어받기
      const bmMatches = findMatchingBookmarkRows_(sheet, book.isbn || payload.isbn, book.title, book.author);
      if (bmMatches.length > 0) {
        const firstBm = rowArrayToBookObject_(bmMatches[0].vals, bmMatches[0].rowNum);
        if (!book.tags && firstBm.tags) book.tags = firstBm.tags;
        if (!book.memo && firstBm.memo) book.memo = firstBm.memo;
        if (!book.cover && firstBm.cover) book.cover = firstBm.cover;
        if (!book.description && firstBm.description) book.description = firstBm.description;
        for (let i = bmMatches.length - 1; i >= 0; i--) {
          sheet.deleteRow(bmMatches[i].rowNum);
        }
      }

      if (!String(book.tags || '').trim()) {
        book.tags = inferTagsForSingleBook_(book);
      }
      const nextRow = sheet.getLastRow() + 1;
      const rowArr = buildLibraryRowArray(book);
      const range = sheet.getRange(nextRow, 1, 1, LIBRARY_HEADERS.length);
      range.setNumberFormat('@');
      range.setValues([rowArr]);

      const addedBook = rowArrayToBookObject_(rowArr, nextRow);
      const syncedSiblings = payload.syncSiblings
        ? syncSiblingBooksFields_(sheet, nextRow, book, payload.siblingRows)
        : [];

      return jsonResponse({
        status: 'ok',
        addedBook: addedBook,
        updatedBooks: syncedSiblings,
        bookmarks: readBookmarks(ss),
        autoRemovedBookmarks: bmMatches.length
      });
    }

    if (action === 'lib_update') {
      const targetRow = findLibraryRow(sheet, payload.row, payload.origTitle, payload.origAuthor, payload.origIsbn, payload.origIsEbook);
      if (targetRow === -1) return jsonResponse({ status: 'error', message: '수정할 책 행을 찾지 못했습니다.' });

      const book = Object.assign({}, payload.book || {}, { isBookmark: false });
      const rowArr = buildLibraryRowArray(book);
      const range = sheet.getRange(targetRow, 1, 1, LIBRARY_HEADERS.length);
      if (normalizeIsbnServer_(payload.origIsbn) !== normalizeIsbnServer_(book.isbn)) {
        sheet.getRange(targetRow, COL.isbn + 1).setNumberFormat('@');
      }
      range.setValues([rowArr]);

      const updatedBook = rowArrayToBookObject_(rowArr, targetRow);
      const syncedSiblings = payload.syncSiblings
        ? syncSiblingBooksFields_(sheet, targetRow, book, payload.siblingRows)
        : [];
      const removedBm = removeMatchingBookmarksFromUnified_(sheet, book.isbn, book.title, book.author);
      const resObj = { status: 'ok', updatedBook: updatedBook, updatedBooks: syncedSiblings };
      if (removedBm > 0) resObj.bookmarks = readBookmarks(ss);
      return jsonResponse(resObj);
    }

    if (action === 'lib_delete') {
      const targetRow = findLibraryRow(sheet, payload.row, payload.origTitle, payload.origAuthor, payload.origIsbn, payload.origIsEbook);
      if (targetRow === -1) return jsonResponse({ status: 'error', message: '삭제할 책 행을 찾지 못했습니다.' });
      sheet.deleteRow(targetRow);
      return jsonResponse({ status: 'ok', deletedRow: targetRow });
    }

    // === 통합 시트 북마크 액션 (소장 상태 = '북마크') ===
    if (action === 'add') {
      const b = payload.book || {};
      const owned = readLibraryBooks(ss);
      const normIsbn = normalizeIsbnServer_(b.isbn);
      const normTitle = normalizeTitleForDup(b.title);
      const alreadyOwned = owned.some(ob =>
        (normIsbn && normalizeIsbnServer_(ob.isbn) === normIsbn) ||
        (normTitle && normalizeTitleForDup(ob.title) === normTitle && (!b.author || !ob.author || hasAuthorOverlapServer_(b.author, ob.author)))
      );
      if (alreadyOwned) {
        return jsonResponse({ status: 'already_owned', message: '이미 내 서재에 있는 책입니다.', bookmarks: readBookmarks(ss) });
      }
      removeBookmarkByIsbn(ss, b.isbn);
      const nextRow = sheet.getLastRow() + 1;
      const bmBook = Object.assign({}, b, { isBookmark: true });
      if (!String(bmBook.tags || '').trim()) {
        bmBook.tags = inferTagsForSingleBook_(bmBook);
      }
      const rowArr = buildLibraryRowArray(bmBook);
      const range = sheet.getRange(nextRow, 1, 1, LIBRARY_HEADERS.length);
      range.setNumberFormat('@');
      range.setValues([rowArr]);
      return jsonResponse({ status: 'ok', bookmarks: readBookmarks(ss) });
    }

    if (action === 'updateMemo') {
      const lastRow = sheet.getLastRow();
      const target = normalizeIsbnServer_(payload.isbn);
      if (lastRow >= 2 && target) {
        const vals = sheet.getRange(2, 1, lastRow - 1, LIBRARY_HEADERS.length).getValues();
        for (let i = 0; i < vals.length; i++) {
          if (isBookmarkStatusVal_(vals[i][COL.ownership]) && normalizeIsbnServer_(vals[i][COL.isbn]) === target) {
            if (payload.memo !== undefined) vals[i][COL.memo] = String(payload.memo || '');
            if (payload.author) vals[i][COL.author] = String(payload.author);
            if (payload.pubYear) vals[i][COL.pubYear] = String(payload.pubYear);
            if (payload.tags !== undefined) vals[i][COL.tags] = String(payload.tags || '').trim();
            if (payload.description) vals[i][COL.description] = String(payload.description || '').trim().slice(0, 4500);
            sheet.getRange(i + 2, 1, 1, LIBRARY_HEADERS.length).setValues([vals[i]]);
          }
        }
      }
      return jsonResponse({ status: 'ok', bookmarks: readBookmarks(ss) });
    }

    if (action === 'batchUpdateBookmarks') {
      const isbnSet = {};
      (Array.isArray(payload.isbns) ? payload.isbns : []).forEach(id => {
        const s = normalizeIsbnServer_(id);
        if (s) isbnSet[s] = true;
      });
      const lastRow = sheet.getLastRow();
      if (lastRow >= 2 && Object.keys(isbnSet).length > 0) {
        const range = sheet.getRange(2, 1, lastRow - 1, LIBRARY_HEADERS.length);
        const vals = range.getValues();
        let changed = false;
        const addTags = String(payload.tags || '').trim();
        for (let i = 0; i < vals.length; i++) {
          if (!isBookmarkStatusVal_(vals[i][COL.ownership])) continue;
          if (!isbnSet[normalizeIsbnServer_(vals[i][COL.isbn])]) continue;
          if (addTags) {
            const curT = String(vals[i][COL.tags] || '').split(/[,，\n#]+/).map(s => s.trim()).filter(Boolean);
            addTags.split(/[,，\n#\s]+/).map(s => s.trim()).filter(Boolean).forEach(s => { if (curT.indexOf(s) === -1) curT.push(s); });
            vals[i][COL.tags] = curT.join(', ');
            changed = true;
          }
        }
        if (changed) range.setValues(vals);
      }
      return jsonResponse({ status: 'ok', bookmarks: readBookmarks(ss) });
    }

    if (action === 'updateMeta') {
      const items = Array.isArray(payload.items) ? payload.items : [];
      const lastRow = sheet.getLastRow();
      if (lastRow >= 2 && items.length > 0) {
        const map = {};
        items.forEach(it => { const k = normalizeIsbnServer_(it.isbn); if (k) map[k] = it; });
        const range = sheet.getRange(2, 1, lastRow - 1, LIBRARY_HEADERS.length);
        const vals = range.getValues();
        let changed = false;
        for (let i = 0; i < vals.length; i++) {
          if (!isBookmarkStatusVal_(vals[i][COL.ownership])) continue;
          const hit = map[normalizeIsbnServer_(vals[i][COL.isbn])];
          if (hit) {
            if (hit.cover) { vals[i][COL.cover] = String(hit.cover); changed = true; }
            if (hit.author) { vals[i][COL.author] = String(hit.author); changed = true; }
            if (hit.pubYear) { vals[i][COL.pubYear] = String(hit.pubYear); changed = true; }
            if (hit.tags !== undefined && String(hit.tags || '').trim()) { vals[i][COL.tags] = String(hit.tags).trim(); changed = true; }
            if (hit.description && String(hit.description).trim()) { vals[i][COL.description] = String(hit.description).trim().slice(0, 4500); changed = true; }
          }
        }
        if (changed) range.setValues(vals);
      }
      return jsonResponse({ status: 'ok', bookmarks: readBookmarks(ss) });
    }

    if (action === 'remove') {
      removeBookmarkByIsbn(ss, payload.isbn);
      return jsonResponse({ status: 'ok', bookmarks: readBookmarks(ss) });
    }

    if (action === 'removeMany') {
      const isbnSet = {};
      (Array.isArray(payload.isbns) ? payload.isbns : []).forEach(id => {
        const s = normalizeIsbnServer_(id);
        if (s) isbnSet[s] = true;
      });
      const lastRow = sheet.getLastRow();
      if (lastRow >= 2 && Object.keys(isbnSet).length > 0) {
        const vals = sheet.getRange(2, 1, lastRow - 1, LIBRARY_HEADERS.length).getValues();
        const rowsToDelete = [];
        for (let i = vals.length - 1; i >= 0; i--) {
          if (isBookmarkStatusVal_(vals[i][COL.ownership]) && isbnSet[normalizeIsbnServer_(vals[i][COL.isbn])]) {
            rowsToDelete.push(i + 2);
          }
        }
        deleteRowsBatch_(sheet, rowsToDelete);
      }
      return jsonResponse({ status: 'ok', bookmarks: readBookmarks(ss) });
    }

    if (action === 'addMany') {
      const books = (Array.isArray(payload.books) ? payload.books : []).filter(b => b && b.isbn);
      if (books.length > 0) {
        books.forEach(b => {
          removeBookmarkByIsbn(ss, b.isbn);
          const nextRow = sheet.getLastRow() + 1;
          const rowArr = buildLibraryRowArray(Object.assign({}, b, { isBookmark: true }));
          const range = sheet.getRange(nextRow, 1, 1, LIBRARY_HEADERS.length);
          range.setNumberFormat('@');
          range.setValues([rowArr]);
        });
      }
      return jsonResponse({ status: 'ok', bookmarks: readBookmarks(ss) });
    }

    return jsonResponse({ status: 'error', message: '알 수 없는 요청입니다.' });
  } catch (err) {
    return jsonResponse({ status: 'error', message: String(err) });
  } finally {
    if (lockAcquired) lock.releaseLock();
  }
}

/* =========================================================
 * 매일 밤 도서관 정보나루 자동 보강 배치 (23:00 · 23:15 · 23:30 3회 분할)
 * - 방법 A (srchDtlList): G열 세부 분류(class_nm) + V열 풀 줄거리(description)
  * - 하루 총 한도 500회 중 여유분 20회를 남긴 480회 기준으로,
 *   오늘 앱에서 이미 사용한 횟수 + 이전 배치 사용 횟수를 차감한 남은 한도만 자동 사용
 * - 1회 실행당 최대 180회(약 90권) 또는 4분 30초 경과 시 안전하게 커서 저장 후 종료
 *
 * [최초 1회 설치 / 시간 변경 시]
 *  Apps Script 편집기 상단에서 'installDailyEnrichTrigger' 선택 후 ▶ 실행
 * [처음(2행)부터 다시 돌리고 싶을 때]
 *  'resetDailyEnrichCursor' 선택 후 ▶ 실행
 * ========================================================= */
const DAILY_ENRICH_TOTAL_LIMIT = 480;       // 일일 500회 한도 중 안전 여유분 20회 확보
const DAILY_ENRICH_PER_RUN_MAX = 180;       // 1회 실행당 최대 API 호출(약 90권)
const DAILY_ENRICH_MAX_RUNTIME_MS = 270000; // 4분 30초 (6분 타임아웃 전 안전 종료)
const DAILY_ENRICH_CURSOR_KEY = 'D4L_ENRICH_LAST_ROW';
const DAILY_ENRICH_USAGE_KEY = 'D4L_ENRICH_DAILY_USAGE';

function installDailyEnrichTrigger() {
  const fnName = 'runDailyData4LibEnrich';
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === fnName) ScriptApp.deleteTrigger(t);
  });
  [0, 15, 30].forEach(minute => {
    ScriptApp.newTrigger(fnName)
      .timeBased()
      .everyDays(1)
      .atHour(23)
      .nearMinute(minute)
      .inTimezone('Asia/Seoul')
      .create();
  });
  Logger.log('매일 23:00 · 23:15 · 23:30(Asia/Seoul) 정보나루 자동 보강 트리거 3개가 설치되었습니다.');
}

function resetDailyEnrichCursor() {
  PropertiesService.getScriptProperties().setProperty(DAILY_ENRICH_CURSOR_KEY, '1');
  Logger.log('자동 보강 시작 위치를 2행으로 초기화했습니다.');
}

function fetchData4LibJsonServer_(endpoint, paramsObj) {
  const d4lKey = getSecret_('DATA4LIB_API_KEY');
  if (!d4lKey) throw new Error('DATA4LIB_API_KEY가 설정되지 않았습니다.');
  const qs = ['authKey=' + encodeURIComponent(d4lKey), 'format=json'];
  Object.keys(paramsObj || {}).forEach(k => {
    const v = String(paramsObj[k] || '').trim();
    if (v !== '') qs.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
  });
  const url = 'https://data4library.kr/api/' + endpoint + '?' + qs.join('&');
  const res = UrlFetchApp.fetch(url, { method: 'get', muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return null;
  try {
    return JSON.parse(res.getContentText() || '{}');
  } catch (e) {
    return null;
  }
}

function cleanKdcCategoryServer_(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  return s.replace(/^(?:KDC\s*)?[0-9]+(?:\.[0-9]+)?\s*(?:[·•:|\-/]\s*)?/i, '').trim();
}

function getTodayBatchUsage_(props, todayStr) {
  try {
    const raw = props.getProperty(DAILY_ENRICH_USAGE_KEY);
    if (raw) {
      const obj = JSON.parse(raw);
      if (obj && obj.date === todayStr && typeof obj.count === 'number') return obj.count;
    }
  } catch (e) {}
  return 0;
}

function runDailyData4LibEnrich() {
  const startedAt = Date.now();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(LIBRARY_SHEET_NAME);
  if (!sheet) return;

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;

  const props = PropertiesService.getScriptProperties();
  let startRow = Number(props.getProperty(DAILY_ENRICH_CURSOR_KEY) || '1') + 1;
  if (startRow < 2 || startRow > lastRow) {
    Logger.log('모든 행 처리가 이미 완료되었습니다. 처음부터 다시 실행하려면 resetDailyEnrichCursor()를 실행하세요.');
    return;
  }

  // 오늘 이미 사용한 API 호출 수 계산 (앱 사용량 + 오늘 이전 배치 사용량)
  const todayStr = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd');
  let appUsedToday = 0;
  try {
    const syncState = readSyncState(ss);
    if (syncState && syncState.apiUsage && syncState.apiUsage.date === todayStr && typeof syncState.apiUsage.count === 'number') {
      appUsedToday = syncState.apiUsage.count;
    }
  } catch (e) {}
  const batchUsedToday = getTodayBatchUsage_(props, todayStr);
  const remainingDailyBudget = Math.max(0, DAILY_ENRICH_TOTAL_LIMIT - appUsedToday - batchUsedToday);
  const runBudget = Math.min(DAILY_ENRICH_PER_RUN_MAX, remainingDailyBudget);

  if (runBudget < 1) {
    Logger.log('오늘 정보나루 남은 한도가 부족해 보강을 건너뜁니다. (앱=' + appUsedToday + ', 배치=' + batchUsedToday + ', 총한도=' + DAILY_ENRICH_TOTAL_LIMIT + ')');
    return;
  }

  const values = sheet.getRange(startRow, 1, lastRow - startRow + 1, LIBRARY_HEADERS.length).getValues();
  let apiCalls = 0;
  let updatedCount = 0;
  let lastProcessedRow = startRow - 1;
  let stoppedByTime = false;

  for (let i = 0; i < values.length; i++) {
    if (apiCalls + 1 > runBudget) break;
    if (Date.now() - startedAt >= DAILY_ENRICH_MAX_RUNTIME_MS) {
      stoppedByTime = true;
      break;
    }
    const rowNum = startRow + i;
    const r = values[i];
    const isbn = normalizeIsbnServer_(r[COL.isbn]);
    const origTitleNorm = normalizeTitleForDup(r[COL.title]);
    lastProcessedRow = rowNum;

    if (isbn.length !== 10 && isbn.length !== 13) continue;

    // 방법 A: srchDtlList -> 세부 분류(G열) + 풀 줄거리(V열)
    let newKdc = '';
    let newDesc = '';
    try {
      const dtl = fetchData4LibJsonServer_('srchDtlList', { isbn13: isbn, loaninfoYN: 'N' });
      apiCalls++;
      const bk = dtl && dtl.response && dtl.response.detail && dtl.response.detail[0] && dtl.response.detail[0].book;
      if (bk) {
        newKdc = cleanKdcCategoryServer_(bk.class_nm || '');
        newDesc = stripHtmlServer_(bk.description || '').slice(0, 4500);
      }
    } catch (e) {}

    if (newKdc || newDesc) {
      // 행 밀림 방지: 쓰기 직전에만 짧게 락을 잡고 현재 시트에서 ISBN 일치 행을 재검증
      const writeLock = LockService.getScriptLock();
      let gotLock = false;
      try {
        writeLock.waitLock(10000);
        gotLock = true;
        const curLastRow = sheet.getLastRow();
        let verifiedRow = -1;
        if (rowNum >= 2 && rowNum <= curLastRow && normalizeIsbnServer_(sheet.getRange(rowNum, COL.isbn + 1).getValue()) === isbn) {
          verifiedRow = rowNum;
        } else if (curLastRow >= 2) {
          const titleIsbnCols = sheet.getRange(2, 1, curLastRow - 1, COL.isbn + 1).getValues();
          for (let k = 0; k < titleIsbnCols.length; k++) {
            const rowIsbn = normalizeIsbnServer_(titleIsbnCols[k][COL.isbn]);
            const rowTitleNorm = normalizeTitleForDup(titleIsbnCols[k][COL.title]);
            if (rowIsbn === isbn && (!origTitleNorm || !rowTitleNorm || rowTitleNorm === origTitleNorm)) {
              verifiedRow = k + 2;
              break;
            }
          }
        }
        if (verifiedRow !== -1) {
          const targetRange = sheet.getRange(verifiedRow, 1, 1, LIBRARY_HEADERS.length);
          const targetVals = targetRange.getValues()[0];
          let rowChanged = false;
          if (newKdc && (!String(targetVals[COL.kdc] || '').trim() || newKdc.length > String(targetVals[COL.kdc] || '').trim().length)) {
            targetVals[COL.kdc] = newKdc;
            rowChanged = true;
          }
          if (newDesc && (!String(targetVals[COL.description] || '').trim() || newDesc.length > String(targetVals[COL.description] || '').trim().length)) {
            targetVals[COL.description] = newDesc;
            rowChanged = true;
          }
          if (rowChanged) {
            targetRange.setValues([targetVals]);
            updatedCount++;
          }
          lastProcessedRow = Math.max(lastProcessedRow, rowNum);
        } else {
          Logger.log('배치 중 삭제/변경된 ISBN 건너뜀: ' + isbn);
        }
      } catch (lockErr) {
        Logger.log('배치 행 기록 락 실패(ISBN ' + isbn + '): ' + lockErr);
      } finally {
        if (gotLock) writeLock.releaseLock();
      }
    }

    Utilities.sleep(150);
  }

  props.setProperty(DAILY_ENRICH_CURSOR_KEY, String(lastProcessedRow));
  props.setProperty(DAILY_ENRICH_USAGE_KEY, JSON.stringify({ date: todayStr, count: batchUsedToday + apiCalls }));
  Logger.log(
    '정보나루 자동 보강 완료: 마지막 행=' + lastProcessedRow + '/' + lastRow +
    ', 갱신=' + updatedCount + '권, 이번 호출=' + apiCalls + '회 (오늘 누적 앱=' + appUsedToday + '+배치=' + (batchUsedToday + apiCalls) + '/' + DAILY_ENRICH_TOTAL_LIMIT + ')' +
    (stoppedByTime ? ' [4분30초 안전종료]' : '')
  );
}

/* =========================================================
 * [1회 실행용] 기존 전체_도서_리스트(22열) + 북마크 시트 → 통합 23열 안전 이관
 * - 기존 시트는 백업 탭으로 복제한 뒤 새 23열 구조로 병합합니다.
 * - 이미 내 서재에 있는 책은 북마크에서 자동 제외됩니다.
 * ========================================================= */
function migrateToUnifiedSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const libSheet = ss.getSheetByName(LIBRARY_SHEET_NAME);
  if (!libSheet) throw new Error('전체_도서_리스트 시트를 찾을 수 없습니다.');

  const stamp = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyyMMdd_HHmm');
  const backupName = LIBRARY_SHEET_NAME + '_백업_' + stamp;
  if (!ss.getSheetByName(backupName)) {
    libSheet.copyTo(ss).setName(backupName);
  }

  const lastRow = libSheet.getLastRow();
  const lastCol = Math.max(libSheet.getLastColumn(), 22);
  const oldHeaders = libSheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h || '').trim());
  const oldRows = lastRow >= 2 ? libSheet.getRange(2, 1, lastRow - 1, lastCol).getValues() : [];

  const idxOf = (names) => {
    for (let i = 0; i < names.length; i++) {
      const idx = oldHeaders.indexOf(names[i]);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const cTitle = idxOf(['책 제목']);
  const cAuthor = idxOf(['저자']);
  const cTrans = idxOf(['저자 외']);
  const cPub = idxOf(['출판사']);
  const cYear = idxOf(['출간연도']);
  const cIsbn = idxOf(['ISBN']);
  const cKdc = idxOf(['분류']);
  const cSeries = idxOf(['시리즈']);
  const cVol = idxOf(['시리즈 넘버']);
  const cOwn = idxOf(['소장 상태', '소장/대여']);
  const cEbook = idxOf(['eBook', 'e-book']);
  const cSource = idxOf(['소장·대여처', '소장처/대여처']);
  const cDue = idxOf(['반납예정일']);
  const cStatus = idxOf(['독서 상태']);
  const cRating = idxOf(['평점']);
  const cStart = idxOf(['시작일']);
  const cFinish = idxOf(['완독일']);
  const cSubject = idxOf(['주제']);
  const cTags = idxOf(['태그']);
  const cReview = idxOf(['한줄평']);
  const cMemo = idxOf(['메모']);
  const cCover = idxOf(['표지URL']);
  const cDesc = idxOf(['줄거리']);

  const newRows = [];
  const ownedIsbns = {};
  const ownedTitles = {};

  oldRows.forEach(r => {
    const title = cTitle >= 0 ? String(r[cTitle] || '').trim() : '';
    const isbn = cIsbn >= 0 ? String(r[cIsbn] || '').trim() : '';
    if (!title && !isbn) return;
    let own = cOwn >= 0 ? String(r[cOwn] || '').trim() : '';
    if (own === '대여중') own = '대여 중';
    if (!own) own = '소장';
    const isBm = isBookmarkStatusVal_(own);

    const out = new Array(LIBRARY_HEADERS.length).fill('');
    out[COL.title] = title;
    out[COL.author] = cAuthor >= 0 ? String(r[cAuthor] || '').trim() : '';
    out[COL.translator] = cTrans >= 0 ? String(r[cTrans] || '').trim() : '';
    out[COL.publisher] = cPub >= 0 ? String(r[cPub] || '').trim() : '';
    out[COL.pubYear] = cYear >= 0 ? String(r[cYear] || '').trim() : '';
    out[COL.isbn] = isbn;
    out[COL.kdc] = cKdc >= 0 ? String(r[cKdc] || '').trim() : '';
    out[COL.series] = cSeries >= 0 ? String(r[cSeries] || '').trim() : '';
    out[COL.vol] = cVol >= 0 ? sanitizeSeriesNumber_(r[cVol]) : '';
    out[COL.ownership] = own;
    out[COL.ebook] = cEbook >= 0 ? String(r[cEbook] || '').trim() : '';
    out[COL.source] = cSource >= 0 ? normalizeSourceNameServer_(r[cSource]) : '';
    out[COL.dueDate] = cDue >= 0 ? formatDateCell(r[cDue]) : '';
    out[COL.status] = cStatus >= 0 ? String(r[cStatus] || '').trim() : '';
    out[COL.rating] = cRating >= 0 ? String(r[cRating] || '').trim() : '';
    out[COL.startDate] = cStart >= 0 ? formatDateCell(r[cStart]) : '';
    out[COL.finishDate] = cFinish >= 0 ? formatDateCell(r[cFinish]) : '';
    const mergedRawTags = [
      cSubject >= 0 ? String(r[cSubject] || '').trim() : '',
      cTags >= 0 ? String(r[cTags] || '').trim() : ''
    ].filter(Boolean).join(', ');
    const cleanTags = [];
    mergedRawTags.split(/[,，\n#]+/).map(t => t.trim()).filter(Boolean).forEach(t => {
      if (/^(종이책|e-?book|이북|전자책)$/i.test(t)) return;
      if (cleanTags.indexOf(t) === -1) cleanTags.push(t);
    });
    out[COL.tags] = cleanTags.join(', ');
    out[COL.review] = cReview >= 0 ? String(r[cReview] || '').trim() : '';
    out[COL.memo] = cMemo >= 0 ? String(r[cMemo] || '').trim() : '';
    out[COL.cover] = cCover >= 0 ? String(r[cCover] || '').trim() : '';
    out[COL.description] = cDesc >= 0 ? String(r[cDesc] || '').trim().slice(0, 4500) : '';
    newRows.push(out);

    if (!isBm) {
      const nIsbn = normalizeIsbnServer_(isbn);
      if (nIsbn) ownedIsbns[nIsbn] = true;
      const nTitle = normalizeTitleForDup(title);
      if (nTitle) ownedTitles[nTitle] = true;
    }
  });

  // 기존 북마크 시트 병합 (내 서재에 이미 있는 책은 자동 제외)
  let migratedBm = 0;
  let skippedOwnedBm = 0;
  const bmSheet = ss.getSheetByName(LEGACY_BOOKMARK_SHEET_NAME);
  if (bmSheet && bmSheet.getLastRow() >= 2) {
    const bmCols = bmSheet.getLastColumn();
    const bmH = bmSheet.getRange(1, 1, 1, bmCols).getValues()[0].map(h => String(h || '').trim().toLowerCase());
    const bmVals = bmSheet.getRange(2, 1, bmSheet.getLastRow() - 1, bmCols).getValues();
    const bIdx = (k, fallback) => { const p = bmH.indexOf(k); return p !== -1 ? p : fallback; };
    bmVals.forEach(r => {
      const isbn = String(r[bIdx('isbn', 0)] || '').trim();
      const title = String(r[bIdx('title', 1)] || '').trim();
      if (!isbn && !title) return;
      const nIsbn = normalizeIsbnServer_(isbn);
      const nTitle = normalizeTitleForDup(title);
      if ((nIsbn && ownedIsbns[nIsbn]) || (nTitle && ownedTitles[nTitle])) {
        skippedOwnedBm++;
        return;
      }
      const out = new Array(LIBRARY_HEADERS.length).fill('');
      out[COL.title] = title;
      out[COL.author] = String(r[bIdx('author', 5)] || '').trim();
      out[COL.pubYear] = String(r[bIdx('pubyear', 6)] || '').trim();
      out[COL.isbn] = isbn;
      out[COL.ownership] = BOOKMARK_STATUS_VALUE;
      out[COL.tags] = String(r[bIdx('tags', 7)] || '').split(/[,，\n#]+/).map(t => t.trim()).filter(t => t && !/^(종이책|e-?book|이북|전자책)$/i.test(t)).filter((t, idx, arr) => arr.indexOf(t) === idx).join(', ');
      out[COL.memo] = String(r[bIdx('memo', 4)] || '').trim();
      out[COL.cover] = String(r[bIdx('cover', 2)] || '').trim();
      out[COL.description] = String(r[bIdx('description', 8)] || '').trim().slice(0, 4500);
      newRows.push(out);
      migratedBm++;
    });
  }

  libSheet.clearContents();
  libSheet.getRange(1, 1, 1, LIBRARY_HEADERS.length).setValues([LIBRARY_HEADERS]);
  if (newRows.length > 0) {
    const writeRange = libSheet.getRange(2, 1, newRows.length, LIBRARY_HEADERS.length);
    writeRange.setNumberFormat('@');
    writeRange.setValues(newRows);
  }
  resetDailyEnrichCursor();
  Logger.log('통합 시트 이관 완료: 백업=' + backupName + ', 총 ' + newRows.length + '행 (북마크 이관=' + migratedBm + ', 내 서재 중복 자동해제=' + skippedOwnedBm + ')');
}


/* =========================================================
 * [v202] 맞춤형 태그 간략화 엔진 + 일괄 정리 함수 simplifyAllTags()
 * - 분류 중복 장르·정보나루 일반명사 노이즈·형태 태그 자동 제거
 * - 확정 대표 태그 11개(SF, 진화·생명, 우주, 기초과학, 페미니즘·젠더, 정치, 사회, 심리·행동, 종교·무신론, 고전, 만화)로 통합
 * - 퀴어/LGBTQ -> 페미니즘·젠더 통합 (BL과 완전 분리)
 * - BL 책의 공/수·소재 키워드 및 직접 입력 키워드 안전 보존
 * ========================================================= */
const TAG_SYNONYM_RULES_ = [
  { target: 'SF', re: /^(sf|sf판타지선|장르소설정기간행물|공상과학|사이버펑크|디스토피아|스페이스오페라)$/i },
  { target: '진화/생명', re: /^(진화|진화론|생명|유전자|이기적\s*유전자|생명과학|생물진화|생물학|다윈|통섭|바이오|미토콘드리아|진화생물학)$/i },
  { target: '동물/생태', re: /^(동물|동물권|동물학대|동물윤리|인간동물학|고양이|길고양이|반려동물|야생동물|곤충|바퀴벌레|생태|생태학|도시생태|생태윤리|환경|비건|비거니즘|채식|육식|축산|해충|침입종)$/i },
  { target: '우주', re: /^(우주|천문학|천체|지구|코스모스|블랙홀|행성|우주론)$/i },
  { target: '과학일반', re: /^(기초과학|과학일반|과학사|과학철학|과학자|물리학|물리|화학|나노화학|수학|미적분|개념시리즈|양자|양자역학|상대성이론)$/i },
  { target: '페미니즘/젠더', re: /^(여성|여자|페미니즘|젠더|여성학|퀴어|lgbtq|성소수자|성평등|여권|여성혐오|마녀사냥)$/i },
  { target: '혐오/차별', re: /^(혐오|혐오표현|차별|혐중|반중|호남혐오|지역주의|인종주의|인종차별|연령주의|배제|편견|타자화|부족주의|능력주의|우생학|모멸감|소수자)$/i },
  { target: '반지성/유사과학', re: /^(반지성주의|반지성|유사과학|음모론|창조과학|창조론|지적설계|지구평평설|탈진실|포스트트루스|가짜뉴스|회의주의|과학부정|반진화론|미신)$/i },
  { target: '정치', re: /^(정치|정치학|극우|극단주의|파시즘|권위주의|독재|민주주의|국가|전쟁|국제정치|외교|정당|선거|지정학|진보|보수|북한|남북갈등|분단|반공주의)$/i },
  { target: '사회', re: /^(사회|사회학|사회문제|사회윤리|노동|인권|불평등|빈곤|계급|공정|환대)$/i },
  { target: '심리/행동', re: /^(심리|심리학|진화심리학|도덕심리|행동|행동경제|행동경제학|뇌과학|신경과학|신경정치학|인지|인지과학|인지심리|편향|확증편향|설득|습관|정신분석|프로이트)$/i },
  { target: '종교', re: /^(과학·종교|종교·무신론|종교|기독교|개신교|가톨릭|불교|복음주의|근본주의|문자주의|신앙|무신론|신학|성경|성서|종교사회학|유신진화론|교회|그리스도인)$/i },
  { target: '고전', re: /^(고전|세계고전|동양고전|서양고전)$/i },
  { target: '만화', re: /^(만화|그래픽노블|웹툰|코믹스)$/i }
];

const BL_KEEP_RE_ = /^(bl|미남수|미인수|무심수|단정수|강수|능력수|연상수|연하수|미남공|미인공|강공|무심공|집착공|재벌공|다정공|연하공|연상공|능글공|후회공|광공|재회물|현대물|연예계|오해\/착각|오메가버스|가이드버스|캠퍼스물|사내연애|계약연애|배틀연애|구원물|성장물|일상물|판타지물|사건물|추리물|로맨스|힐링물)$/i;

const NOISE_TAG_RE_ = /^(종이책|e-?book|이북|전자책|문학|서양문학|한국문학|영미문학|일본문학|아동문학|아동청소년|청소년|철학|ㆍ철학|철학이야기|청소년\s*철학|인문학|인문|과학|자연과학|사회과학|역사|에세이|정기간행물|총류|소설|장편소설|단편소설|사람|인간|세계|세상|자신|생각|마음|문제|질문|연구|지식|시간|인생|시대|돋보기|선정|시리즈|the|chapter|개인출간|이야기|책|독서|읽기|공부|대화|자유|문화|사랑|행복|남자|아이|아이들|엄마|아버지|선생님|이름|가지|한국|미국|일본|프랑스|중국|독일|서양|최재천|도킨스|유시민|베르베르|김영하|톨스토이|셰익스피어|세인트클레어|에드워드|트와일라잇|오셀로|레\s*미제라블|삼체|자서전|영화|베스트셀러|추천도서|신간)$/i;

function simplifyTagListServer_(rawTags, kdcCategory, isBlBook) {
  const tokens = String(rawTags || '')
    .split(/[,，\n#]+/)
    .map(t => t.trim().replace(/·/g, '/'))
    .filter(Boolean);

  const out = [];
  const pushUnique = (val) => {
    if (val && out.indexOf(val) === -1) out.push(val);
  };

  const blMode = isBlBook || /^bl$/i.test(String(kdcCategory || '').trim());

  tokens.forEach(tok => {
    // 1. BL 책이거나 BL 전용 키워드는 퀴어/젠더와 분리하여 원형 보존
    if (BL_KEEP_RE_.test(tok)) {
      if (tok.toLowerCase() === 'bl') return; // 분류에 이미 BL이 있으면 중복 생략, 아니면 유지
      pushUnique(tok);
      return;
    }
    // 2. 대표 관심 주제 매핑
    for (let i = 0; i < TAG_SYNONYM_RULES_.length; i++) {
      if (TAG_SYNONYM_RULES_[i].re.test(tok)) {
        pushUnique(TAG_SYNONYM_RULES_[i].target);
        return;
      }
    }
    // 3. 노이즈·분류중복·저자중복 제거
    if (NOISE_TAG_RE_.test(tok)) return;
    // BL 책에 직접 입력한 커스텀 키워드는 보존
    if (blMode && tok.length <= 12) {
      pushUnique(tok);
    }
  });

  return blMode ? out.slice(0, 6) : out.slice(0, 3);
}

/**
 * [1회 실행용] 전체_도서_리스트 시트의 기존 태그를 맞춤형 간략화 규칙으로 일괄 정리합니다.
 * 실행 전 자동으로 백업 탭을 생성하므로 안전합니다.
 */
function simplifyAllTags() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(LIBRARY_SHEET_NAME);
  if (!sheet) throw new Error('전체_도서_리스트 시트를 찾을 수 없습니다.');

  const stamp = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyyMMdd_HHmm');
  const backupName = LIBRARY_SHEET_NAME + '_태그백업_' + stamp;
  if (!ss.getSheetByName(backupName)) {
    sheet.copyTo(ss).setName(backupName);
  }

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;

  const range = sheet.getRange(2, 1, lastRow - 1, LIBRARY_HEADERS.length);
  const vals = range.getValues();
  let changedRows = 0;

  for (let i = 0; i < vals.length; i++) {
    const r = vals[i];
    const orig = String(r[COL.tags] || '').trim();
    if (!orig) continue;
    const kdc = String(r[COL.kdc] || '').trim();
    const isBl = /^bl$/i.test(kdc) || /(^|,)\s*bl\s*(,|$)/i.test(orig);
    const simplified = simplifyTagListServer_(orig, kdc, isBl).join(', ');
    if (simplified !== orig) {
      r[COL.tags] = simplified;
      changedRows++;
    }
  }

  if (changedRows > 0) {
    range.setValues(vals);
  }
  Logger.log('태그 간략화 완료: 백업=' + backupName + ', 정리된 행=' + changedRows + '/' + vals.length);
}


/* =========================================================
 * [v205] 책 제목 · 저자 · 분류 · 줄거리 기반 14개 대표 태그 자동 채우기
 * - Apps Script 편집기 상단에서 autoFillTagsFromBookContent() 1회 실행
 * - 기존 태그(BL 키워드 포함)는 보존하고, 비어 있거나 누락된 대표 태그를 최대 3개까지 채웁니다.
 * - 문학(소설) 책에 줄거리 단어 때문에 비문학 태그가 잘못 붙는 오탐을 차단합니다.
 * ========================================================= */
const CONTENT_TAG_RULES_ = [
  {
    tag: 'SF',
    tkRe: /(SF|에스에프|공상과학|사이버펑크|디스토피아|삼체|파운데이션|듄\b|멋진\s*신세계|1984|화씨\s*451|스페이스\s*오페라|안드로이드|타임머신)/i,
    dRe: /(SF\s*소설|사이언스\s*픽션|공상과학|사이버펑크|디스토피아|외계\s*문명|외계\s*지성체|인공지능\s*로봇|성간\s*여행)/i,
    allowFic: true
  },
  {
    tag: '반지성/유사과학',
    tkRe: /(반지성|유사과학|음모론|창조과학|창조론|지적\s*설계|지구\s*평평|평평한\s*지구|탈진실|포스트트루스|가짜\s*뉴스|회의주의|과학\s*부정|반진화론|악령이\s*출몰|의혹을\s*팝니다|왜\s*사람들은\s*이상한)/i,
    dRe: /(반지성주의|유사과학|창조과학|지적\s*설계론|지구평평설|탈진실|과학\s*부정론|음모론)/i,
    allowFic: false
  },
  {
    tag: '혐오/차별',
    tkRe: /(혐오|차별|편견|혐중|반중|짱깨주의|전라디언|호남\s*혐오|지역주의|인종주의|인종\s*차별|연령주의|능력주의|우생학|모멸감|부족주의|선량한\s*차별|말이\s*칼이|편향의\s*종말)/i,
    dRe: /(혐오\s*표현|혐오\s*범죄|구조적\s*차별|인종\s*차별|성차별|연령\s*차별|소수자\s*혐오|타자화|우생학|능력주의|부족\s*본능)/i,
    allowFic: false
  },
  {
    tag: '심리/행동',
    tkRe: /(심리학|심리|진화심리|도덕심리|행동경제|뇌과학|신경과학|인지과학|넛지|설득의|습관|정신분석|프로이트|트라우마|바른\s*마음|행동\s*\(|조너선\s*하이트|새폴스키|카너먼)/i,
    dRe: /(심리학|진화심리|행동경제|뇌과학|신경과학|인지과학|인지\s*편향|확증\s*편향|정신분석|심리적\s*방어기제)/i,
    allowFic: false
  },
  {
    tag: '진화/생명',
    tkRe: /(진화론|진화생물|진화|유전자|DNA|게놈|세포|미토콘드리아|생명과학|생물학|다윈|도킨스|최재천|스티븐\s*제이\s*굴드|통섭|미생물|바이러스|호모\s*사피엔스|생명의\s*기원)/i,
    dRe: /(진화론|자연선택|진화생물학|분자생물학|유전학|게놈|미토콘드리아|생명과학)/i,
    allowFic: false
  },
  {
    tag: '동물/생태',
    tkRe: /(동물권|동물\s*해방|동물학대|동물원|동물\s*윤리|길고양이|길냥이|고양이|반려동물|야생동물|바퀴벌레|곤충|개미|꿀벌|조류|생태계|생태학|생태적|기후\s*위기|지구\s*온난화|비건|비거니즘|채식|육식|축산|침입종)/i,
    dRe: /(동물권|동물\s*해방|동물학대|길고양이|인간동물학|도시\s*생태|생태\s*윤리|비거니즘|종차별주의|공장식\s*축산|침입종)/i,
    allowFic: false
  },
  {
    tag: '우주',
    tkRe: /(우주론|우주|천문학|천체|코스모스|빅뱅|블랙홀|은하|행성|태양계|칼\s*세이건|스티븐\s*호킹|닐\s*디그래스|브라이언\s*그린|암흑\s*에너지)/i,
    dRe: /(우주론|천문학|천체물리학|빅뱅\s*우주|블랙홀|암흑\s*물질|암흑\s*에너지)/i,
    allowFic: false
  },
  {
    tag: '과학일반',
    tkRe: /(과학일반|과학사|과학철학|과학자의|과학수다|물리학|물리의|양자\s*역학|양자\s*물리|열역학|화학|주기율표|원소|나노화학|수학|미적분|로그의|삼각함수|기하학|파인만|뉴턴|아인슈타인|패러다임|과학혁명)/i,
    dRe: /(물리학|양자역학|상대성이론|화학|주기율표|수학|미적분|과학사|과학철학)/i,
    allowFic: false
  },
  {
    tag: '페미니즘/젠더',
    tkRe: /(페미니즘|페미니스트|젠더|여성학|여성\s*혐오|가부장|성평등|여권|퀴어|LGBTQ|성소수자|동성애|트랜스젠더|마녀사냥|자기만의\s*방|보부아르|여성\s*세계사|여성시대)/i,
    dRe: /(페미니즘|젠더|여성학|여성\s*혐오|가부장제|퀴어|성소수자|LGBTQ)/i,
    allowFic: true
  },
  {
    tag: '종교',
    tkRe: /(기독교|개신교|가톨릭|불교|이슬람|종교|신학|성경|성서|복음주의|근본주의|문자주의|무신론|유신론|창조주|만들어진\s*신|신을\s*찾는|주문을\s*깨다|신의\s*언어|교회|그리스도인|전광훈|목사)/i,
    dRe: /(기독교|개신교|종교사회학|복음주의|근본주의|문자주의|무신론|유신진화론|창조주|성서\s*비평)/i,
    allowFic: false
  },
  {
    tag: '정치',
    tkRe: /(정치학|정치철학|정치|민주주의|파시즘|극우|우파|극단주의|권위주의|독재|전체주의|국가란|자유주의|사회계약|마르크스|자본론|반공주의|진보|보수|북한|남북갈등|분단|통일|선거|투표|정당|유시민|정의란|전광훈)/i,
    dRe: /(정치학|민주주의|파시즘|극우|권위주의|전체주의|자유주의|사회계약론|남북관계|대북정책|진보와\s*보수)/i,
    allowFic: false
  },
  {
    tag: '사회',
    tkRe: /(사회학|사회\s*문제|불평등|빈곤|계급|노동|인권|자본주의|경제학|경제경영|공정|환대|뒤르켐|막스\s*베버|푸코|부르디외|지적\s*대화)/i,
    dRe: /(사회학|사회\s*불평등|계급\s*문제|노동\s*문제|인권\s*문제|자본주의\s*체제|경제학)/i,
    allowFic: false
  },
  {
    tag: '고전',
    tkRe: /(고전|셰익스피어|오셀로|햄릿|맥베스|톨스토이|도스토옙스키|빅토르\s*위고|레\s*미제라블|제인\s*오스틴|브론테|제인\s*에어|디킨스|카프카|헤르만\s*헤세|데미안|플라톤|아리스토텔레스|소크라테스|논어|맹자|노자|장자|사기\b|루소|칸트|니체|데카르트|스피노자|마키아벨리|월든|동물농장|노인과\s*바다)/i,
    dRe: /(세계\s*문학\s*고전|철학\s*고전|인문학\s*고전|고전\s*명작)/i,
    allowFic: true
  },
  {
    tag: '만화',
    tkRe: /(만화|그래픽노블|웹툰|코믹스|하트스토퍼)/i,
    dRe: /(만화|그래픽노블|웹툰)/i,
    allowFic: true
  }
];

function inferTagsForSingleBook_(book) {
  if (!book) return '';
  const title = String(book.title || '').trim();
  if (!title) return '';
  const author = String(book.author || '').trim();
  const kdc = String(book.kdc || '').trim();
  if (/^bl$/i.test(kdc)) return '';
  const desc = String(book.description || '').trim().slice(0, 500);
  const isFiction = /^문학/.test(kdc);
  const titleKdc = title + ' ' + author + ' ' + kdc;
  const tags = [];

  for (let k = 0; k < CONTENT_TAG_RULES_.length; k++) {
    const rule = CONTENT_TAG_RULES_[k];
    if (tags.indexOf(rule.tag) === -1 && rule.tkRe.test(titleKdc)) {
      tags.push(rule.tag);
    }
  }
  if (tags.length < 3 && desc) {
    for (let k = 0; k < CONTENT_TAG_RULES_.length; k++) {
      const rule = CONTENT_TAG_RULES_[k];
      if (isFiction && !rule.allowFic) continue;
      if (tags.indexOf(rule.tag) === -1 && rule.dRe.test(desc)) {
        tags.push(rule.tag);
      }
    }
  }
  return tags.slice(0, 3).join(', ');
}

function autoFillTagsFromBookContent() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(LIBRARY_SHEET_NAME);
  if (!sheet) throw new Error('전체_도서_리스트 시트를 찾을 수 없습니다.');

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;

  const range = sheet.getRange(2, 1, lastRow - 1, LIBRARY_HEADERS.length);
  const vals = range.getValues();
  let updatedRows = 0;

  for (let i = 0; i < vals.length; i++) {
    const r = vals[i];
    const title = String(r[COL.title] || '').trim();
    if (!title) continue;
    const author = String(r[COL.author] || '').trim();
    const kdc = String(r[COL.kdc] || '').trim();
    const orig = String(r[COL.tags] || '').trim();
    const desc = String(r[COL.description] || '').trim().slice(0, 500);

    // BL 책은 사용자가 직접 입력한 키워드 그대로 유지
    if (/^bl$/i.test(kdc)) continue;

    const tags = orig ? Array.from(new Set(orig.split(/[,，\n#]+/).map(t => t.trim()).filter(Boolean).map(t => (t === '과학·종교' || t === '과학/종교' || t === '종교·무신론' || t === '종교/무신론') ? '종교' : (t === '기초과학' ? '과학일반' : t.replace(/·/g, '/'))))) : [];
    const isFiction = /^문학/.test(kdc);
    const titleKdc = title + ' ' + author + ' ' + kdc;

    // 1차: 제목 · 저자 · 분류 기준 (높은 정확도)
    for (let k = 0; k < CONTENT_TAG_RULES_.length; k++) {
      const rule = CONTENT_TAG_RULES_[k];
      if (tags.indexOf(rule.tag) === -1 && rule.tkRe.test(titleKdc)) {
        tags.push(rule.tag);
      }
    }
    // 2차: 줄거리 기준 (3개 미만일 때 보강, 문학 오탐 차단)
    if (tags.length < 3 && desc) {
      for (let k = 0; k < CONTENT_TAG_RULES_.length; k++) {
        const rule = CONTENT_TAG_RULES_[k];
        if (isFiction && !rule.allowFic) continue;
        if (tags.indexOf(rule.tag) === -1 && rule.dRe.test(desc)) {
          tags.push(rule.tag);
        }
      }
    }

    const nextStr = tags.slice(0, 3).join(', ');
    if (nextStr && nextStr !== orig) {
      r[COL.tags] = nextStr;
      updatedRows++;
    }
  }

  if (updatedRows > 0) {
    range.setValues(vals);
  }
  Logger.log('대표 태그 자동 채우기 완료: 보강된 행=' + updatedRows + '/' + vals.length);
}
