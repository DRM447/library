/* =========================================================
 * All Books 홈 대시보드 · 북마크 · 관심 작가 · 신간 알림 (bookmark.js)
 * ========================================================= */
 /* =========================================================
 * 홈 독서 대시보드 (검색 전)
 * ========================================================= */
 function resetToHomeDashboard(_fromTab = false) {
 if (!_fromTab && typeof switchAppTab === 'function' && currentAppTab !== 'home') { switchAppTab('home', { skipReset: true }); }
 isSearchActive = false;
 document.getElementById('searchInput').value = '';
 updateSearchClearBtn();
 
 document.getElementById('recentSearchArea').classList.add('hidden');
 document.getElementById('postSearchOwnedCard')?.classList.add('hidden');
 document.getElementById('searchResultsCard').classList.add('hidden');
 document.getElementById('mainBookResultCard').classList.add('hidden');
 document.getElementById('linksCard').classList.add('hidden');
 document.getElementById('apiLibraryBox').classList.add('hidden');
 document.getElementById('apiSameAuthorBox').classList.add('hidden');
 document.getElementById('apiRecommendBox').classList.add('hidden');
 renderHomeReadingDashboard();
 }

 function computeLibraryStats() {
 const total = myOwnedBooks.length;
 let borrowedCount = 0;
 let soldCount = 0;
 let ebooks = 0;
 let done = 0;
 let doneThisYear = 0;
 let reading = 0;
 let ratingSum = 0;
 let ratingCount = 0;
 const readingTagMap = new Map();
 const currentYear = String(new Date().getFullYear());

 myOwnedBooks.forEach(b => {
 if (isOwnedSold(b)) soldCount++;
 else if (isOwnedBorrowed(b)) borrowedCount++;
 if (isOwnedEbook(b)) ebooks++;
 const st = normalizeReadingStatus(b.status);
 if (st === '완독') {
 done++;
 if (String(b.finishDate || '').startsWith(currentYear)) {
 doneThisYear++;
 }
 } else if (st === '읽는 중') {
 reading++;
 String(b.tags || '').split(',').forEach(t => {
 const clean = t.trim();
 if (clean && clean !== '전자책') readingTagMap.set(clean, (readingTagMap.get(clean) || 0) + 1);
 });
 }

 const r = parseRating(b.rating);
 if (r > 0) { ratingSum += r; ratingCount++; }
 });

 const topReadingTagEntry = Array.from(readingTagMap.entries()).sort((a, b) => b[1] - a[1])[0];
 const bookmarks = safeReadJson('myBookmarks', []);

 return {
 total,
 ownedOnly: total - borrowedCount - soldCount,
 borrowedCount,
 soldCount,
 paper: total - ebooks,
 ebooks,
 done,
 doneThisYear,
 reading,
 donePct: total > 0 ? Math.round((done / total) * 100) : 0,
 avgRating: ratingCount > 0 ? (ratingSum / ratingCount).toFixed(1) : '-',
 topReadingTag: topReadingTagEntry ? topReadingTagEntry[0] : '',
 bookmarkCount: bookmarks.length
 };
 }

 function getOwnedBookThumbUrl(b, cacheObj = null) {
 if (!b) return NO_COVER_SVG;
 const cache = cacheObj || getBookCoverCache();
 const rawCover = String(b.cover || '').trim()
 || (b.isbn ? cache[normalizeIsbn(b.isbn)] : '')
 || cache[normalizeBookTitle(b.title)]
 || '';
 return !isPlaceholderCoverUrl(rawCover) ? normalizeCoverUrl(rawCover) : NO_COVER_SVG;
 }

 function renderHomeReadingDashboard() {
 const dash = document.getElementById('homeReadingDashboard');
 if (!dash) return;

 if (isSearchActive || myOwnedBooks.length === 0) {
 dash.classList.add('hidden');
 return;
 }

 dash.classList.remove('hidden');
 const stats = computeLibraryStats();

 const kpiStripEl = document.getElementById('homeKpiStrip'); if (kpiStripEl) kpiStripEl.innerHTML = `
 <div class="home-kpi-card" onclick="openMyLibraryModal(false, 'all')">
 <span class="home-kpi-label">전체 도서</span>
 <span class="home-kpi-value">${stats.total}권</span>
 </div>
 <div class="home-kpi-card" onclick="openMyLibraryModal(false, '완독')">
 <span class="home-kpi-label">완독 현황</span>
 <span class="home-kpi-value">${stats.done}권</span>
 </div>
 <div class="home-kpi-card" onclick="openMyLibraryModal(false, '읽는 중')">
 <span class="home-kpi-label">읽는 중</span>
 <span class="home-kpi-value">${stats.reading}권</span>
 </div>
 <div class="home-kpi-card" onclick="event.stopPropagation(); toggleBookmarkModal();">
 <span class="home-kpi-label">내 북마크</span>
 <span class="home-kpi-value">${stats.bookmarkCount}권</span>
 </div>
 `;

 const borrowedBooks = myOwnedBooks
 .filter(b => isOwnedBorrowed(b) && !isOwnedSold(b) && !isOwnedReturned(b) && !isOwnedEbook(b) && !String(b.finishDate || '').trim() && !['완독', '중단'].includes(normalizeReadingStatus(b.status)))
 .slice()
 .sort((a, b) => {
 const da = String(a.dueDate || '').trim();
 const db = String(b.dueDate || '').trim();
 if (da && db) return da.localeCompare(db);
 if (da) return -1;
 if (db) return 1;
 return (Number(b.row) || 0) - (Number(a.row) || 0);
 });
 const borrowCountEl = document.getElementById('homeBorrowedCountText');
 if (borrowCountEl) borrowCountEl.innerText = `총 ${borrowedBooks.length}권`;
 const readingEl = document.getElementById('homeReadingNowList');
 if (borrowedBooks.length === 0) {
 readingEl.innerHTML = `
 <div class="empty-state-illust-wrap">
 <img class="empty-state-illust-img" src="${ILLUST_BORROWED_BOOKS}" alt="대여 도서">
 <span>현재 대여 중인 도서가 없어요.<br>빌린 책을 등록하면 반납일과 함께 바로 확인할 수 있어요.</span>
 </div>
 `;
 } else {
 const defaultVisible = 3;
 const visibleBorrowed = isHomeBorrowedExpanded ? borrowedBooks : borrowedBooks.slice(0, defaultVisible);
 const toggleBtnHtml = borrowedBooks.length > defaultVisible
 ? `<button type="button" class="home-more-btn" onclick="toggleHomeBorrowedExpand()">${isHomeBorrowedExpanded ? '접기 ▲' : `더보기 (+${borrowedBooks.length - defaultVisible}권) ▼`}</button>`
 : '';
 const homeCoverCache = getBookCoverCache();
 readingEl.innerHTML = visibleBorrowed.map(b => {
 const idx = myOwnedBooks.indexOf(b);
 const dueBadge = getDueDateBadgeHtml(b);
 const src = getOwnedSource(b);
 const st = normalizeReadingStatus(b.status);
 const logoSrc = getLibraryLogoSrc(src);
 const thumbUrl = getOwnedBookThumbUrl(b, homeCoverCache);
 const srcHtml = src
 ? `<span style="display:inline-flex; align-items:center;">${logoSrc ? `<img src="${escapeHtml(logoSrc)}" class="home-lib-logo" alt="" onerror="this.style.display='none'">` : ''}${escapeHtml(src)}</span>`
 : '';
 const metaParts = [srcHtml, escapeHtml(formatAuthorWithSuffix(b.author)), st ? escapeHtml(st) : ''].filter(Boolean);
 return `
 <div class="owned-mini-row clickable" onclick="openOwnedEditModalByIndex(${idx})">
 <img class="home-borrow-thumb ${getCoverStatusBorderCls(b)}" src="${escapeHtml(thumbUrl)}" alt="" loading="lazy" onerror="this.onerror=null;this.src=NO_COVER_SVG">
 <div class="owned-mini-info">
 <p class="owned-mini-title">${escapeHtml(formatOwnedTitle(b))} ${dueBadge}</p>
 <p class="owned-mini-meta">${metaParts.join(' · ')}</p>
 </div>
 </div>
 `;
 }).join('') + toggleBtnHtml;
 }

 renderHomeNewReleaseCard();
 if (!currentRandomPick || !myOwnedBooks.includes(currentRandomPick)) {
 pickRandomUnreadBook();
 } else {
 renderRandomPickCard();
 }
 refreshIcons();
 }

 function toggleHomeBorrowedExpand() {
 isHomeBorrowedExpanded = !isHomeBorrowedExpanded;
 renderHomeReadingDashboard();
 }

 function openMyLibraryThisYearDone() {
 const sortEl = document.getElementById('myLibSortSelect');
 if (sortEl) sortEl.value = 'finishDate';
 openMyLibraryModal(false, '완독');
 }

 function openMyLibraryByTag(tag) {
 openMyLibraryModal(false, '읽는 중');
 if (tag) setMyLibTagFilter(tag);
 }

 function pickRandomUnreadBook(shuffle = false) {
 const eligible = myOwnedBooks.filter(b => {
 if (isOwnedSold(b) || isOwnedReturned(b)) return false;
 if (String(b.finishDate || '').trim()) return false;
 const st = normalizeReadingStatus(b.status);
 return st !== '완독' && st !== '중단' && st !== '중지';
 });
 if (eligible.length === 0) {
 currentRandomPick = null;
 currentRandomPicks = [];
 renderRandomPickCard();
 return;
 }
 const shuffleArr = (arr) => {
 const copy = arr.slice();
 for (let i = copy.length - 1; i > 0; i--) {
 const j = Math.floor(Math.random() * (i + 1));
 [copy[i], copy[j]] = [copy[j], copy[i]];
 }
 return copy;
 };
 const pickFromPool = (pool, count, prevSet) => {
 const shuffled = shuffleArr(pool);
 const res = [];
 for (const b of shuffled) {
 if (shuffle && prevSet.has(b) && pool.length > count) continue;
 res.push(b);
 if (res.length >= count) break;
 }
 for (const b of shuffled) {
 if (res.length >= count) break;
 if (!res.includes(b)) res.push(b);
 }
 return res;
 };

 const prevSet = new Set(currentRandomPicks);
 const isQualifyingBorrowed = (b) => {
 if (!isOwnedBorrowed(b)) return false;
 if (!isOwnedEbook(b)) return true;
 const diff = getDueDaysDiff(b.dueDate);
 return diff !== null && diff < 60;
 };
 const borrowedPool = eligible.filter(isQualifyingBorrowed);
 const readingPool = eligible.filter(b => normalizeReadingStatus(b.status) === '읽는 중' && !isQualifyingBorrowed(b));

 let picked = [];
 if (borrowedPool.length > 0) {
 picked = pickFromPool(borrowedPool, 2, prevSet);
 if (picked.length < 2 && readingPool.length > 0) {
 const extra = pickFromPool(readingPool, 2 - picked.length, prevSet);
 picked = picked.concat(extra);
 }
 } else if (readingPool.length > 0) {
 picked = pickFromPool(readingPool, 2, prevSet);
 } else {
 picked = pickFromPool(eligible, 2, prevSet);
 }

 currentRandomPicks = picked;
 currentRandomPick = picked[0] || null;
 renderRandomPickCard();
 }

 function renderRandomPickCard() {
 const container = document.getElementById('homeRandomPickContainer');
 if (!container) return;

 const undoBarHtml = lastStartReadingUndo ? `
 <div class="inline-undo-bar">
 <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">'${escapeHtml(formatOwnedTitle(lastStartReadingUndo.book))}' 읽는 중</span>
 <button type="button" class="inline-undo-btn" onclick="undoStartReadingOwned()">실행 취소</button>
 </div>
 ` : '';

 if (!currentRandomPicks || currentRandomPicks.length === 0) {
 container.innerHTML = `${undoBarHtml}<div class="empty-state-illust-wrap"><img class="empty-state-illust-img" src="${ILLUST_WHAT_TO_READ}" alt=""><span>추천할 도서가 없습니다.</span></div>`;
 return;
 }

 const cardsHtml = currentRandomPicks.map(b => {
 const idx = myOwnedBooks.indexOf(b);
 const ebook = isOwnedEbook(b);
 const st = normalizeReadingStatus(b.status);
 const authorDisplay = formatAuthorWithSuffix(b.author);
 const fmtBadge = ebook
 ? '<span class="mylib-badge src-ebook-fmt">e-book</span>'
 : '<span class="mylib-badge src-paper-fmt">종이책</span>';
 const tags = String(b.tags || '').split(',').map(t => t.trim()).filter(t => t && !isEbookTagToken(t)).slice(0, 3)
 .map(t => `<span class="mylib-badge">#${escapeHtml(t)}</span>`).join('');
 const randomThumbUrl = getOwnedBookThumbUrl(b);
 return `
 <div class="random-pick-box clickable" onclick="openOwnedEditModalByIndex(${idx})">
 <div class="random-pick-thumb-wrap ${getCoverStatusBorderCls(b)}">
 ${getCoverOwnershipObiHtml(b)}
 ${getCoverDoneStampHtml(b)}
 <img class="random-pick-thumb" src="${escapeHtml(randomThumbUrl)}" alt="" loading="lazy" onerror="this.onerror=null;this.src=NO_COVER_SVG">
 </div>
 <div class="random-pick-body">
 <p class="random-pick-title">${escapeHtml(formatOwnedTitle(b))}</p>
 <p class="random-pick-meta" style="font-weight:700; color:#374151;">${escapeHtml(authorDisplay)}${b.publisher ? ' · ' + escapeHtml(b.publisher) : ''}${getOwnedSeries(b) ? ' · ' + escapeHtml(getOwnedSeries(b)) : ''}</p>
 <div class="mylib-item-badges">${fmtBadge}${getDueDateBadgeHtml(b)}${st ? `<span class="mylib-badge ${st === '읽는 중' ? 'status-reading' : 'status-planned'}">${escapeHtml(st)}</span>` : ''}${tags}</div>
 ${st !== '읽는 중' ? `<div class="random-pick-actions" onclick="event.stopPropagation()"><button class="owned-action-btn add" onclick="startReadingOwnedByIndex(${idx})">읽기 시작</button></div>` : ''}
 </div>
 </div>
 `;
 }).join('');

 container.innerHTML = `${undoBarHtml}<div class="home-random-stack">${cardsHtml}</div>`;
 }

 async function startReadingOwnedByIndex(idx) {
 const b = myOwnedBooks[idx];
 if (!b) return;
 const prevSnapshot = {
 row: b.row,
 title: b.title,
 author: b.author,
 prevStatus: b.status || '',
 prevStartDate: b.startDate || '',
 book: { ...b }
 };
 try {
 const res = await sendSheetPost({
 target: 'library',
 action: 'lib_update',
 row: b.row,
 origTitle: b.title,
 origAuthor: b.author,
 book: { ...b, status: '읽는 중', startDate: b.startDate || getTodayDateStr() }
 });
 if (res && res.status === 'ok') {
 lastStartReadingUndo = prevSnapshot;
 pickRandomUnreadBook();
 showToast(`'${formatOwnedTitle(b)}' 읽는 중으로 변경했어요.`, 'success', {
 label: '실행 취소',
 onClick: () => undoStartReadingOwned()
 });
 }
 } catch (e) {
 showToast('상태 업데이트에 실패했습니다.', 'error');
 }
 }

 async function undoStartReadingOwned() {
 if (!lastStartReadingUndo) return;
 const snap = lastStartReadingUndo;
 const currentTarget = myOwnedBooks.find(x => x.row === snap.row) || snap.book;
 lastStartReadingUndo = null;
 try {
 const res = await sendSheetPost({
 target: 'library',
 action: 'lib_update',
 row: currentTarget.row,
 origTitle: currentTarget.title,
 origAuthor: currentTarget.author,
 book: { ...currentTarget, status: snap.prevStatus, startDate: snap.prevStartDate }
 });
 if (res && res.status === 'ok') {
 const restored = myOwnedBooks.find(x => x.row === currentTarget.row);
 if (restored) currentRandomPick = restored;
 renderRandomPickCard();
 showToast(`'${formatOwnedTitle(currentTarget)}' 읽기 시작을 취소했어요.`);
 }
 } catch (e) {
 showToast('실행 취소에 실패했습니다.', 'error');
 }
 }


 /* =========================================================
 * 북마크 메타 캐시 · HTTPS 보정 · 북마크 UI
 * ========================================================= */
 function getBookMetaCache() {
 try {
 return JSON.parse(localStorage.getItem('bookMetaCache')) || {};
 } catch (e) {
 return {};
 }
 }

 function saveBookMetaCache(isbn, author, pubYear) {
 const key = String(isbn || '').trim();
 if (!key) return;
 const cache = getBookMetaCache();
 cache[key] = {
 author: author || (cache[key] && cache[key].author) || '',
 pubYear: pubYear || (cache[key] && cache[key].pubYear) || ''
 };
 localStorage.setItem('bookMetaCache', JSON.stringify(cache));
 }

 let bmActiveTagFilter = 'all';
 let bmSearchQuery = '';
 let bmSortMode = 'recent';
 let bmTagsExpanded = false;
 let bmModalTagList = [];

 function syncBookmarkTagExpandBtn(tagCount) {
   const bar = document.getElementById('bookmarkTagFilterBar');
   const btn = document.getElementById('bmTagExpandBtn');
   if (!bar || !btn) return;
   bar.classList.toggle('is-expanded', bmTagsExpanded);
   const showBtn = bmTagsExpanded || tagCount >= 3 || bar.scrollWidth > bar.clientWidth + 4;
   btn.classList.toggle('hidden', !showBtn);
   btn.setAttribute('aria-expanded', bmTagsExpanded ? 'true' : 'false');
   btn.textContent = bmTagsExpanded ? '접기 ▴' : '전체보기 ▾';
 }

 function toggleBookmarkTagExpand() {
   bmTagsExpanded = !bmTagsExpanded;
   const tagCount = document.querySelectorAll('#bookmarkTagFilterBar .bm-tag-filter-chip').length;
   syncBookmarkTagExpandBtn(tagCount);
 }

 function parseBookmarkTags(raw) {
   if (Array.isArray(raw)) {
     return Array.from(new Set(raw.map(t => String(t || '').replace(/^#+/, '').trim()).filter(Boolean)));
   }
   return Array.from(new Set(
     String(raw || '')
       .split(/[,，\n#]+/)
       .map(t => t.trim())
       .filter(Boolean)
   ));
 }

 function deriveDefaultBookmarkTag(classNm, title) {
   const cleanKdc = typeof cleanCategoryDisplay === 'function' ? cleanCategoryDisplay(classNm || '') : String(classNm || '').trim();
   if (cleanKdc) {
     const parts = cleanKdc.split('>').map(s => s.trim()).filter(Boolean);
     const leaf = parts[parts.length - 1] || '';
     const top = parts[0] || '';
     const pick = (parts.length >= 2 && leaf.length <= 8 && !/총류|일반|기타/.test(leaf)) ? leaf : top;
     if (pick) return pick.replace(/\s+/g, '');
   }
   const t = String(title || '');
   if (/소설|이야기|단편|장편/.test(t)) return '소설';
   if (/에세이|산문|일기/.test(t)) return '에세이';
   if (/시집|시선/.test(t)) return '시';
   if (/경제|투자|재테크|주식|부자/.test(t)) return '경제';
   if (/심리|마음|뇌과학/.test(t)) return '심리';
   if (/역사|세계사|한국사/.test(t)) return '역사';
   if (/과학|물리|생물|우주|수학/.test(t)) return '과학';
   if (/철학|인문|사유/.test(t)) return '인문';
   return '';
 }

 function mergeBookmarksWithMeta(bookmarks) {
   const cache = getBookMetaCache();
   return (bookmarks || []).map(book => {
     const isbn = String(book.isbn || '');
     const cached = cache[isbn] || {};
     const ownedHit = (typeof findOwnedMatch === 'function' && isbn) ? findOwnedMatch({ isbn13: isbn, bookname: book.title || '', authors: book.author || '' })?.owned : null;
     const author = book.author || cached.author || ownedHit?.author || '';
     const pubYear = book.pubYear || book.publication_year || cached.pubYear || ownedHit?.pubYear || '';
     const cover = normalizeCoverUrl(book.cover || ownedHit?.cover || '');
     const rawDesc = String(book.description || cached.description || ownedHit?.description || '').trim();
     const rawTags = String(book.tags || '').trim() || (ownedHit?.tags ? parseBookmarkTags(ownedHit.tags).filter(t => !(typeof isEbookTagToken === 'function' && isEbookTagToken(t))).slice(0, 3).join(', ') : '');
     if (isbn && (author || pubYear || rawDesc)) {
       cache[isbn] = { author, pubYear, description: rawDesc || cached.description || '' };
     }
     return { ...book, cover, author, pubYear, tags: rawTags, description: rawDesc };
   });
 }

 async function enrichMissingBookmarkMeta() {
   if (isEnrichingBookmarks) return;
   if (getApiUsageRecord().count >= 450) return;
   const bookmarks = mergeBookmarksWithMeta(safeReadJson('myBookmarks', []));
   const missing = bookmarks.filter(b => b.isbn && (!b.author || !b.pubYear || !b.description || !b.tags)).slice(0, 4);
   if (missing.length === 0) return;

   isEnrichingBookmarks = true;
   const updatedItems = [];
   try {
     await Promise.all(missing.map(async (b) => {
       const isbn = String(b.isbn);
       try {
         let author = b.author || '';
         let pubYear = b.pubYear || '';
         let description = b.description || '';
         let tags = b.tags || '';
         let classNm = '';

         if (typeof fetchDetailedMetaFromData4Lib === 'function') {
           const d4lMeta = await fetchDetailedMetaFromData4Lib(isbn, false);
           if (d4lMeta) {
             if (!author && d4lMeta.authors) author = d4lMeta.authors;
             if (!pubYear && d4lMeta.pubYear) pubYear = d4lMeta.pubYear;
             if (d4lMeta.description && d4lMeta.description.length > description.length) description = d4lMeta.description;
             if (d4lMeta.classNm) classNm = d4lMeta.classNm;
           }
         }
         if (!author || !pubYear || !description) {
           const data = await fetchD4lDetailCached(isbn, false);
           const detailBook = data?.response?.detail?.[0]?.book;
           if (detailBook) {
             if (!author && detailBook.authors) author = detailBook.authors;
             if (!pubYear && detailBook.publication_year) pubYear = detailBook.publication_year;
             const dDesc = stripHtmlText(detailBook.description || '');
             if (dDesc && dDesc.length > description.length) description = dDesc;
             if (!classNm && detailBook.class_nm) classNm = detailBook.class_nm;
           }
         }
         if (!tags) {
           const derived = deriveDefaultBookmarkTag(classNm, b.title);
           if (derived) tags = derived;
         }

         const changed = (author !== (b.author || '')) || (pubYear !== (b.pubYear || '')) || (description !== (b.description || '')) || (tags !== (b.tags || ''));
         if (changed) {
           b.author = author;
           b.pubYear = pubYear;
           b.description = description;
           b.tags = tags;
           saveBookMetaCache(isbn, author, pubYear);
           updatedItems.push({ isbn, author, pubYear, cover: normalizeCoverUrl(b.cover), tags, description });
         }
       } catch (e) {}
     }));

     if (updatedItems.length > 0) {
       localStorage.setItem('myBookmarks', JSON.stringify(bookmarks));
       loadBookmarks(false);
       sendSheetPost({ action: 'updateMeta', items: updatedItems }).catch(() => {});
     }
   } finally {
     isEnrichingBookmarks = false;
   }
 }

 function handleBookmarkSearchInput() {
   const inp = document.getElementById('bookmarkSearchInput');
   const clearBtn = document.getElementById('bookmarkSearchClearBtn');
   bmSearchQuery = (inp?.value || '').trim();
   if (clearBtn) clearBtn.classList.toggle('hidden', !bmSearchQuery);
   loadBookmarks(false);
 }

 function clearBookmarkSearchInput() {
   const inp = document.getElementById('bookmarkSearchInput');
   if (inp) { inp.value = ''; inp.focus(); }
   bmSearchQuery = '';
   document.getElementById('bookmarkSearchClearBtn')?.classList.add('hidden');
   loadBookmarks(false);
 }

 function selectBookmarkTagFilter(tag) {
   if (tag !== 'all' && bmActiveTagFilter === tag) {
     bmActiveTagFilter = 'all';
   } else {
     bmActiveTagFilter = tag || 'all';
   }
   loadBookmarks(false);
 }

 function handleBookmarkSortChange() {
   const sel = document.getElementById('bookmarkSortSelect');
   bmSortMode = sel?.value || 'recent';
   loadBookmarks(false);
 }

 function parseBookmarkSubjects(raw) {
   return Array.from(new Set(String(raw || '').split(/[,，\n]+/).map(s => s.trim()).filter(Boolean)));
 }

 let bmModalSubjectList = [];

 function getBmAvailableSubjects() {
   if (typeof getAllSharedSubjects === 'function') {
     return getAllSharedSubjects().map(x => x.name);
   }
   const freq = new Map();
   getBookmarks().forEach(b => parseBookmarkSubjects(b.subject).forEach(s => freq.set(s, (freq.get(s) || 0) + 1)));
   return Array.from(freq.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko')).map(([s]) => s);
 }

 function renderBmSubjectPicker() {
   const selBox = document.getElementById('bmMemoSelectedSubjects');
   const listBox = document.getElementById('bmMemoSubjectPickerList');
   const inp = document.getElementById('bmMemoSubjectSearchInput');
   const addBtn = document.getElementById('bmMemoSubjectAddBtn');
   if (!selBox || !listBox) return;

   selBox.classList.toggle('hidden', bmModalSubjectList.length === 0);
   selBox.innerHTML = bmModalSubjectList.map((s, idx) =>
     `<span class="bm-card-subject-chip is-selected-chip">${escapeHtml(s)} <button type="button" class="tag-chip-del" aria-label="${escapeHtml(s)} 해제" onclick="removeBmModalSubject(${idx})">×</button></span>`
   ).join('');

   const q = (inp?.value || '').trim();
   const qLow = q.toLowerCase();
   const qCompact = qLow.replace(/\s+/g, '');
   const shared = getBmAvailableSubjects();
   bmModalSubjectList.forEach(s => { if (!shared.includes(s)) shared.push(s); });

   const filtered = q
     ? shared.filter(s => {
         const low = s.toLowerCase();
         return low.includes(qLow) || (qCompact && low.replace(/\s+/g, '').includes(qCompact));
       })
     : shared;

   const unselected = filtered.filter(s => !bmModalSubjectList.includes(s));
   if (unselected.length > 0) {
     listBox.innerHTML = unselected.map(s => {
       const safe = escapeHtml(s).replace(/'/g, "\'");
       return `<button type="button" class="quick-tag-pick" onclick="toggleBmModalSubject('${safe}')">${escapeHtml(s)}</button>`;
     }).join('');
   } else if (shared.length === 0 && !q) {
     listBox.innerHTML = '<span class="subject-picker-empty">등록된 주제가 없습니다. 위 입력창에 새 주제를 입력해 보세요.</span>';
   } else if (q && filtered.length === 0) {
     listBox.innerHTML = '<span class="subject-picker-empty">일치하는 기존 주제가 없습니다.</span>';
   } else {
     listBox.innerHTML = '';
   }

   if (addBtn) {
     const exactMatch = shared.some(s => s.toLowerCase().replace(/\s+/g, '') === qCompact);
     if (q && !exactMatch) {
       addBtn.textContent = `+ '${q}' 새 주제 추가`;
       addBtn.classList.remove('hidden');
     } else {
       addBtn.classList.add('hidden');
     }
   }
 }

 function toggleBmModalSubject(subj) {
   const clean = String(subj || '').trim();
   if (!clean) return;
   if (!bmModalSubjectList.includes(clean)) bmModalSubjectList.push(clean);
   const inp = document.getElementById('bmMemoSubjectSearchInput');
   if (inp) inp.value = '';
   renderBmSubjectPicker();
 }

 function removeBmModalSubject(idx) {
   bmModalSubjectList.splice(idx, 1);
   renderBmSubjectPicker();
 }

 function addNewBmSubjectFromInput() {
   const inp = document.getElementById('bmMemoSubjectSearchInput');
   const val = (inp?.value || '').trim();
   if (!val) return;
   toggleBmModalSubject(val);
 }

 function handleBmSubjectEnter() {
   const inp = document.getElementById('bmMemoSubjectSearchInput');
   const q = (inp?.value || '').trim();
   if (!q) return;
   const qCompact = q.toLowerCase().replace(/\s+/g, '');
   const shared = getBmAvailableSubjects();
   const exact = shared.find(s => s.toLowerCase().replace(/\s+/g, '') === qCompact);
   if (exact) {
     toggleBmModalSubject(exact);
     return;
   }
   const partial = shared.filter(s => s.toLowerCase().includes(q.toLowerCase()) && !bmModalSubjectList.includes(s));
   if (partial.length === 1) {
     toggleBmModalSubject(partial[0]);
     return;
   }
   addNewBmSubjectFromInput();
 }

 function renderBookmarkMemoTagChips() {
   const box = document.getElementById('bmMemoTagChipBox');
   const inp = document.getElementById('bmMemoTagInput');
   if (!box || !inp) return;
   box.querySelectorAll('.tag-chip-item, .tag-chip').forEach(el => el.remove());
   bmModalTagList.forEach((tag, idx) => {
     const chip = document.createElement('span');
     chip.className = 'tag-chip-item';
     chip.innerHTML = `#${escapeHtml(tag)} <button type="button" class="tag-chip-remove" aria-label="${escapeHtml(tag)} 삭제" onclick="event.stopPropagation(); removeBookmarkModalTag(${idx})">✕</button>`;
     box.insertBefore(chip, inp);
   });

   const recBox = document.getElementById('bmMemoRecommendedTags');
   if (recBox) {
     const freq = new Map();
     getBookmarks().forEach(b => {
       parseBookmarkTags(b.tags).forEach(t => freq.set(t, (freq.get(t) || 0) + 1));
     });
     ['소설', '에세이', '인문', '역사', '과학', '경제', '심리', '예술'].forEach(t => {
       if (!freq.has(t)) freq.set(t, 0);
     });
     const candidates = Array.from(freq.entries())
       .filter(([t]) => !bmModalTagList.includes(t))
       .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'))
       .slice(0, 10)
       .map(([t]) => t);
     recBox.innerHTML = candidates.map(t => {
       const safe = escapeHtml(t).replace(/'/g, "\'");
       return `<button type="button" class="quick-tag-pick" onclick="addQuickBookmarkModalTag('${safe}')">#${escapeHtml(t)}</button>`;
     }).join('');
   }
 }

 function addBookmarkModalTag(raw) {
   const parts = parseBookmarkTags(raw);
   let added = false;
   parts.forEach(t => {
     if (t && !bmModalTagList.includes(t)) {
       bmModalTagList.push(t);
       added = true;
     }
   });
   if (added) renderBookmarkMemoTagChips();
 }

 function addQuickBookmarkModalTag(tag) {
   addBookmarkModalTag(tag);
 }

 function removeBookmarkModalTag(idx) {
   bmModalTagList.splice(idx, 1);
   renderBookmarkMemoTagChips();
 }

 function commitPendingBookmarkTag() {
   const inp = document.getElementById('bmMemoTagInput');
   if (!inp) return;
   const val = inp.value.trim();
   if (val) {
     addBookmarkModalTag(val);
     inp.value = '';
   }
 }

 function handleBookmarkTagKeydown(e) {
   const inp = e.target;
   if (e.key === 'Enter' || e.key === ',' || e.key === ' ') {
     if (inp.value.trim()) {
       e.preventDefault();
       commitPendingBookmarkTag();
     } else if (e.key === 'Enter') {
       e.preventDefault();
     }
   } else if (e.key === 'Backspace' && !inp.value && bmModalTagList.length > 0) {
     bmModalTagList.pop();
     renderBookmarkMemoTagChips();
   }
 }

 function handleBookmarkTagInput(inp) {
   if (/[,\s]$/.test(inp.value) && inp.value.trim()) {
     commitPendingBookmarkTag();
   }
 }

function getBookmarks() {
  return mergeBookmarksWithMeta(safeReadJson('myBookmarks', []));
}

 function closeBookmarkModal() {
  closeQuickPopover();
  if (bmMultiSelectMode) {
    exitBookmarkMultiSelectMode(true);
  }
  document.getElementById('bookmarkModal')?.classList.remove('open');
  if (typeof switchAppTab === 'function' && currentAppTab === 'bookmark') {
    switchAppTab('home', { skipReset: true });
  }
}

 function toggleBookmarkModal() {
  if (typeof switchAppTab === 'function') {
    switchAppTab('bookmark');
  }
 }

 function refreshCurrentBookBookmarkUI() {
 if (!currentSelectedBook) return;
 const isbn = String(currentSelectedBook.isbn13 || currentSelectedBook.isbn || '');
 const bookmarks = safeReadJson('myBookmarks', []);
 const savedBook = bookmarks.find(b => String(b.isbn) === isbn);
 updateBookmarkBtnUI(!!savedBook, savedBook ? (savedBook.memo || '') : '');
 }

 function openBookmarkMemoModalForCurrent() {
 if (!currentSelectedBook) return;
 const isbn = String(currentSelectedBook.isbn13 || currentSelectedBook.isbn || '');
 if (!isbn) {
 showToast('ISBN 정보가 없어 북마크에 보관할 수 없습니다.', 'error');
 return;
 }
 const bookmarks = mergeBookmarksWithMeta(safeReadJson('myBookmarks', []));
 const existing = bookmarks.find(b => String(b.isbn) === isbn);

 if (!existing) {
 const author = currentSelectedBook.authors || '';
 const pubYear = currentSelectedBook.pubDate || currentSelectedBook.publication_year || '';
 const description = stripHtmlText(currentSelectedBook.description || '');
 const defaultTag = deriveDefaultBookmarkTag(currentSelectedBook.class_nm || '', currentSelectedBook.bookname || '');
 if (author || pubYear) {
 saveBookMetaCache(isbn, author, pubYear);
 }
 const newBook = {
 title: currentSelectedBook.bookname,
 isbn: isbn,
 cover: normalizeCoverUrl(currentSelectedBook.bookImageURL),
 keyword: document.getElementById('searchInput').value,
 author: author,
 pubYear: pubYear,
 tags: defaultTag,
 description: description,
 memo: ''
 };
 bookmarks.push(newBook);
 localStorage.setItem('myBookmarks', JSON.stringify(bookmarks));
 loadBookmarks(false);
 refreshCurrentBookBookmarkUI();
 renderHomeReadingDashboard();
 sendSheetPost({ action: 'add', book: newBook }).catch(() => {});
 showToast('북마크에 저장되었습니다.', 'success');

 openMemoModal({
 ...newBook,
 isExisting: true,
 isNewBookmark: true
 });
 return;
 }

 removeBookmark(isbn);
 }

 function openMemoModalForIsbn(isbn) {
 const bookmarks = mergeBookmarksWithMeta(safeReadJson('myBookmarks', []));
 const existing = bookmarks.find(b => String(b.isbn) === String(isbn));
 if (!existing) return;

 openMemoModal({
 ...existing,
 isbn: String(existing.isbn),
 memo: existing.memo || '',
 tags: existing.tags || '',
 description: existing.description || '',
 isExisting: true
 });
 }

 function openMemoModal(target) {
 activeMemoTarget = target;
 const titleEl = document.getElementById('memoModalTitle');
 if (titleEl) titleEl.innerText = '북마크 수정';
 const nameEl = document.getElementById('memoModalBookName');
 if (nameEl) nameEl.innerText = target.title || '';
 const authorEl = document.getElementById('memoModalBookAuthor');
 if (authorEl) authorEl.innerText = typeof formatAuthorText === 'function' ? formatAuthorText(target.author || '') : (target.author || '');
 const thumbEl = document.getElementById('memoModalBookThumb');
 if (thumbEl) {
   thumbEl.src = typeof normalizeCoverUrl === 'function' ? normalizeCoverUrl(target.cover || '') : (target.cover || '');
   thumbEl.onerror = function() { this.onerror = null; if (typeof NO_COVER_SVG !== 'undefined') this.src = NO_COVER_SVG; };
 }
 document.getElementById('memoTextarea').value = target.memo || '';
 bmModalSubjectList = parseBookmarkSubjects(target.subject || '');
 const subjInp = document.getElementById('bmMemoSubjectSearchInput');
 if (subjInp) subjInp.value = '';
 renderBmSubjectPicker();
 bmModalTagList = parseBookmarkTags(target.tags || '');
 const tagInp = document.getElementById('bmMemoTagInput');
 if (tagInp) tagInp.value = '';
 renderBookmarkMemoTagChips();

 document.getElementById('memoModalOverlay').classList.add('open');
 pushModalHistory('memo');
 refreshIcons();
 }

 function closeMemoModal(skipHistoryBack = false) {
 document.getElementById('memoModalOverlay').classList.remove('open');
 popModalHistory('memo', skipHistoryBack);
 activeMemoTarget = null;
 }

 function moveActiveBookmarkToLibrary() {
 if (!activeMemoTarget) return;
 const target = { ...activeMemoTarget };
 closeMemoModal(true);
 openMoveBookmarkToLibraryModal(target, true);
 }

 function saveFromMemoModal() {
 if (!activeMemoTarget) return;
 commitPendingBookmarkTag();
 const memo = document.getElementById('memoTextarea').value.trim();
 const subjectStr = bmModalSubjectList.join(', ');
 const tagsStr = bmModalTagList.join(', ');
 const targetIsbn = String(activeMemoTarget.isbn);
 const author = activeMemoTarget.author || '';
 const pubYear = activeMemoTarget.pubYear || '';
 const description = activeMemoTarget.description || '';

 if (author || pubYear) {
 saveBookMetaCache(targetIsbn, author, pubYear);
 }

 let bookmarks = mergeBookmarksWithMeta(safeReadJson('myBookmarks', []));
 const idx = bookmarks.findIndex(b => String(b.isbn) === targetIsbn);

 if (idx > -1) {
 if (activeMemoTarget.isNewBookmark && !memo && !subjectStr && tagsStr === String(bookmarks[idx].tags || '').trim()) {
 closeMemoModal();
 return;
 }
 bookmarks[idx].memo = memo;
 bookmarks[idx].subject = subjectStr;
 bookmarks[idx].tags = tagsStr;
 if (author) bookmarks[idx].author = author;
 if (pubYear) bookmarks[idx].pubYear = pubYear;
 if (description) bookmarks[idx].description = description;
 localStorage.setItem('myBookmarks', JSON.stringify(bookmarks));
 loadBookmarks(false);
 refreshCurrentBookBookmarkUI();
 sendSheetPost({ action: 'updateMemo', isbn: targetIsbn, memo: memo, subject: subjectStr, tags: tagsStr, author: author, pubYear: pubYear, description: description }).catch(() => {});
 showToast('북마크 정보가 저장되었습니다.', 'success');
 } else {
 const newBook = {
 title: activeMemoTarget.title,
 isbn: targetIsbn,
 cover: normalizeCoverUrl(activeMemoTarget.cover),
 keyword: activeMemoTarget.keyword,
 author: author,
 pubYear: pubYear,
 subject: subjectStr,
 tags: tagsStr,
 description: description,
 memo: memo
 };
 bookmarks.push(newBook);
 localStorage.setItem('myBookmarks', JSON.stringify(bookmarks));
 loadBookmarks(false);
 refreshCurrentBookBookmarkUI();
 sendSheetPost({ action: 'add', book: newBook }).catch(() => {});
 showToast('북마크에 저장되었습니다.', 'success');
 }

 renderHomeReadingDashboard();
 closeMemoModal();
 }

 function deleteFromMemoModal() {
 if (!activeMemoTarget) return;
 const targetIsbn = String(activeMemoTarget.isbn);
 closeMemoModal();
 removeBookmark(targetIsbn);
 }

 function updateBookmarkBtnUI(isBookmarked, memo = '') {
  const btn = document.getElementById('bookmarkBtn');
  if (btn) {
    if (isBookmarked) {
      btn.innerHTML = '<i data-lucide="bookmark" size="16" fill="#f59e0b" color="#f59e0b"></i>';
      btn.title = '북마크 해제';
      btn.style.borderColor = '#f59e0b';
      btn.style.backgroundColor = '#fffbeb';
    } else {
      btn.innerHTML = '<i data-lucide="bookmark" size="16" color="var(--sec-text)"></i>';
      btn.title = '북마크 저장';
      btn.style.borderColor = 'var(--border)';
      btn.style.backgroundColor = 'transparent';
    }
    refreshIcons(btn);
  }

  const memoBox = document.getElementById('mainBookMemoBox');
  const memoText = document.getElementById('mainBookMemoText');
  if (memoBox && memoText) {
    if (isBookmarked && memo && memo.trim() !== '') {
      memoText.innerText = memo;
      memoBox.classList.remove('hidden');
    } else {
      memoBox.classList.add('hidden');
    }
  }
}

let bmMultiSelectMode = false;
let bmSelectedIsbns = new Set();
let bmLongPressTimer = null;
let bmLongPressStartX = 0;
let bmLongPressStartY = 0;
let bmLongPressTriggered = false;

function handleBookmarkCardPointerDown(ev, isbn) {
  if (bmMultiSelectMode) return;
  if (ev.target.closest('button')) return;
  bmLongPressTriggered = false;
  bmLongPressStartX = ev.clientX;
  bmLongPressStartY = ev.clientY;
  cancelBookmarkCardLongPress();
  bmLongPressTimer = setTimeout(() => {
    bmLongPressTriggered = true;
        setTimeout(() => { bmLongPressTriggered = false; }, 350);
    if (navigator.vibrate) { try { navigator.vibrate(20); } catch (e) {} }
    enterBookmarkMultiSelectMode(String(isbn));
  }, 480);
}

function handleBookmarkCardPointerMove(ev) {
  if (!bmLongPressTimer) return;
  if (Math.hypot(ev.clientX - bmLongPressStartX, ev.clientY - bmLongPressStartY) > 8) {
    cancelBookmarkCardLongPress();
  }
}

function cancelBookmarkCardLongPress() {
  if (bmLongPressTimer) {
    clearTimeout(bmLongPressTimer);
    bmLongPressTimer = null;
  }
}

function enterBookmarkMultiSelectMode(initialIsbn) {
  bmMultiSelectMode = true;
  bmSelectedIsbns.clear();
  if (initialIsbn) bmSelectedIsbns.add(String(initialIsbn));
  if (typeof pushModalHistory === 'function') pushModalHistory('bmMultiSelect');
  updateBookmarkMultiSelectBar();
  loadBookmarks(false);
}

function exitBookmarkMultiSelectMode(skipHistoryBack = false) {
  bmMultiSelectMode = false;
  bmSelectedIsbns.clear();
  if (typeof popModalHistory === 'function') popModalHistory('bmMultiSelect', skipHistoryBack);
  updateBookmarkMultiSelectBar();
  loadBookmarks(false);
}

function getBookmarkMultiSelectCandidates() {
  return (Array.isArray(_bmLastFilteredList) && _bmLastFilteredList.length > 0) ? _bmLastFilteredList : getBookmarks();
}

function updateBookmarkMultiSelectBar() {
  const bar = document.getElementById('bmMultiSelectBar');
  const topBar = document.getElementById('bmMultiSelectTopBar');
  const cntEl = document.getElementById('bmMultiSelectCount');
  const allBtn = document.getElementById('bmSelectAllBtn');
  if (bar) bar.classList.toggle('hidden', !bmMultiSelectMode);
  if (topBar) topBar.classList.toggle('hidden', !bmMultiSelectMode);
  if (cntEl) cntEl.textContent = `${bmSelectedIsbns.size}권 선택됨`;
  if (allBtn) {
    const candidates = getBookmarkMultiSelectCandidates();
    const allSel = candidates.length > 0 && candidates.every(b => bmSelectedIsbns.has(String(b.isbn)));
    allBtn.textContent = allSel ? '전체해제' : '전체선택';
  }
}

function toggleSelectAllBookmarks() {
  const candidates = getBookmarkMultiSelectCandidates();
  const allSel = candidates.length > 0 && candidates.every(b => bmSelectedIsbns.has(String(b.isbn)));
  if (allSel) {
    candidates.forEach(b => bmSelectedIsbns.delete(String(b.isbn)));
  } else {
    candidates.forEach(b => bmSelectedIsbns.add(String(b.isbn)));
  }
  updateBookmarkMultiSelectBar();
  loadBookmarks(false);
}

async function batchDeleteSelectedBookmarks() {
  const targets = Array.from(bmSelectedIsbns);
  if (targets.length === 0) return;
  if (!(await showAppConfirm(`선택한 북마크 ${targets.length}권을 삭제할까요?`, { title: '북마크 삭제', okText: '삭제', danger: true }))) return;
  const current = mergeBookmarksWithMeta(safeReadJson('myBookmarks', []));
  const removedItems = current.filter(b => targets.includes(String(b.isbn)));
  const remaining = current.filter(b => !targets.includes(String(b.isbn)));
  localStorage.setItem('myBookmarks', JSON.stringify(remaining));
  exitBookmarkMultiSelectMode();
  refreshCurrentBookBookmarkUI();
  renderHomeReadingDashboard();
  sendSheetPost({ action: 'removeMany', isbns: targets }).catch(() => {
    targets.forEach(id => sendSheetPost({ action: 'remove', isbn: id }).catch(() => {}));
  });
  showToast(`북마크 ${removedItems.length}권을 해제했습니다.`, '', {
    label: '실행 취소',
    onClick: () => restoreDeletedBookmarks(removedItems)
  });
}

function restoreDeletedBookmarks(items) {
  const list = Array.isArray(items) ? items : [items];
  if (list.length === 0) return;
  let current = mergeBookmarksWithMeta(safeReadJson('myBookmarks', []));
  list.forEach(bk => {
    if (!bk || !bk.isbn) return;
    current = current.filter(x => String(x.isbn) !== String(bk.isbn));
    current.push(bk);
  });
  localStorage.setItem('myBookmarks', JSON.stringify(current));
  loadBookmarks(false);
  refreshCurrentBookBookmarkUI();
  renderHomeReadingDashboard();
  sendSheetPost({ action: 'addMany', books: list }).catch(() => {
    list.forEach(bk => sendSheetPost({ action: 'add', book: bk }).catch(() => {}));
  });
  showToast(list.length > 1 ? `북마크 ${list.length}권을 복원했습니다.` : `'${list[0].title}' 북마크를 복원했습니다.`, 'success');
}

function searchBookmarkByIsbn(isbn) {
  const b = getBookmarks().find(x => String(x.isbn) === String(isbn));
  if (!b) return;
  closeQuickPopover();
  const cleanTitle = String(b.title || '').split(' =')[0].split(':')[0].trim();
  if (typeof switchAppTab === 'function') {
    switchAppTab('search', { skipFocus: true, keepScroll: true });
  } else {
    closeBookmarkModal();
  }
  const inp = document.getElementById('searchInput');
  if (inp) inp.value = cleanTitle;
  executeSearch(cleanTitle);
}

function moveBookmarkToLibraryByIsbn(isbn) {
  const b = getBookmarks().find(x => String(x.isbn) === String(isbn));
  if (!b) return;
  closeBookmarkModal();
  openMoveBookmarkToLibraryModal(b);
}

function openBookmarkMorePopover(ev, isbn, hasOwned) {
  ev.stopPropagation();
  const b = getBookmarks().find(x => String(x.isbn) === String(isbn));
  if (!b) return;
  const menu = document.getElementById('quickPopoverMenu');
  const backdrop = document.getElementById('quickPopoverBackdrop');
  if (!menu || !backdrop) return;
  const safeIsbn = escapeHtml(String(isbn)).replace(/'/g, "\\'");
  menu.innerHTML = `
    <div class="quick-popover-book-header">
      <img class="quick-popover-book-thumb" src="${escapeHtml(normalizeCoverUrl(b.cover))}" alt="" onerror="this.onerror=null;this.src=NO_COVER_SVG">
      <div class="quick-popover-book-meta">
        <p class="quick-popover-book-title">${escapeHtml(b.title)}</p>
        <p class="quick-popover-book-author">${escapeHtml(formatAuthorText(b.author))}</p>
      </div>

    </div>
    <div class="quick-popover-divider"></div>
    <button type="button" class="quick-popover-item" onclick="closeQuickPopover(); openMemoModalForIsbn('${safeIsbn}');">
      <span>북마크 수정</span>
    </button>
    <div class="quick-popover-divider"></div>
    <button type="button" class="quick-popover-item danger" onclick="closeQuickPopover(); removeBookmark('${safeIsbn}');">
      <span>북마크 해제</span>
    </button>
  `;
  backdrop.classList.remove('hidden');
  positionQuickPopover(ev.currentTarget);
  refreshIcons(menu);
}

let _bmLastFilteredList = [];
let _bmRenderDirty = true;
window.__markBookmarksDirty = () => { _bmRenderDirty = true; };

function loadBookmarks(shouldEnrich = true) {
  const bookmarks = mergeBookmarksWithMeta(safeReadJson('myBookmarks', []));
  const container = document.getElementById('bookmarkModalContent');
  const badge = document.getElementById('bookmarkBadge');
  const tagBar = document.getElementById('bookmarkTagFilterBar');
  const infoEl = document.getElementById('bookmarkResultInfo');

  if (badge) {
    badge.innerText = bookmarks.length;
    badge.style.display = bookmarks.length > 0 ? 'flex' : 'none';
  }

  renderBookmarkAuthorFilterBar(bookmarks);
  const hasAnySubject = false;
  // 주제 필터 바 렌더링 (subject가 하나라도 있으면 주제 기준, 없으면 기존 태그 기준)
  if (tagBar) {
    const tagCounts = new Map();
    let untaggedCount = 0;
    bookmarks.forEach(b => {
      const list = hasAnySubject ? parseBookmarkSubjects(b.subject) : parseBookmarkTags(b.tags);
      if (list.length === 0) untaggedCount++;
      list.forEach(t => tagCounts.set(t, (tagCounts.get(t) || 0) + 1));
    });
    if (bmActiveTagFilter !== 'all' && bmActiveTagFilter !== '__untagged__' && !tagCounts.has(bmActiveTagFilter)) {
      bmActiveTagFilter = 'all';
    }
    const sortedTags = Array.from(tagCounts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'));
    let barHtml = `<button type="button" class="bm-tag-filter-chip ${bmActiveTagFilter === 'all' ? 'active' : ''}" role="tab" aria-selected="${bmActiveTagFilter === 'all'}" onclick="selectBookmarkTagFilter('all')">전체 <span class="bm-tag-cnt">${bookmarks.length}</span></button>`;
    sortedTags.forEach(([tag, cnt]) => {
      const safeTag = escapeHtml(tag).replace(/'/g, "\'");
      const isActive = bmActiveTagFilter === tag;
      const prefix = hasAnySubject ? '' : '#';
      barHtml += `<button type="button" class="bm-tag-filter-chip ${isActive ? 'active' : ''}" role="tab" aria-selected="${isActive}" onclick="selectBookmarkTagFilter('${safeTag}')">${prefix}${escapeHtml(tag)} <span class="bm-tag-cnt">${cnt}</span></button>`;
    });
    if (untaggedCount > 0 && sortedTags.length > 0) {
      const isUntagged = bmActiveTagFilter === '__untagged__';
      barHtml += `<button type="button" class="bm-tag-filter-chip ${isUntagged ? 'active' : ''}" role="tab" aria-selected="${isUntagged}" onclick="selectBookmarkTagFilter('__untagged__')">미분류 <span class="bm-tag-cnt">${untaggedCount}</span></button>`;
    }
    tagBar.innerHTML = barHtml;
    const totalChips = sortedTags.length + (untaggedCount > 0 && sortedTags.length > 0 ? 1 : 0);
    requestAnimationFrame(() => syncBookmarkTagExpandBtn(totalChips));
  }

  if (!container) return;
  container.innerHTML = '';
  if (bookmarks.length === 0) {
    if (infoEl) infoEl.textContent = '총 0권';
    container.innerHTML = '<p style="color:var(--sec-text); font-size:13px; text-align:center; padding:28px 0; width:100%; grid-column:1/-1;">저장된 북마크가 없습니다.</p>';
    return;
  }

  // 필터링 (태그 + 검색어)
  const qLow = bmSearchQuery.toLowerCase();
  const indexed = bookmarks.map((b, origIdx) => ({ book: b, origIdx }));
  let filtered = indexed.filter(({ book }) => {
    const filterTokens = hasAnySubject ? parseBookmarkSubjects(book.subject) : parseBookmarkTags(book.tags);
    if (bmActiveTagFilter === '__untagged__') {
      if (filterTokens.length > 0) return false;
    } else if (bmActiveTagFilter !== 'all') {
      if (!filterTokens.includes(bmActiveTagFilter)) return false;
    }
    if (qLow) {
      const hay = `${book.title || ''} ${book.author || ''} ${book.subject || ''} ${book.tags || ''} ${book.memo || ''} ${book.description || ''} ${book.pubYear || ''}`.toLowerCase();
      if (!hay.includes(qLow)) return false;
    }
    return true;
  });

  // 정렬
  const sortMode = document.getElementById('bookmarkSortSelect')?.value || bmSortMode || 'recent';
  bmSortMode = sortMode;
  filtered.sort((a, b) => {
    if (sortMode === 'oldest') return a.origIdx - b.origIdx;
    if (sortMode === 'title') return String(a.book.title || '').localeCompare(String(b.book.title || ''), 'ko');
    if (sortMode === 'author') return String(a.book.author || '').localeCompare(String(b.book.author || ''), 'ko');
    if (sortMode === 'pubYear') {
      const ya = String(a.book.pubYear || '').replace(/[^0-9]/g, '');
      const yb = String(b.book.pubYear || '').replace(/[^0-9]/g, '');
      return yb.localeCompare(ya) || (b.origIdx - a.origIdx);
    }
    return b.origIdx - a.origIdx;
  });

  if (bmActiveAuthorFilter && bmActiveAuthorFilter !== 'all') {
    const targetAu = bmActiveAuthorFilter.toLowerCase().replace(/\s+/g, '');
    filtered = filtered.filter(b => normalizeBmPrimaryAuthor_(b && b.book ? b.book.author : (b && b.author)).toLowerCase().replace(/\s+/g, '') === targetAu);
  }
  _bmLastFilteredList = filtered.slice();
  if (infoEl) {
    infoEl.textContent = (filtered.length === bookmarks.length)
      ? `총 ${bookmarks.length}권`
      : `총 ${bookmarks.length}권 중 ${filtered.length}권 표시`;
  }

  if (filtered.length === 0) {
    container.innerHTML = '<p style="color:var(--sec-text); font-size:13px; text-align:center; padding:28px 0; width:100%; grid-column:1/-1;">조건에 맞는 북마크가 없습니다.</p>';
    return;
  }

  const _bmFrag = document.createDocumentFragment();
  filtered.forEach(({ book }) => {
    const isbnStr = String(book.isbn || '');
    const isSelected = bmMultiSelectMode && bmSelectedIsbns.has(isbnStr);
    const ownedMatch = findOwnedMatch(book);
    const tList = parseBookmarkTags(book.tags);
    const authorText = formatAuthorText(book.author);
    const primaryAuthor = String(book.author || '').split(/[,;·/]/)[0]
      .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
      .replace(/(지은이|저자|지음|글|그림|옮김|옮긴이)\s*[:：]?/g, '')
      .trim() || String(book.author || '').trim();
    const pubYearStr = String(book.pubYear || '').trim();
    const descText = stripHtmlText(book.description || '');

    const item = document.createElement('div');
    item.className = 'bm-card-item' + (bmMultiSelectMode ? ' is-ms-mode' : '') + (isSelected ? ' is-selected' : '');

    item.addEventListener('pointerdown', (e) => handleBookmarkCardPointerDown(e, isbnStr));
    item.addEventListener('pointermove', (e) => handleBookmarkCardPointerMove(e));
    item.addEventListener('pointerup', () => cancelBookmarkCardLongPress());
    item.addEventListener('pointercancel', () => cancelBookmarkCardLongPress());
    item.addEventListener('contextmenu', (e) => { if (bmMultiSelectMode) e.preventDefault(); });

    const ownBadgeHtml = (!bmMultiSelectMode && ownedMatch)
      ? `<span class="cover-badge ${isOwnedEbook(ownedMatch.owned) ? 'ebook' : 'owned'}">${isOwnedEbook(ownedMatch.owned) ? 'e-book' : '내 서재'}</span>`
      : '';
    const checkHtml = bmMultiSelectMode ? `<span class="bm-select-check">✓</span>` : '';
    const cleanIsbnForAladin = normalizeIsbn(isbnStr);
    const aladinTitleQ = String(book.title || '').split(' =')[0].split(':')[0].trim() || String(book.title || '');
    const aladinHref = (cleanIsbnForAladin.length === 10 || cleanIsbnForAladin.length === 13)
      ? `https://www.aladin.co.kr/shop/wproduct.aspx?ISBN=${encodeURIComponent(cleanIsbnForAladin)}`
      : `https://www.aladin.co.kr/m/msearch.aspx?SearchWord=${encodeURIComponent(aladinTitleQ)}&SearchTarget=All&start=h_keyword`;
    const aladinIconSrc = (typeof EMBEDDED_ICONS !== 'undefined' && EMBEDDED_ICONS.aladin) ? EMBEDDED_ICONS.aladin : '';
    const aladinBtnHtml = (!bmMultiSelectMode && aladinIconSrc)
      ? `<a href="${escapeHtml(aladinHref)}" target="_blank" rel="noopener" class="owned-title-store-icon bm-card-aladin-btn" onclick="event.stopPropagation()" title="알라딘에서 보기" aria-label="알라딘에서 보기"><img src="${escapeHtml(aladinIconSrc)}" alt="알라딘"></a>`
      : '';
    const moreBtnHtml = !bmMultiSelectMode
      ? `<button type="button" class="mylib-card-more-btn bm-card-more-btn" title="북마크 메뉴" aria-label="북마크 메뉴">${MORE_ICON_SVG_16}</button>`
      : '';
    const authorHtml = primaryAuthor
      ? `<button type="button" class="bm-card-author-btn" title="${escapeHtml(primaryAuthor)} 저자 검색">${escapeHtml(authorText)}</button>`
      : `<span>${escapeHtml(authorText)}</span>`;
    const yearHtml = pubYearStr
      ? `<span class="bm-card-year-sep"> · ${escapeHtml(formatPubYearText(pubYearStr))}</span>`
      : '';
    const descHtml = descText
      ? `<p class="bm-card-desc" title="터치해서 책 소개 펼치기/접기">${escapeHtml(descText)}</p>`
      : '';
    const memoHtml = (book.memo && book.memo.trim())
      ? `<div class="bm-card-memo">${escapeHtml(book.memo.trim())}</div>`
      : '';
    const subjList = parseBookmarkSubjects(book.subject);
    const subjChipsHtml = subjList.map(s => `<button type="button" class="bm-card-subject-chip" data-bm-subj="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join('');
    const tagChipsHtml = tList.map(t => `<button type="button" class="bm-card-tag-chip" data-bm-tag="${escapeHtml(t)}">#${escapeHtml(t)}</button>`).join('');
    const tagsHtml = (subjChipsHtml || tagChipsHtml)
      ? `<div class="bm-card-tags">${subjChipsHtml}${tagChipsHtml}</div>`
      : '';

    item.innerHTML = `
      <div class="bm-card-cover-wrap" title="도서 통합검색">
        ${checkHtml}
        ${ownBadgeHtml}
        <img class="bm-card-cover" src="${escapeHtml(normalizeCoverUrl(book.cover))}" alt="" loading="lazy" decoding="async" onerror="this.onerror=null;this.src=NO_COVER_SVG">
      </div>
      <div class="bm-card-body">
        <div class="bm-card-top">
          <div style="min-width:0; flex:1;">
            <p class="bm-card-title" title="${escapeHtml(book.title || '')}">${escapeHtml(book.title || '')}</p>
            <p class="bm-card-sub">${authorHtml}${yearHtml}${aladinBtnHtml}</p>
          </div>
          <div class="bm-card-top-actions">
            ${moreBtnHtml}
          </div>
        </div>
        ${descHtml}
        ${memoHtml}
        ${tagsHtml}
      </div>
    `;

    const coverEl = item.querySelector('.bm-card-cover-wrap');
    if (coverEl) {
      coverEl.onclick = (e) => {
        if (bmMultiSelectMode || bmLongPressTriggered) return;
        e.stopPropagation();
        searchBookmarkByIsbn(isbnStr);
      };
    }

    const titleEl = item.querySelector('.bm-card-title');
    if (titleEl) {
      titleEl.onclick = (e) => {
        if (bmMultiSelectMode || bmLongPressTriggered) return;
        e.stopPropagation();
        searchBookmarkByIsbn(isbnStr);
      };
    }

    const authorBtn = item.querySelector('.bm-card-author-btn');
    if (authorBtn && primaryAuthor) {
      authorBtn.onclick = (e) => {
        if (bmMultiSelectMode || bmLongPressTriggered) return;
        e.stopPropagation();
        searchFollowedAuthorFromBookmark(primaryAuthor);
      };
    }

    const descEl = item.querySelector('.bm-card-desc');
    if (descEl) {
      descEl.onclick = (e) => {
        if (bmMultiSelectMode || bmLongPressTriggered) return;
        e.stopPropagation();
        descEl.classList.toggle('is-expanded');
      };
    }

    const moreBtn = item.querySelector('.bm-card-more-btn');
    if (moreBtn) {
      moreBtn.onclick = (e) => openBookmarkMorePopover(e, isbnStr, !!ownedMatch);
    }

    item.querySelectorAll('.bm-card-subject-chip').forEach(chipBtn => {
      chipBtn.onclick = (e) => {
        if (bmMultiSelectMode || bmLongPressTriggered) return;
        e.stopPropagation();
        const subj = chipBtn.getAttribute('data-bm-subj');
        if (subj) selectBookmarkTagFilter(subj);
      };
    });

    item.querySelectorAll('.bm-card-tag-chip').forEach(chipBtn => {
      chipBtn.onclick = (e) => {
        if (bmMultiSelectMode || bmLongPressTriggered) return;
        e.stopPropagation();
        const tag = chipBtn.getAttribute('data-bm-tag');
        if (!tag) return;
        if (hasAnySubject) {
          const inp = document.getElementById('bookmarkSearchInput');
          if (inp) { inp.value = tag; handleBookmarkSearchInput(); }
        } else {
          selectBookmarkTagFilter(tag);
        }
      };
    });

    // 카드 본체 클릭 시 검색 이동 삭제 -> 멀티선택 모드일 때만 선택 토글
    item.onclick = () => {
      if (bmLongPressTriggered) {
        bmLongPressTriggered = false;
        return;
      }
      if (!bmMultiSelectMode) return;
      if (bmSelectedIsbns.has(isbnStr)) bmSelectedIsbns.delete(isbnStr);
      else bmSelectedIsbns.add(isbnStr);
      if (bmSelectedIsbns.size === 0) {
        exitBookmarkMultiSelectMode();
        return;
      }
      updateBookmarkMultiSelectBar();
      item.classList.toggle('is-selected', bmSelectedIsbns.has(isbnStr));
    };
    _bmFrag.appendChild(item);
  });
  container.appendChild(_bmFrag);

  if (shouldEnrich) {
    enrichMissingBookmarkMeta();
  }
}

async function removeBookmark(isbn, skipConfirm = false) {
  const targetIsbn = String(isbn);
  const current = mergeBookmarksWithMeta(safeReadJson('myBookmarks', []));
  const removed = current.find(b => String(b.isbn) === targetIsbn);
  if (!skipConfirm && removed && !(await showAppConfirm(`'${removed.title || '이 도서'}' 북마크를 삭제할까요?`, { title: '북마크 삭제', okText: '삭제', danger: true }))) return;
  const next = current.filter(b => String(b.isbn) !== targetIsbn);
  localStorage.setItem('myBookmarks', JSON.stringify(next));
  loadBookmarks(false);
  refreshCurrentBookBookmarkUI();
  renderHomeReadingDashboard();
  sendSheetPost({ action: 'remove', isbn: targetIsbn }).catch(() => {});
  showToast('북마크를 해제했습니다.', '', removed ? {
    label: '실행 취소',
    onClick: () => restoreDeletedBookmarks([removed])
  } : null);
}

 /* =========================================================
 * 관심 작가 팔로우 & 최근 1개월 신간 알림
 * ========================================================= */
 const FOLLOW_HEART_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>';
 // PERSON_ICON_SVG is in icons.js
// const _UNUSED_PERSON_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8" r="4.2"/><path d="M4 20c0-3.8 3.6-6.2 8-6.2s8 2.4 8 6.2v1H4v-1z"/></svg>';
 const NEW_RELEASE_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12시간 주기 자동 체크
 let cachedNewReleaseItems = [];
 let isCheckingNewReleases = false;

 function getFollowedAuthors() {
   const arr = safeReadJson('followedAuthors', []);
   return Array.isArray(arr) ? arr.map(s => String(s || '').trim()).filter(Boolean) : [];
 }

 function saveFollowedAuthors(list) {
   const uniq = Array.from(new Set((list || []).map(s => String(s || '').trim()).filter(Boolean)));
   try { localStorage.setItem('followedAuthors', JSON.stringify(uniq)); } catch (e) {}
   pushSyncStateToSheet(true);
   return uniq;
 }

 function isAuthorFollowed(authorName) {
   const key = String(authorName || '').trim().toLowerCase().replace(/\s+/g, '');
   if (!key) return false;
   return getFollowedAuthors().some(a => a.toLowerCase().replace(/\s+/g, '') === key);
 }

 function getDismissedNewReleases() {
   const arr = safeReadJson('dismissedNewReleases', []);
   return Array.isArray(arr) ? arr.map(s => String(s || '').trim()).filter(Boolean) : [];
 }

 function dismissNewRelease(isbnOrKey) {
  const k = String(isbnOrKey || '').trim();
  if (!k) return;
  const backupItem = cachedNewReleaseItems.find(it => (normalizeIsbn(it.isbn) || it.title) === k);
  const list = getDismissedNewReleases();
  if (!list.includes(k)) {
    list.push(k);
    try { localStorage.setItem('dismissedNewReleases', JSON.stringify(list.slice(-300))); } catch (e) {}
    pushSyncStateToSheet(true);
  }
  cachedNewReleaseItems = cachedNewReleaseItems.filter(it => (normalizeIsbn(it.isbn) || it.title) !== k);
  renderHomeNewReleaseCard();
  showToast('신간 알림을 숨겼습니다.', '', {
    label: '실행 취소',
    onClick: () => {
      const next = getDismissedNewReleases().filter(x => x !== k);
      try { localStorage.setItem('dismissedNewReleases', JSON.stringify(next)); } catch (e) {}
      if (backupItem) cachedNewReleaseItems.unshift(backupItem);
      pushSyncStateToSheet(true);
      renderHomeNewReleaseCard();
      showToast('신간 알림을 복원했습니다.', 'success');
    }
  });
}

 function updateFollowButtonEl(btnEl, authorName) {
   if (!btnEl) return;
   const clean = String(authorName || '').trim();
   if (!clean || clean === '저자 미상') {
     btnEl.classList.add('hidden');
     btnEl.dataset.author = '';
     return;
   }
   btnEl.dataset.author = clean;
   btnEl.classList.remove('hidden');
   const followed = isAuthorFollowed(clean);
   btnEl.classList.toggle('is-following', followed);
   btnEl.innerHTML = btnEl.id === 'sameAuthorSubBtn' ? (followed ? '✓' : '+') : (followed ? '✓ 구독중' : '+ 구독');
   btnEl.title = followed ? `${clean} 저자 구독 해제` : `${clean} 저자 신간 알림 구독`;
 }

 function toggleFollowAuthorByName(authorName) {
  const clean = String(authorName || '').trim();
  if (!clean || clean === '저자 미상') return;
  const cur = getFollowedAuthors();
  const key = clean.toLowerCase().replace(/\s+/g, '');
  const exists = cur.some(a => a.toLowerCase().replace(/\s+/g, '') === key);
  if (exists) {
    const prev = cur.slice();
    saveFollowedAuthors(cur.filter(a => a.toLowerCase().replace(/\s+/g, '') !== key));
    showToast(`'${clean}' 관심 작가를 해제했습니다.`, '', {
      label: '실행 취소',
      onClick: () => {
        saveFollowedAuthors(prev);
        refreshAllFollowButtonsUI();
        renderHomeNewReleaseCard();
        showToast(`'${clean}' 관심 작가를 복원했습니다.`, 'success');
      }
    });
  } else {
    saveFollowedAuthors([...cur, clean]);
    showToast(`'${clean}' 저자를 구독했습니다.`, 'success');
    checkFollowedAuthorsNewReleases(true);
  }
  refreshAllFollowButtonsUI();
  renderHomeNewReleaseCard();
}

 function toggleSubscribeSameAuthor() {
   const btn = document.getElementById('sameAuthorSubBtn');
   if (btn?.dataset?.author) toggleFollowAuthorByName(btn.dataset.author);
 }

 function updateMetaAuthorMiniSubBtn(authorName) {
   const btn = document.getElementById('ownedMetaAuthorSubBtn');
   if (!btn) return;
   const clean = String(authorName || '').trim();
   if (!clean || clean === '저자 미상') {
     btn.classList.add('hidden');
     btn.dataset.author = '';
     return;
   }
   btn.dataset.author = clean;
   btn.classList.remove('hidden');
   const followed = isAuthorFollowed(clean);
   btn.classList.toggle('is-following', followed);
   btn.textContent = followed ? '✓' : '+';
   btn.title = followed ? `${clean} 저자 구독 해제` : `${clean} 저자 신간 알림 구독`;
 }

 function toggleFollowMetaAuthor() {
   const btn = document.getElementById('ownedMetaAuthorSubBtn');
   const authorName = btn?.dataset?.author || getPrimaryAuthorForModal(document.getElementById('ownedInputAuthor')?.value || '');
   if (authorName) toggleFollowAuthorByName(authorName);
 }

 function toggleFollowModalAuthor() {
   const btn = document.getElementById('ownedModalFollowBtn');
   if (btn?.dataset?.author) toggleFollowAuthorByName(btn.dataset.author);
 }

 function refreshAllFollowButtonsUI() {
   const sameBtn = document.getElementById('sameAuthorSubBtn');
   if (sameBtn && sameBtn.dataset.author) updateFollowButtonEl(sameBtn, sameBtn.dataset.author);
   const modalBtn = document.getElementById('ownedModalFollowBtn');
   if (modalBtn && modalBtn.dataset.author) updateFollowButtonEl(modalBtn, modalBtn.dataset.author);
   const metaBtn = document.getElementById('ownedMetaAuthorSubBtn');
   if (metaBtn && metaBtn.dataset.author) updateMetaAuthorMiniSubBtn(metaBtn.dataset.author);
   renderBookmarkFollowedAuthors();
 }

 const authorPhotoPendingSet = new Set();

 function getCachedAuthorPhoto(authorName) {
  const custom = getCustomAuthorPhoto(authorName);
  if (custom) return custom;
  const key = String(authorName || '').trim().toLowerCase();
  if (!key) return null;
  const val = getApiCache('authorPhoto_v2', key, API_CACHE_TTL_MS);
  return typeof val === 'string' ? val : null;
}

 async function fetchAuthorPhotoUrl(authorName) {
   const clean = String(authorName || '').trim();
   if (!clean) return '';
   const cacheKey = clean.toLowerCase();
   const cached = getCachedAuthorPhoto(clean);
   if (cached !== null) return cached;

   let photoUrl = '';
   // 1) Apps Script 프록시(authorPhoto) 시도
   try {
     const reqUrl = buildSheetGetUrl({ action: 'authorPhoto', author: clean });
     if (reqUrl) {
       const res = await fetchWithTimeout(reqUrl);
       if (res.ok) {
         const data = await res.json();
         if (data && typeof data.photoUrl === 'string' && data.photoUrl) {
           photoUrl = data.photoUrl;
         }
       }
     }
   } catch (e) {}

   // 2) 브라우저에서 한국어 위키백과 + 영어 위키백과(langlinks) CORS API 직접 폴백
   let enTitle = '';
   if (!photoUrl) {
     try {
       const wUrl = `https://ko.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(clean)}&prop=pageimages|langlinks&lllang=en&piprop=thumbnail&pithumbsize=160&redirects=1&format=json&origin=*`;
       const wRes = await fetchWithTimeout(wUrl);
       if (wRes.ok) {
         const wData = await wRes.json();
         const pages = wData?.query?.pages ? Object.values(wData.query.pages) : [];
         const hit = pages.find(p => p?.thumbnail?.source);
         if (hit) photoUrl = hit.thumbnail.source;
         else {
           const llPage = pages.find(p => Array.isArray(p?.langlinks) && p.langlinks[0]?.['*']);
           if (llPage) enTitle = llPage.langlinks[0]['*'];
         }
       }
     } catch (e) {}
   }
   if (!photoUrl) {
     for (const qStr of [clean + ' 작가', clean]) {
       try {
         const sUrl = `https://ko.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(qStr)}&gsrlimit=5&prop=pageimages|langlinks&lllang=en&piprop=thumbnail&pithumbsize=160&format=json&origin=*`;
         const sRes = await fetchWithTimeout(sUrl);
         if (sRes.ok) {
           const sData = await sRes.json();
           const pages = sData?.query?.pages ? Object.values(sData.query.pages) : [];
           const compactClean = clean.replace(/\s+/g, '').toLowerCase();
           pages.sort((a, b) => (a.index || 99) - (b.index || 99));
           const hit = pages.find(p => p?.thumbnail?.source && String(p.title || '').replace(/\s+/g, '').toLowerCase().includes(compactClean));
           if (hit) { photoUrl = hit.thumbnail.source; break; }
           if (!enTitle) {
             const llHit = pages.find(p => Array.isArray(p?.langlinks) && p.langlinks[0]?.['*'] && String(p.title || '').replace(/\s+/g, '').toLowerCase().includes(compactClean));
             if (llHit) enTitle = llHit.langlinks[0]['*'];
           }
         }
       } catch (e) {}
     }
   }
   if (!photoUrl && enTitle) {
     try {
       const enUrl = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(enTitle)}&prop=pageimages&piprop=thumbnail&pithumbsize=160&redirects=1&format=json&origin=*`;
       const enRes = await fetchWithTimeout(enUrl);
       if (enRes.ok) {
         const enData = await enRes.json();
         const pages = enData?.query?.pages ? Object.values(enData.query.pages) : [];
         const hit = pages.find(p => p?.thumbnail?.source);
         if (hit) photoUrl = hit.thumbnail.source;
       }
     } catch (e) {}
   }

   if (photoUrl) {
     setApiCache('authorPhoto_v2', cacheKey, photoUrl, 300);
   }
   return photoUrl || '';
 }

 function ensureFollowedAuthorPhotos(authors) {
   (authors || []).forEach(a => {
     const key = String(a || '').trim().toLowerCase();
     if (!key || authorPhotoPendingSet.has(key)) return;
     if (getCachedAuthorPhoto(a) !== null) return;
     authorPhotoPendingSet.add(key);
     fetchAuthorPhotoUrl(a).then(url => {
       authorPhotoPendingSet.delete(key);
       if (url) renderBookmarkFollowedAuthors();
     }).catch(() => {
       authorPhotoPendingSet.delete(key);
     });
   });
 }

 let activePhotoEditAuthor = '';

let authorPhotoModalMode = 'edit';

function promptAddFollowedAuthor(initialName = '') {
  const initStr = String(initialName || '').trim();
  authorPhotoModalMode = 'add';
  activePhotoEditAuthor = initStr;

  const overlay = document.getElementById('authorPhotoModalOverlay');
  const titleEl = document.getElementById('authorPhotoModalTitle');
  const searchInp = document.getElementById('wikiAuthorSearchInput');
  const urlInp = document.getElementById('customAuthorPhotoUrlInput');
  const statusEl = document.getElementById('wikiAuthorPhotoStatus');
  const gridEl = document.getElementById('wikiAuthorPhotoGrid');
  const secBtn = document.getElementById('authorPhotoResetBtn');

  if (titleEl) titleEl.textContent = '관심 작가 추가';
  if (searchInp) {
    searchInp.value = initStr;
    searchInp.placeholder = '추가할 작가 이름을 입력 후 검색';
  }
  if (urlInp) urlInp.value = '';
  if (secBtn) {
    secBtn.textContent = '사진 없이 추가';
    secBtn.classList.remove('danger');
    secBtn.classList.add('indigo');
  }

  overlay.classList.add('open');
  pushModalHistory('authorPhoto');
  refreshIcons(overlay);

  if (initStr) {
    searchWikiAuthorCandidates();
  } else {
    if (statusEl) statusEl.textContent = '추가할 작가 이름을 입력하고 [검색]을 누르면 사진 후보가 표시됩니다.';
    if (gridEl) gridEl.innerHTML = '';
    setTimeout(() => searchInp?.focus(), 40);
  }
}

function commitAuthorPhotoSelection(photoUrl) {
  const inputName = String(document.getElementById('wikiAuthorSearchInput')?.value || '').trim();
  const targetAuthor = (authorPhotoModalMode === 'add')
    ? (inputName || activePhotoEditAuthor || '').trim()
    : String(activePhotoEditAuthor || '').trim();

  if (!targetAuthor) {
    showToast('작가 이름을 먼저 입력해 주세요.', 'error');
    document.getElementById('wikiAuthorSearchInput')?.focus();
    return;
  }

  if (authorPhotoModalMode === 'add') {
    const list = getFollowedAuthors();
    const normA = s => String(s || '').trim().toLowerCase().replace(/\s+/g, '');
    const exists = list.some(a => normA(a) === normA(targetAuthor));
    if (!exists) {
      list.unshift(targetAuthor);
      saveFollowedAuthors(list);
      refreshAllFollowButtonsUI();
    }
    if (photoUrl) saveCustomAuthorPhoto(targetAuthor, photoUrl);
    const filterInp = document.getElementById('authorsFilterInput');
    if (filterInp) filterInp.value = '';
    document.getElementById('authorsFilterClearBtn')?.classList.add('hidden');
    document.getElementById('authorsQuickAddBar')?.classList.add('hidden');
    renderBookmarkFollowedAuthors();
    showToast(
      exists
        ? `'${targetAuthor}' 작가 사진을 변경했습니다.`
        : `'${targetAuthor}' 작가를 관심 작가로 추가했습니다.`,
      'success'
    );
    closeAuthorPhotoModal();
    if (!exists && typeof checkFollowedAuthorsNewReleases === 'function') {
      checkFollowedAuthorsNewReleases(true);
    }
    return;
  }

  if (photoUrl) saveCustomAuthorPhoto(targetAuthor, photoUrl);
  renderBookmarkFollowedAuthors();
  showToast(`'${targetAuthor}' 사진을 변경했습니다.`, 'success');
  closeAuthorPhotoModal();
}

function handleAuthorPhotoSecondaryBtn() {
  if (authorPhotoModalMode === 'add') {
    commitAuthorPhotoSelection('');
  } else {
    resetAuthorPhotoToDefault();
  }
}


const AUTHOR_HIDDEN_BOOKS_KEY = 'allbooks_hidden_author_books_v1';
const AUTHOR_CUSTOM_META_KEY = 'allbooks_author_custom_meta_v1';
const _authorEditModeSet = new Set();

function getHiddenAuthorBooksMap() {
  return safeReadJson(AUTHOR_HIDDEN_BOOKS_KEY, {}) || {};
}

function getHiddenBooksForAuthor(authorName) {
  const map = getHiddenAuthorBooksMap();
  const list = map[String(authorName || '').trim()];
  return Array.isArray(list) ? list : [];
}

function setHiddenBooksForAuthor(authorName, list) {
  const key = String(authorName || '').trim();
  if (!key) return;
  const map = getHiddenAuthorBooksMap();
  if (!list || list.length === 0) delete map[key];
  else map[key] = list;
  try { localStorage.setItem(AUTHOR_HIDDEN_BOOKS_KEY, JSON.stringify(map)); } catch (e) {}
  if (typeof pushSyncStateToSheet === 'function') pushSyncStateToSheet(true);
}

function getAuthorCustomMetaMap() {
  return safeReadJson(AUTHOR_CUSTOM_META_KEY, {}) || {};
}

function getAuthorCustomMeta(authorName) {
  const map = getAuthorCustomMetaMap();
  return map[String(authorName || '').trim()] || { bio: '', kyoboCode: '' };
}

function extractKyoboPersonCode(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/person\/detail\/(\d+)/i) || s.match(/(\d{6,14})/);
  return m ? m[1] : '';
}

function getAuthorKyoboUrl(authorName) {
  const meta = getAuthorCustomMeta(authorName);
  const code = extractKyoboPersonCode(meta.kyoboCode);
  if (code) return `https://store.kyobobook.co.kr/person/detail/${encodeURIComponent(code)}`;
  return `https://store.kyobobook.co.kr/person/search?searchType=001&searchText=${encodeURIComponent(String(authorName || '').trim())}`;
}

function saveAuthorCustomMeta(authorName, bioText, kyoboRaw) {
  const key = String(authorName || '').trim();
  if (!key) return;
  const map = getAuthorCustomMetaMap();
  const bio = String(bioText || '').trim();
  const kyoboCode = extractKyoboPersonCode(kyoboRaw);
  if (!bio && !kyoboCode) delete map[key];
  else map[key] = { bio, kyoboCode };
  try { localStorage.setItem(AUTHOR_CUSTOM_META_KEY, JSON.stringify(map)); } catch (e) {}
  if (typeof pushSyncStateToSheet === 'function') pushSyncStateToSheet(true);
}

function makeAuthorBookKey(bk) {
  const isbn = String(bk?.isbn || '').trim();
  if (isbn) return 'isbn:' + isbn;
  return 'title:' + String(bk?.title || '').trim().toLowerCase();
}

function hideAuthorRecentBook(ev, authorName, bookKey, bookTitle) {
  if (ev) ev.stopPropagation();
  const key = String(authorName || '').trim();
  if (!key || !bookKey) return;
  const prev = getHiddenBooksForAuthor(key);
  if (!prev.includes(bookKey)) {
    setHiddenBooksForAuthor(key, [...prev, bookKey]);
  }
  renderFollowedAuthorsTab(true);
  showToast(`'${bookTitle || '선택한 도서'}'를 목록에서 숨겼습니다.`, '', {
    label: '실행 취소',
    onClick: () => {
      const cur = getHiddenBooksForAuthor(key).filter(k => k !== bookKey);
      setHiddenBooksForAuthor(key, cur);
      renderFollowedAuthorsTab(true);
      showToast('숨김을 취소했습니다.', 'success');
    }
  });
}

async function restoreHiddenBooksForAuthor(authorName) {
  const key = String(authorName || '').trim();
  const hidden = getHiddenBooksForAuthor(key);
  if (hidden.length === 0) return;
  const ok = await showAppConfirm(
    `'${key}' 작가 목록에서 숨긴 도서 ${hidden.length}권을 모두 다시 표시할까요?`,
    { title: '숨긴 책 복원', okText: '모두 복원' }
  );
  if (!ok) return;
  setHiddenBooksForAuthor(key, []);
  renderFollowedAuthorsTab(true);
  showToast(`숨긴 책 ${hidden.length}권을 복원했습니다.`, 'success');
}

function toggleAuthorEditMode(authorName) {
  const key = String(authorName || '').trim();
  if (!key) return;
  if (_authorEditModeSet.has(key)) _authorEditModeSet.delete(key);
  else _authorEditModeSet.add(key);
  renderFollowedAuthorsTab(true);
}

function saveAuthorCardEdit(authorName, cardIdx) {
  const key = String(authorName || '').trim();
  if (!key) return;
  const bioEl = document.getElementById(`authorEditBio_${cardIdx}`);
  const kyoboEl = document.getElementById(`authorEditKyobo_${cardIdx}`);
  saveAuthorCustomMeta(key, bioEl ? bioEl.value : '', kyoboEl ? kyoboEl.value : '');
  _authorEditModeSet.delete(key);
  renderFollowedAuthorsTab(true);
  showToast(`'${key}' 작가 정보를 저장했습니다.`, 'success');
}

function filterAndRankAuthorBooks(authorName, rawBooks) {
  const list = Array.isArray(rawBooks) ? rawBooks : [];
  const hiddenSet = new Set(getHiddenBooksForAuthor(authorName));

  // 내 서재에 이미 소장/기록된 해당 작가의 출판사 수집 (동명이인보다 우선 노출)
  const ownedPubs = new Set();
  if (Array.isArray(myOwnedBooks)) {
    myOwnedBooks.forEach(b => {
      const match = typeof hasAuthorOverlap === 'function'
        ? hasAuthorOverlap(authorName, b.author)
        : String(b.author || '').includes(authorName);
      if (match && b.publisher) ownedPubs.add(String(b.publisher).trim().toLowerCase());
    });
  }

  // 내 서재에 이미 있는 해당 작가의 책도 병합해 동명이인 숨김 후에도 진짜 작가 책이 유지되도록 보강
  const merged = list.slice();
  const seenKeys = new Set(merged.map(bk => makeAuthorBookKey(bk)));
  const seenTitles = new Set(merged.map(bk => String(bk?.title || '').trim().toLowerCase()));
  if (Array.isArray(myOwnedBooks)) {
    myOwnedBooks.forEach(b => {
      const match = typeof hasAuthorOverlap === 'function'
        ? hasAuthorOverlap(authorName, b.author)
        : String(b.author || '').includes(authorName);
      if (!match || !b.title) return;
      const k = makeAuthorBookKey(b);
      const tLow = String(b.title || '').trim().toLowerCase();
      if (seenKeys.has(k) || seenTitles.has(tLow)) return;
      seenKeys.add(k);
      seenTitles.add(tLow);
      merged.push({
        title: b.title,
        isbn: b.isbn || '',
        cover: b.cover || '',
        publisher: b.publisher || '',
        pubYear: b.pubYear || '',
        _fromOwned: true
      });
    });
  }

  const filtered = merged.filter(bk => !hiddenSet.has(makeAuthorBookKey(bk)));
  filtered.sort((a, b) => {
    const aHit = (a._fromOwned || ownedPubs.has(String(a.publisher || '').trim().toLowerCase())) ? 1 : 0;
    const bHit = (b._fromOwned || ownedPubs.has(String(b.publisher || '').trim().toLowerCase())) ? 1 : 0;
    if (bHit !== aHit) return bHit - aHit;
    const ay = parseInt(String(a.pubYear || '0').slice(0, 4), 10) || 0;
    const by = parseInt(String(b.pubYear || '0').slice(0, 4), 10) || 0;
    return by - ay;
  });
  return filtered;
}

const AUTHOR_PROFILE_CACHE_KEY = 'allbooks_author_profiles_v4';
const AUTHOR_PROFILE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const _inFlightAuthorProfiles = new Set();

function getAuthorProfileCacheMap() {
  return safeReadJson(AUTHOR_PROFILE_CACHE_KEY, {}) || {};
}

function getCachedAuthorProfile(authorName) {
  const key = String(authorName || '').trim();
  if (!key) return null;
  const map = getAuthorProfileCacheMap();
  const entry = map[key];
  if (!entry || !entry.ts) return null;
  if (Date.now() - entry.ts > AUTHOR_PROFILE_TTL_MS) return null;
  return entry;
}

function saveCachedAuthorProfile(authorName, profileObj) {
  const key = String(authorName || '').trim();
  if (!key) return;
  const map = getAuthorProfileCacheMap();
  map[key] = {
    authorBio: String(profileObj.authorBio || '').trim(),
    books: Array.isArray(profileObj.books) ? profileObj.books.slice(0, 30) : [],
    ts: Date.now()
  };
  try { localStorage.setItem(AUTHOR_PROFILE_CACHE_KEY, JSON.stringify(map)); } catch (e) {}
}

function getAuthorOwnedStats(authorName) {
  const target = String(authorName || '').trim();
  if (!target || !Array.isArray(myOwnedBooks)) return { total: 0, done: 0 };
  let total = 0;
  let done = 0;
  myOwnedBooks.forEach(b => {
    if (typeof hasAuthorOverlap === 'function' ? hasAuthorOverlap(target, b.author) : String(b.author || '').includes(target)) {
      total++;
      if (typeof normalizeReadingStatus === 'function' && normalizeReadingStatus(b.status) === '완독') done++;
    }
  });
  return { total, done };
}

function toggleAuthorBioExpand(el) {
  if (el) el.classList.toggle('is-expanded');
}

function openAuthorRecentBook(title, isbn) {
  const query = String(isbn || title || '').trim();
  if (!query) return;
  if (typeof switchAppTab === 'function') switchAppTab('search', { skipFocus: true });
  const inp = document.getElementById('searchInput');
  if (inp) inp.value = query;
  if (typeof executeSearch === 'function') executeSearch();
}

function clearAuthorsFilterInput() {
  const inp = document.getElementById('authorsFilterInput');
  const clearBtn = document.getElementById('authorsFilterClearBtn');
  if (inp) inp.value = '';
  if (clearBtn) clearBtn.classList.add('hidden');
  renderFollowedAuthorsTab();
  inp?.focus();
}

function quickAddSearchedAuthor() {
  const inp = document.getElementById('authorsFilterInput');
  const raw = String(inp?.value || '').trim();
  if (!raw) return;
  if (typeof isAuthorFollowed === 'function' && isAuthorFollowed(raw)) {
    showToast(`'${raw}' 작가는 이미 구독 중입니다.`, 'info');
    return;
  }
  promptAddFollowedAuthor(raw);
}

function updateAuthorsQuickAddBar(rawKw, allAuthors) {
  const bar = document.getElementById('authorsQuickAddBar');
  if (!bar) return;
  const kw = String(rawKw || '').trim();
  if (!kw) {
    bar.classList.add('hidden');
    bar.innerHTML = '';
    return;
  }
  const already = (allAuthors || []).some(a => String(a || '').trim().toLowerCase() === kw.toLowerCase());
  const kyoboUrl = 'https://search.kyobobook.co.kr/search?keyword=' + encodeURIComponent(kw) + '&gbCode=TOT&target=person';
  bar.classList.remove('hidden');
  bar.innerHTML = `
    ${already
      ? `<span style="font-size:12.5px; color:var(--sec-text);">'${escapeHtml(kw)}' 작가는 이미 구독 중입니다.</span>`
      : `<button type="button" class="authors-quick-add-btn" onclick="quickAddSearchedAuthor()">+ '${escapeHtml(kw)}' 관심 작가로 구독</button>`}
    <a href="${kyoboUrl}" target="_blank" rel="noopener" class="authors-quick-kyobo-link">교보 인물검색 ↗</a>
  `;
}

function filterFollowedAuthorsTab() {
  const inp = document.getElementById('authorsFilterInput');
  const clearBtn = document.getElementById('authorsFilterClearBtn');
  if (clearBtn && inp) clearBtn.classList.toggle('hidden', !inp.value);
  renderFollowedAuthorsTab();
}

async function fetchSingleAuthorProfile(authorName) {
  const clean = String(authorName || '').trim();
  if (!clean || _inFlightAuthorProfiles.has(clean)) return;
  _inFlightAuthorProfiles.add(clean);
  try {
    const url = buildSheetGetUrl({ action: 'authorProfile', author: clean });
    const res = await fetchWithTimeout(url, { method: 'GET' }, 15000);
    const data = await res.json();
    if (data && data.status === 'ok') {
      saveCachedAuthorProfile(clean, {
        authorBio: data.authorBio || '',
        books: Array.isArray(data.books) ? data.books : []
      });
      if (document.body.dataset.tab === 'authors') {
        renderFollowedAuthorsTab(true);
      }
    }
  } catch (e) {
    console.warn('authorProfile fetch failed:', clean, e);
  } finally {
    _inFlightAuthorProfiles.delete(clean);
  }
}

async function ensureFollowedAuthorProfiles(authors) {
  const missing = (authors || []).filter(a => !getCachedAuthorProfile(a) && !_inFlightAuthorProfiles.has(a));
  if (missing.length === 0) return;
  // 2명씩 순차 병렬 로드해 Apps Script 부하 방지
  for (let i = 0; i < missing.length; i += 2) {
    await Promise.all(missing.slice(i, i + 2).map(a => fetchSingleAuthorProfile(a)));
  }
}

function renderFollowedAuthorsTab(skipFetch = false) {
  const container = document.getElementById('authorsTabContent');
  if (!container) return;
  const allAuthors = getFollowedAuthors();
  if (typeof syncBottomNavBadges === 'function') syncBottomNavBadges();

  const rawFilterKw = String(document.getElementById('authorsFilterInput')?.value || '').trim();
  const filterKw = rawFilterKw.toLowerCase();
  updateAuthorsQuickAddBar(rawFilterKw, allAuthors);
  const authors = filterKw
    ? allAuthors.filter(a => String(a || '').toLowerCase().includes(filterKw))
    : allAuthors;
  const infoEl = document.getElementById('authorsResultInfo');
  if (infoEl) {
    infoEl.textContent = (authors.length === allAuthors.length)
      ? `총 ${allAuthors.length}명`
      : `총 ${allAuthors.length}명 중 ${authors.length}명 표시`;
  }

  if (allAuthors.length === 0) {
    container.innerHTML = `
      <div class="author-empty-state">
        아직 등록한 관심 작가가 없어요.<br>
        위 검색창 옆 <b>+</b> 버튼이나 검색창에서 관심 작가를 바로 추가해 보세요.
      </div>
    `;
    return;
  }

  if (authors.length === 0) {
    container.innerHTML = `<div class="author-empty-state">'${escapeHtml(filterKw)}'와 일치하는 관심 작가가 없습니다.</div>`;
    return;
  }

  container.innerHTML = authors.map((a, cardIdx) => {
    const safe = escapeHtml(a).replace(/'/g, "\\'");
    const photo = getCachedAuthorPhoto(a);
    const initial = escapeHtml(String(a || '?').trim().charAt(0));
    const avatarHtml = photo
      ? `<img src="${escapeHtml(photo)}" alt="${escapeHtml(a)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.outerHTML='<div class=\\'author-card-avatar-fallback\\'>${initial}</div>'">`
      : `<div class="author-card-avatar-fallback">${initial}</div>`;

    const stats = getAuthorOwnedStats(a);
    const profile = getCachedAuthorProfile(a);
    const customMeta = getAuthorCustomMeta(a);
    const effectiveBio = customMeta.bio || (profile ? profile.authorBio : '');
    const kyoboUrl = getAuthorKyoboUrl(a);
    const hasKyoboCode = !!extractKyoboPersonCode(customMeta.kyoboCode);

    const filteredBooks = profile && Array.isArray(profile.books) ? filterAndRankAuthorBooks(a, profile.books) : [];
    const recentBooks = filteredBooks.slice(0, 10);
    const isEditing = _authorEditModeSet.has(a);

    let bioHtml = '';
    if (isEditing) {
      bioHtml = `
        <div class="author-edit-panel">
          <label class="author-edit-label" for="authorEditBio_${cardIdx}">저자 소개</label>
          <textarea id="authorEditBio_${cardIdx}" class="form-input author-edit-textarea" rows="3" placeholder="저자 소개를 직접 입력해 주세요.">${escapeHtml(effectiveBio)}</textarea>
          <label class="author-edit-label" for="authorEditKyobo_${cardIdx}" style="margin-top:8px;">교보 인물 코드 또는 URL</label>
          <input type="text" id="authorEditKyobo_${cardIdx}" class="form-input author-edit-input" value="${escapeHtml(customMeta.kyoboCode || '')}" placeholder="예: 1000588601 또는 교보 인물 페이지 주소 붙여넣기">
          <div class="author-edit-actions">
            <button type="button" class="author-edit-cancel-btn" onclick="toggleAuthorEditMode('${safe}')">취소</button>
            <button type="button" class="author-edit-save-btn" onclick="saveAuthorCardEdit('${safe}', ${cardIdx})">저장</button>
          </div>
        </div>
      `;
    } else if (effectiveBio) {
      bioHtml = `<p class="author-card-bio" onclick="toggleAuthorBioExpand(this)" title="눌러서 저자 소개 펼치기/접기">${escapeHtml(effectiveBio)}</p>`;
    } else if (profile) {
      bioHtml = `<p class="author-card-bio is-loading" onclick="toggleAuthorEditMode('${safe}')" title="눌러서 저자 소개 직접 입력">등록된 저자 소개가 없습니다. (눌러서 입력)</p>`;
    } else {
      bioHtml = `<p class="author-card-bio is-loading">저자 소개와 최근 출간작을 불러오는 중...</p>`;
    }

    const kyoboIconHtml = `<a href="${escapeHtml(kyoboUrl)}" target="_blank" rel="noopener" class="owned-title-store-icon author-kyobo-icon-btn" onclick="event.stopPropagation()" title="${hasKyoboCode ? '교보 인물 페이지' : '교보 인물검색'}" aria-label="교보문고 인물 페이지"><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" data-icon="kyobo" alt="교보문고"></a>`;

    let recentHtml = '';
    if (profile && recentBooks.length > 0) {
      const itemsHtml = recentBooks.map(bk => {
        const bTitle = String(bk.title || '').trim();
        const bIsbn = String(bk.isbn || '').trim();
        const safeT = escapeHtml(bTitle).replace(/'/g, "\\'");
        const safeI = escapeHtml(bIsbn).replace(/'/g, "\\'");
        const coverSrc = bk.cover || (typeof NO_COVER_SVG !== 'undefined' ? NO_COVER_SVG : '');
        const bKey = escapeHtml(makeAuthorBookKey(bk)).replace(/'/g, "\\'");
        const hideBtnHtml = isEditing
          ? `<button type="button" class="author-recent-hide-btn" onclick="hideAuthorRecentBook(event, '${safe}', '${bKey}', '${safeT}')" title="이 책 숨기기" aria-label="이 책 숨기기">×</button>`
          : '';
        return `
          <div class="author-recent-book author-recent-book-wrap" onclick="openAuthorRecentBook('${safeT}', '${safeI}')" title="${escapeHtml(bTitle)}">
            ${hideBtnHtml}
            <img class="author-recent-cover" src="${escapeHtml(coverSrc)}" alt="${escapeHtml(bTitle)}" loading="lazy" onerror="this.onerror=null;this.src=NO_COVER_SVG">
            <span class="author-recent-title">${escapeHtml(bTitle)}</span>
            ${bk.pubYear ? `<span class="author-recent-year">${escapeHtml(String(bk.pubYear).slice(0, 4))}</span>` : ''}
          </div>
        `;
      }).join('');
      recentHtml = `
        <div class="author-recent-section">
          <div class="author-recent-label">
            <span>최근 출간작${isEditing ? ' (×로 숨기기)' : ''}</span>
          </div>
          <div class="author-recent-scroll">${itemsHtml}</div>
        </div>
      `;
    } else if (profile) {
      recentHtml = `
        <div class="author-recent-section">
          <div class="author-recent-label">
            <span>최근 출간작 정보가 없습니다</span>
          </div>
        </div>
      `;
    }

    return `
      <article class="author-profile-card">
        <div class="author-card-head">
          <div class="author-card-avatar-wrap ${isEditing ? 'is-editable' : 'is-searchable'}" ${isEditing ? `onclick="openAuthorPhotoModal('${safe}')" title="${photo ? '사진 교체' : '사진 추가'}"` : `onclick="searchFollowedAuthorFromBookmark('${safe}')" title="${escapeHtml(a)} 도서 통합검색"`}>
            ${avatarHtml}
            ${isEditing ? `<div class="author-avatar-edit-overlay">${photo
              ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg><span>교체</span>'
              : '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5v14"/></svg><span>추가</span>'
            }</div>` : ''}
          </div>
          <div class="author-card-meta">
            <div class="author-card-name-row">
              <div class="author-card-name-group">
                <h4 class="author-card-name" onclick="searchFollowedAuthorFromBookmark('${safe}')" title="${escapeHtml(a)} 도서 통합검색">${escapeHtml(a)}</h4>
                ${kyoboIconHtml}
              </div>
              <button type="button" class="mylib-card-more-btn" onclick="openFollowedAuthorMorePopover(event, '${safe}')" title="관심 작가 메뉴" aria-label="관심 작가 메뉴">${MORE_ICON_SVG_14}</button>
            </div>
            <div class="author-card-badges">
              ${stats.total > 0 ? `<span class="author-owned-pill">내 서재 ${stats.total}권${stats.done > 0 ? ` · 완독 ${stats.done}` : ''}</span>` : `<span class="author-count-pill">내 서재 0권</span>`}
            </div>
          </div>
        </div>
        ${bioHtml}
        ${recentHtml}
      </article>
    `;
  }).join('');

  refreshIcons(container);
  if (typeof hydrateEmbeddedAssets === 'function') hydrateEmbeddedAssets();
  if (!skipFetch && allAuthors.length > 0) {
    ensureFollowedAuthorPhotos(allAuthors);
    ensureFollowedAuthorProfiles(allAuthors);
  }
}

function renderBookmarkFollowedAuthors() {
  renderFollowedAuthorsTab();
}

function openFollowedAuthorMorePopover(ev, authorName) {
  ev.stopPropagation();
  const menu = document.getElementById('quickPopoverMenu');
  const backdrop = document.getElementById('quickPopoverBackdrop');
  if (!menu || !backdrop) return;
  const safe = escapeHtml(authorName).replace(/'/g, "\\'");
  const photo = getCachedAuthorPhoto(authorName);
  const initial = escapeHtml(String(authorName || '?').trim().charAt(0));
  const thumbHtml = photo
    ? `<img class="quick-popover-book-thumb" style="width:32px; height:32px; border-radius:8px; object-position:center top;" src="${escapeHtml(photo)}" alt="" referrerpolicy="no-referrer">`
    : `<div class="bm-author-photo-fallback" style="width:32px; height:32px; border-radius:8px; font-size:13px; background:#ffe4e6;">${initial}</div>`;
  menu.innerHTML = `
    <div class="quick-popover-book-header">
      ${thumbHtml}
      <div class="quick-popover-book-meta">
        <p class="quick-popover-book-title">${escapeHtml(authorName)}</p>
        <p class="quick-popover-book-author">관심 작가</p>
      </div>

    </div>
    <div class="quick-popover-divider"></div>
    ${getHiddenBooksForAuthor(authorName).length > 0 ? `<button type="button" class="quick-popover-item" onclick="closeQuickPopover(); restoreHiddenBooksForAuthor('${safe}');"><span>숨긴 책 ${getHiddenBooksForAuthor(authorName).length}권 복원</span></button>` : ''}
    <button type="button" class="quick-popover-item" onclick="closeQuickPopover(); toggleAuthorEditMode('${safe}');">
      <span>${_authorEditModeSet.has(authorName) ? '수정 끝내기' : '수정'}</span>
    </button>
    <div class="quick-popover-divider"></div>
    <button type="button" class="quick-popover-item danger" onclick="closeQuickPopover(); toggleFollowAuthorByName('${safe}');">
      <span>관심 작가 해제</span>
    </button>
  `;
  backdrop.classList.remove('hidden');
  positionQuickPopover(ev.currentTarget);
  refreshIcons(menu);
}

function openAuthorPhotoModal(authorName) {
  authorPhotoModalMode = 'edit';
  activePhotoEditAuthor = String(authorName || '').trim();
  if (!activePhotoEditAuthor) return;
  const overlay = document.getElementById('authorPhotoModalOverlay');
  const titleEl = document.getElementById('authorPhotoModalTitle');
  const searchInp = document.getElementById('wikiAuthorSearchInput');
  const urlInp = document.getElementById('customAuthorPhotoUrlInput');
  const secBtn = document.getElementById('authorPhotoResetBtn');
  if (titleEl) titleEl.innerHTML = `${escapeHtml(activePhotoEditAuthor)} 사진 교체`;
  if (searchInp) {
    searchInp.value = activePhotoEditAuthor;
    searchInp.placeholder = '저자 이름 또는 검색어 (예: 닐 슈빈)';
  }
  if (secBtn) {
    secBtn.textContent = '초기화';
    secBtn.classList.remove('indigo');
    secBtn.classList.add('danger');
  }
  if (urlInp) urlInp.value = getCustomAuthorPhoto(activePhotoEditAuthor) || '';
  overlay.classList.add('open');
  pushModalHistory('authorPhoto');
  refreshIcons(overlay);
  searchWikiAuthorCandidates();
}

function closeAuthorPhotoModal() {
  document.getElementById('authorPhotoModalOverlay')?.classList.remove('open');
  popModalHistory('authorPhoto');
  activePhotoEditAuthor = '';
  authorPhotoModalMode = 'edit';
}

function isTitleRelevantToQuery(title, query) {
  const norm = (s) => String(s || '').replace(/\([^)]*\)/g, '').replace(/[\s·・.,\-_]+/g, '').toLowerCase();
  const t = norm(title);
  const q = norm(query);
  if (!t || !q) return false;
  if (t.includes(q) || q.includes(t)) return true;
  const tokens = String(query || '').trim().toLowerCase().split(/\s+/).filter(w => w.length >= 2);
  if (tokens.length >= 2) {
    return tokens.every(tok => t.includes(tok.replace(/[\s·・.,\-_]+/g, '')));
  }
  return false;
}

async function fetchWikiPageByTitle(lang, titleStr) {
  const url = `https://${lang}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(titleStr)}&prop=pageimages|description|extracts|langlinks&lllang=en&exintro=1&explaintext=1&exsentences=1&piprop=thumbnail&pithumbsize=240&redirects=1&format=json&origin=*`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) return null;
  const data = await res.json();
  const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
  const p = pages.find(x => x && !x.missing && x.title);
  if (!p) return null;
  return {
    title: String(p.title),
    description: String(p.description || p.extract || '').slice(0, 90),
    photoUrl: p?.thumbnail?.source || '',
    enTitle: Array.isArray(p?.langlinks) && p.langlinks[0]?.['*'] ? String(p.langlinks[0]['*']) : '',
    lang
  };
}

async function fetchWikiTitleCandidates(lang, queryStr, limit = 8) {
  const url = `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent('intitle:' + queryStr)}&gsrlimit=${limit}&prop=pageimages|description|extracts|langlinks&lllang=en&exintro=1&explaintext=1&exsentences=1&piprop=thumbnail&pithumbsize=240&format=json&origin=*`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) return [];
  const data = await res.json();
  const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
  pages.sort((a, b) => (a.index || 99) - (b.index || 99));
  return pages
    .filter(p => p && p.title && isTitleRelevantToQuery(p.title, queryStr))
    .map(p => ({
      title: String(p.title),
      description: String(p.description || p.extract || '').slice(0, 90),
      photoUrl: p?.thumbnail?.source || '',
      enTitle: Array.isArray(p?.langlinks) && p.langlinks[0]?.['*'] ? String(p.langlinks[0]['*']) : '',
      lang
    }));
}

async function fetchWikidataAuthorCandidates(queryStr) {
  const isKorean = /[가-힣]/.test(queryStr);
  const lang = isKorean ? 'ko' : 'en';
  const sUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(queryStr)}&language=${lang}&limit=6&format=json&origin=*`;
  const res = await fetchWithTimeout(sUrl);
  if (!res.ok) return [];
  const data = await res.json();
  const items = Array.isArray(data?.search) ? data.search : [];
  if (items.length === 0) return [];

  const ids = items.map(x => x.id).filter(Boolean).slice(0, 6);
  const eUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.join('|')}&props=sitelinks|labels|descriptions&languages=ko|en&format=json&origin=*`;
  const eRes = await fetchWithTimeout(eUrl);
  if (!eRes.ok) return [];
  const eData = await eRes.json();
  const entities = eData?.entities || {};

  const out = [];
  for (const id of ids) {
    const ent = entities[id];
    if (!ent) continue;
    const koTitle = ent.sitelinks?.kowiki?.title || '';
    const enTitle = ent.sitelinks?.enwiki?.title || '';
    const label = ent.labels?.ko?.value || ent.labels?.en?.value || koTitle || enTitle;
    const desc = ent.descriptions?.ko?.value || ent.descriptions?.en?.value || '';
    if (!koTitle && !enTitle) continue;

    let photoUrl = '';
    let chosenLang = koTitle ? 'ko' : 'en';
    if (koTitle) {
      const pKo = await fetchWikiPageByTitle('ko', koTitle).catch(() => null);
      if (pKo?.photoUrl) photoUrl = pKo.photoUrl;
    }
    if (!photoUrl && enTitle) {
      const pEn = await fetchWikiPageByTitle('en', enTitle).catch(() => null);
      if (pEn?.photoUrl) {
        photoUrl = pEn.photoUrl;
        chosenLang = 'en';
      }
    }
    if (photoUrl) {
      out.push({
        title: label || koTitle || enTitle,
        description: desc,
        photoUrl,
        enTitle: enTitle || '',
        lang: chosenLang
      });
    }
  }
  return out;
}

async function fetchWikimediaCommonsPortraits(nameQuery) {
  const clean = String(nameQuery || '').trim();
  if (!clean) return [];
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(clean)}&gsrlimit=8&prop=imageinfo&iiprop=url|mime&iiurlwidth=300&format=json&origin=*`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) return [];
  const data = await res.json();
  const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
  pages.sort((a, b) => (a.index || 99) - (b.index || 99));
  const SKIP_RE = /(book|cover|logo|signature|autograph|map|diagram|chart|flag|coat|seal|stamp|icon|poster|flyer|page|scan|pdf|svg)/i;
  const out = [];
  for (const p of pages) {
    const title = String(p?.title || '');
    const info = Array.isArray(p?.imageinfo) ? p.imageinfo[0] : null;
    const mime = String(info?.mime || '').toLowerCase();
    const photoUrl = String(info?.thumburl || info?.url || '').trim();
    if (!photoUrl) continue;
    if (!/^image\/(jpeg|jpg|png|webp)$/.test(mime)) continue;
    if (SKIP_RE.test(title)) continue;
    out.push({
      title: '위키미디어',
      description: '',
      photoUrl,
      lang: 'WIKI'
    });
    if (out.length >= 4) break;
  }
  return out;
}

async function searchWikiAuthorCandidates() {
  const rawQ = (document.getElementById('wikiAuthorSearchInput')?.value || activePhotoEditAuthor || '').trim();
  const statusEl = document.getElementById('wikiAuthorPhotoStatus');
  const gridEl = document.getElementById('wikiAuthorPhotoGrid');
  const kyoboLinkEl = document.getElementById('kyoboAuthorSearchLink');
  const namuLinkEl = document.getElementById('namuwikiAuthorSearchLink');
  const googleLinkEl = document.getElementById('googleImgSearchLink');
  if (!rawQ || !statusEl || !gridEl) return;
  if (authorPhotoModalMode === 'add') activePhotoEditAuthor = rawQ;

  const hasCustomHint = /(사진|얼굴|인물|인터뷰|프로필|강연|portrait|photo|face|author|writer)/i.test(rawQ);
  if (kyoboLinkEl) {
    kyoboLinkEl.href = `https://store.kyobobook.co.kr/person/search?searchType=001&searchText=${encodeURIComponent(rawQ)}`;
  }
  if (namuLinkEl) {
    namuLinkEl.href = `https://namu.wiki/w/${encodeURIComponent(rawQ)}`;
  }
  if (googleLinkEl) {
    googleLinkEl.href = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(rawQ)}`;
  }

  statusEl.textContent = `'${rawQ}' 인물 사진 검색 중...`;
  gridEl.innerHTML = '<div class="loading-msg" style="padding:14px;">인물 사진 후보를 불러오는 중입니다...</div>';

  try {
    const isKorean = /[가-힣]/.test(rawQ);
    // 1) 위키데이터·위키백과 인물 사진과 영문명 확보 (외국인 저자 얼굴 사진에 가장 정확)
    const wikiPromise = (async () => {
      const [wdRes, exactPage] = await Promise.all([
        fetchWikidataAuthorCandidates(rawQ).catch(() => []),
        isKorean ? fetchWikiPageByTitle('ko', rawQ).catch(() => null) : fetchWikiPageByTitle('en', rawQ).catch(() => null)
      ]);
      const wikiItems = [];
      let detectedEnName = '';
      if (exactPage?.enTitle) detectedEnName = exactPage.enTitle;
      for (const item of wdRes) {
        if (!detectedEnName && item.enTitle) detectedEnName = item.enTitle;
        if (item.photoUrl) wikiItems.push({ ...item, title: item.title || '위키백과' });
      }
      if (exactPage?.photoUrl) {
        wikiItems.unshift({ title: exactPage.title || '위키백과', description: exactPage.description, photoUrl: exactPage.photoUrl, lang: 'WIKI' });
      } else if (exactPage?.enTitle) {
        const enPage = await fetchWikiPageByTitle('en', exactPage.enTitle).catch(() => null);
        if (enPage?.photoUrl) {
          wikiItems.unshift({ title: exactPage.title || enPage.title, description: enPage.description, photoUrl: enPage.photoUrl, lang: 'WIKI' });
        }
      }
      // 영문명이 확보되었거나 영문 검색어면 위키미디어 공용 인물 사진도 추가
      const commonsQuery = detectedEnName || (!isKorean ? rawQ : '');
      if (commonsQuery) {
        const commonsItems = await fetchWikimediaCommonsPortraits(commonsQuery).catch(() => []);
        wikiItems.push(...commonsItems);
      }
      return { wikiItems, detectedEnName };
    })();

    // 2) 카카오 이미지 검색 (서점·책표지 제외, 인터뷰/인물 우선)
    const kakaoBasePromise = (async () => {
      try {
        const reqUrl = buildSheetGetUrl({
          action: 'searchAuthorImages',
          query: rawQ,
          exact: hasCustomHint ? '1' : '0'
        });
        if (!reqUrl) return [];
        const res = await fetchWithTimeout(reqUrl);
        if (!res.ok) return [];
        const data = await res.json();
        return Array.isArray(data?.images) ? data.images : [];
      } catch (e) {
        return [];
      }
    })();

    const [wikiResult, kakaoImages] = await Promise.all([wikiPromise, kakaoBasePromise]);

    // 영문명이 발견되었고 결과가 적으면 영문명으로도 카카오 이미지 추가 검색
    let extraEnImages = [];
    if (wikiResult.detectedEnName && !hasCustomHint && kakaoImages.length < 6) {
      try {
        const enReqUrl = buildSheetGetUrl({
          action: 'searchAuthorImages',
          query: wikiResult.detectedEnName,
          enName: wikiResult.detectedEnName,
          exact: '0'
        });
        if (enReqUrl) {
          const res = await fetchWithTimeout(enReqUrl);
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data?.images)) extraEnImages = data.images;
          }
        }
      } catch (e) {}
    }



    const candidates = [];
    const seen = new Set();
    const pushUnique = (list) => {
      (list || []).forEach(item => {
        if (!item?.photoUrl || seen.has(item.photoUrl)) return;
        seen.add(item.photoUrl);
        candidates.push(item);
      });
    };

    // 위키백과·위키미디어 확정 인물 사진을 맨 앞에 배치, 그 다음 필터링된 웹/뉴스 사진
    pushUnique(wikiResult.wikiItems);
    pushUnique(kakaoImages);
    pushUnique(extraEnImages);

    if (candidates.length === 0) {
      statusEl.textContent = '검색 결과가 없습니다. 우측 교보 인물검색에서 찾아 URL을 붙여넣거나 사진을 첨부해 주세요.';
      gridEl.innerHTML = '';
      return;
    }

    statusEl.textContent = `인물 사진 후보 ${candidates.length}건 (원하는 사진을 터치하면 바로 적용됩니다)`;
    gridEl.innerHTML = candidates.map((c, i) => `
      <div class="wiki-photo-card" data-wiki-idx="${i}">
        <img src="${escapeHtml(c.photoUrl)}" alt="${escapeHtml(c.title || rawQ)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('.wiki-photo-card').style.display='none'">
        <span class="wiki-photo-card-title">${escapeHtml(c.title || rawQ)}</span>
      </div>
    `).join('');
    gridEl.querySelectorAll('.wiki-photo-card').forEach(el => {
      const idx = Number(el.getAttribute('data-wiki-idx'));
      el.addEventListener('click', () => {
        const picked = candidates[idx];
        if (!picked) return;
        commitAuthorPhotoSelection(picked.photoUrl);
      });
    });
  } catch (e) {
    statusEl.textContent = '이미지 검색 중 오류가 발생했습니다. 교보 인물검색에서 찾아 URL을 붙여넣어 주세요.';
    gridEl.innerHTML = '';
  }
}

function applyCustomAuthorPhotoUrl() {
  const val = (document.getElementById('customAuthorPhotoUrlInput')?.value || '').trim();
  if (!val || !/^https?:\/\//i.test(val)) {
    showToast('올바른 이미지 URL(http/https)을 입력해 주세요.', 'error');
    return;
  }
  commitAuthorPhotoSelection(val);
}

function triggerAuthorPhotoFileUpload() {
  const inp = document.getElementById('authorPhotoFileInput');
  if (!inp) return;
  inp.value = '';
  inp.click();
}

async function handleAuthorPhotoFileSelect(event) {
  const file = event?.target?.files?.[0];
  const authorTarget = (authorPhotoModalMode === 'add')
    ? String(document.getElementById('wikiAuthorSearchInput')?.value || activePhotoEditAuthor || '').trim()
    : String(activePhotoEditAuthor || '').trim();
  if (!file || !authorTarget) {
    if (file && !authorTarget) showToast('작가 이름을 먼저 입력해 주세요.', 'error');
    return;
  }
  try {
    const compressed = await compressCoverImageFile(file);
    let finalUrl = compressed;
    try {
      const res = await sendSheetPost({
        action: 'uploadCoverImage',
        imageDataUrl: compressed,
        fileName: 'author_' + authorTarget.slice(0, 20)
      });
      if (res && res.status === 'ok' && res.url) finalUrl = res.url;
    } catch (e) {}
    commitAuthorPhotoSelection(finalUrl);
  } catch (err) {
    showToast(err?.message || '사진 처리에 실패했습니다.', 'error');
  } finally {
    if (event?.target) event.target.value = '';
  }
}

function resetAuthorPhotoToDefault() {
  if (!activePhotoEditAuthor) return;
  const authorTarget = activePhotoEditAuthor;
  const prevPhoto = getCustomAuthorPhoto(authorTarget);
  saveCustomAuthorPhoto(authorTarget, '');
  renderBookmarkFollowedAuthors();
  closeAuthorPhotoModal();
  showToast(`'${authorTarget}' 사진을 초기화했습니다.`, '', prevPhoto ? {
    label: '실행 취소',
    onClick: () => {
      saveCustomAuthorPhoto(authorTarget, prevPhoto);
      renderBookmarkFollowedAuthors();
      showToast('이전 사진으로 복원했습니다.', 'success');
    }
  } : null);
}

 function searchFollowedAuthorFromBookmark(authorName) {
   if (typeof switchAppTab === 'function') switchAppTab('search', { skipFocus: true });
   else closeBookmarkModal();
   const inp = document.getElementById('searchInput');
   if (inp) inp.value = authorName;
   executeSearch(authorName);
 }


 function parseBookPubDateMs(book) {
   const raw = String(book?.pubDate || book?.datetime || book?.publishDate || '').trim();
   if (raw) {
     const m = raw.match(/(\d{4})[-./]?(\d{2})[-./]?(\d{2})/);
     if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
     const parsed = Date.parse(raw);
     if (!Number.isNaN(parsed)) return parsed;
   }
   return null;
 }

 function isWithinRecentOneMonth(book) {
   const now = new Date();
   const oneMonthAgo = new Date(now.getFullYear(), now.getMonth() - 1, now.getDate()).getTime();
   const maxFuture = now.getTime() + 45 * 24 * 60 * 60 * 1000; // 예약판매 신간 허용
   const ms = parseBookPubDateMs(book);
   if (ms !== null) {
     return ms >= oneMonthAgo && ms <= maxFuture;
   }
   // API가 pubDate 없이 pubYear만 줄 경우: 현재 연도(또는 1월이면 작년) 책만 후보로 허용하지 않고 엄격 판별
   return false;
 }

 async function checkFollowedAuthorsNewReleases(forceRefresh = false) {
   const authors = getFollowedAuthors();
   if (authors.length === 0) {
     cachedNewReleaseItems = [];
     renderHomeNewReleaseCard();
     return;
   }
   if (isCheckingNewReleases) return;

   const cacheObj = safeReadJson('followedNewReleasesCache', null);
   const sig = authors.slice().sort().join('|');
   if (!forceRefresh && cacheObj && cacheObj.sig === sig && cacheObj.ts && (Date.now() - cacheObj.ts < NEW_RELEASE_CACHE_TTL_MS)) {
     cachedNewReleaseItems = Array.isArray(cacheObj.items) ? cacheObj.items : [];
     renderHomeNewReleaseCard();
     return;
   }

   isCheckingNewReleases = true;
   try {
     const found = [];
     const seenKeys = new Set();
     for (const authorName of authors.slice(0, 20)) {
       try {
         const res = await fetchWithTimeout(buildSheetGetUrl({ action: 'authorBooks', author: authorName }));
         if (!res.ok) continue;
         const data = await res.json();
         const books = Array.isArray(data?.books) ? data.books : [];
         const normExactName = (s) => String(s || '').replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/[\s·・.,\-_]+/g, '').toLowerCase();
         const targetAuthorKey = normExactName(authorName);
         books.forEach(b => {
           const title = String(b.title || b.bookname || '').trim();
           const pub = String(b.publisher || '').trim();
           if (!title || /체험판|e-?book|전자책|세트|문제집|기출문제|수험서|자격증|워크북|실전모의고사|해설집/i.test(title)) return;
           if (/시대고시|에듀윌|해커스|박문각/i.test(pub)) return;
           const authorTokens = String(b.author || '').split(/[,;\/]+/).map(normExactName).filter(Boolean);
           if (authorTokens.length > 0 && !authorTokens.includes(targetAuthorKey)) return;
           if (!isWithinRecentOneMonth(b)) return;
           const isbn = normalizeIsbn(b.isbn || b.isbn13 || '');
           const key = isbn || normalizeBookTitle(title);
           if (!key || seenKeys.has(key)) return;
           seenKeys.add(key);
           found.push({
             title,
             author: b.author || authorName,
             followedAuthor: authorName,
             publisher: b.publisher || '',
             pubYear: b.pubYear || '',
             pubDate: String(b.pubDate || b.datetime || '').slice(0, 10),
             isbn,
             cover: b.cover || ''
           });
         });
       } catch (e) {}
     }
     found.sort((a, b) => String(b.pubDate || '').localeCompare(String(a.pubDate || '')));
     cachedNewReleaseItems = found;
     try {
       localStorage.setItem('followedNewReleasesCache', JSON.stringify({ ts: Date.now(), sig, items: found }));
     } catch (e) {}
     if (forceRefresh) {
       const activeCnt = getVisibleNewReleaseItems().length;
       showToast(activeCnt > 0 ? `신간 ${activeCnt}권을 발견했어요!` : '최근 1개월 이내 미소장 신간이 없습니다.', activeCnt > 0 ? 'success' : '');
     }
   } finally {
     isCheckingNewReleases = false;
     renderHomeNewReleaseCard();
   }
 }

 function getVisibleNewReleaseItems() {
   const dismissed = new Set(getDismissedNewReleases());
   const followedSet = new Set(getFollowedAuthors().map(a => a.toLowerCase().replace(/\s+/g, '')));
   return (cachedNewReleaseItems || []).filter(it => {
     const authorKey = String(it.followedAuthor || '').toLowerCase().replace(/\s+/g, '');
     if (followedSet.size > 0 && authorKey && !followedSet.has(authorKey)) return false;
     const key = normalizeIsbn(it.isbn) || it.title;
     if (dismissed.has(key)) return false;
     // 내 서재에 이미 보유한 ISBN 또는 도서 제외
     if (it.isbn && myOwnedBooksIndex.byIsbn.has(normalizeIsbn(it.isbn))) return false;
     if (findOwnedMatch({ bookname: it.title, authors: it.author, isbn13: it.isbn })) return false;
     return true;
   });
 }

 function searchNewReleaseBook(idx) {
   const items = getVisibleNewReleaseItems();
   const b = items[idx];
   if (!b) return;
   const kw = b.isbn || extractMainTitleForSearch(b.title) || b.title;
   document.getElementById('searchInput').value = b.title;
   executeSearch(kw);
 }

 function bookmarkNewReleaseBook(idx) {
   const items = getVisibleNewReleaseItems();
   const b = items[idx];
   if (!b) return;
   const isbn = normalizeIsbn(b.isbn) || ('NEW_' + Date.now());
   const bookmarks = mergeBookmarksWithMeta(safeReadJson('myBookmarks', []));
   if (bookmarks.some(x => String(x.isbn) === String(isbn))) {
     showToast('이미 북마크에 저장된 책입니다.');
     return;
   }
   const newBm = {
      title: b.title,
      isbn,
      cover: normalizeCoverUrl(b.cover),
      keyword: b.title,
      author: b.author || b.followedAuthor || '',
      pubYear: b.pubDate || b.pubYear || '',
      tags: deriveDefaultBookmarkTag(b.kdc || '', b.title || ''),
      description: stripHtmlText(b.description || ''),
      memo: `${b.followedAuthor} 저자 신간`
    };
   bookmarks.push(newBm);
   try { localStorage.setItem('myBookmarks', JSON.stringify(bookmarks)); } catch (e) {}
   loadBookmarks(false);
   sendSheetPost({ action: 'add', book: newBm }).catch(() => {});
   showToast(`'${b.title}' 북마크에 저장했어요.`, 'success');
 }

 function renderHomeNewReleaseCard() {
   const card = document.getElementById('homeNewReleaseCard');
   if (!card) return;
   const items = getVisibleNewReleaseItems();
   if (isSearchActive || items.length === 0) {
     card.classList.add('hidden');
     card.innerHTML = '';
     return;
   }
   card.classList.remove('hidden');
   const firstTitle = items[0].title;
   const previewLine = items.length === 1 ? `『${firstTitle}』` : `『${firstTitle}』 외 ${items.length - 1}권`;

   const rowsHtml = items.slice(0, 6).map((b, idx) => {
     const dismissKey = escapeHtml(normalizeIsbn(b.isbn) || b.title).replace(/'/g, "\\'");
     return `
       <div class="new-rel-row clickable" onclick="searchNewReleaseBook(${idx})">
         <button type="button" class="new-rel-dismiss-x" onclick="event.stopPropagation(); dismissNewRelease('${dismissKey}')" title="숨김" aria-label="숨김"><i data-lucide="x" size="13"></i></button>
         <img class="new-rel-thumb" src="${escapeHtml(normalizeCoverUrl(b.cover))}" alt="" loading="lazy" onerror="this.onerror=null;this.src=NO_COVER_SVG">
         <div class="new-rel-info">
           <p class="new-rel-book-title"><span class="match-pill" style="background:#ffe4e6; color:#e11d38; margin-right:4px;">NEW</span>${escapeHtml(b.title)}</p>
           <p class="new-rel-book-meta">${escapeHtml(b.author || b.followedAuthor)}${b.pubDate ? ' · ' + escapeHtml(b.pubDate) : ''}</p>
         </div>
       </div>
     `;
   }).join('');

   card.innerHTML = `
     <div class="new-rel-header">
       <div class="new-rel-title-wrap">
         <span class="new-rel-bubble" aria-label="관심 작가 신간 ${items.length}권">${PERSON_ICON_SVG}<span>${items.length}</span></span>
         <div class="new-rel-headline">
           <span class="new-rel-headline-main">관심 작가 신간 도착</span>
           <span class="new-rel-headline-sub">${escapeHtml(previewLine)}</span>
         </div>
       </div>
       <div style="display:flex; align-items:center; gap:5px; flex-shrink:0;">
         <button type="button" class="owned-chip-btn" onclick="switchAppTab('authors')" title="관심 작가 탭으로 이동">구독 ${getFollowedAuthors().length}</button>
       </div>
     </div>

     <div class="new-rel-list">${rowsHtml}</div>
   `;
   refreshIcons(card);
 }

/* =========================================================
 * v200: 북마크 멀티 선택 일괄 수정(주제/태그) · 내 서재로 일괄 이동
 * ========================================================= */
async function batchUpdateSelectedBookmarks(addSubject, addTags) {
  const targets = Array.from(bmSelectedIsbns);
  if (targets.length === 0) return;
  const subjs = String(addSubject || '').split(/[,，\n]+/).map(s => s.trim()).filter(Boolean);
  const tags = String(addTags || '').split(/[,，\n#\s]+/).map(s => s.trim()).filter(Boolean);
  if (subjs.length === 0 && tags.length === 0) {
    showToast('추가할 태그를 입력해 주세요.');
    return;
  }
  const current = mergeBookmarksWithMeta(safeReadJson('myBookmarks', []));
  const targetSet = new Set(targets.map(String));
  const updated = current.map(b => {
    if (!targetSet.has(String(b.isbn))) return b;
    const next = Object.assign({}, b);
    if (subjs.length > 0) {
      const mergedS = Array.from(new Set(parseBookmarkSubjects(next.subject).concat(subjs)));
      next.subject = mergedS.join(', ');
    }
    if (tags.length > 0) {
      const mergedT = Array.from(new Set(parseBookmarkTags(next.tags).concat(tags)));
      next.tags = mergedT.join(', ');
    }
    return next;
  });
  safeLocalStorageSet('myBookmarks', JSON.stringify(updated));
  exitBookmarkMultiSelectMode();
  loadBookmarks(false);
  showToast(`북마크 ${targets.length}권을 일괄 수정했습니다.`);
  if (typeof sendSheetPost === 'function') {
    sendSheetPost({
      action: 'batchUpdateBookmarks',
      isbns: targets,
      tags: tags.join(', ')
    }).catch(() => {});
  }
}

async function batchMoveBookmarksToLibrary() {
  const targets = Array.from(bmSelectedIsbns);
  if (targets.length === 0) return;
  if (!(await showAppConfirm(`선택한 북마크 ${targets.length}권을 내 서재로 이동할까요?\n(이동 후 북마크에서 자동 해제됩니다)`, { title: '내 서재로 이동', okText: '이동' }))) return;
  const current = mergeBookmarksWithMeta(safeReadJson('myBookmarks', []));
  const targetSet = new Set(targets.map(String));
  const toMove = current.filter(b => targetSet.has(String(b.isbn)));
  const remaining = current.filter(b => !targetSet.has(String(b.isbn)));

  safeLocalStorageSet('myBookmarks', JSON.stringify(remaining));
  exitBookmarkMultiSelectMode();
  loadBookmarks(false);
  if (typeof syncBottomNavBadges === 'function') syncBottomNavBadges();
  showToast(`${toMove.length}권을 내 서재로 이동 중...`);

  let okCount = 0;
  for (const b of toMove) {
    try {
      const res = await sendSheetPost({
        action: 'moveBookmarkToLibrary',
        isbn: b.isbn,
        removeBookmark: true,
        force: true,
        book: {
          title: b.title || '',
          author: b.author || '',
          pubYear: b.pubYear || '',
          isbn: b.isbn || '',
          subject: b.subject || '',
          tags: b.tags || '',
          memo: b.memo || '',
          cover: b.cover || '',
          description: b.description || '',
          status: '예정'
        }
      });
      if (res && res.addedBook && Array.isArray(myOwnedBooks)) {
        myOwnedBooks.push(res.addedBook);
        okCount++;
      }
    } catch (e) {}
  }
  if (typeof rebuildOwnedBooksIndex === 'function') rebuildOwnedBooksIndex();
  if (typeof updateDuplicateFilterBadge === 'function') updateDuplicateFilterBadge();
  if (typeof renderMyLibraryList === 'function') renderMyLibraryList(true);
  if (typeof renderHomeReadingDashboard === 'function') renderHomeReadingDashboard();
  showToast(`${okCount}권을 내 서재로 이동하고 북마크를 해제했습니다.`);
}

/* =========================================================
 * v203: 북마크 탭 '저자별 보기' (북마크 내 2권 이상 저자 필터)
 * ========================================================= */
let bmActiveAuthorFilter = 'all';

function normalizeBmPrimaryAuthor_(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  s = s.split(/[,，;\/|]/)[0].trim();
  s = s.replace(/^(?:지은이|저자|글\s*[·・\/]?\s*그림|글|그림|엮은이|엮음|편저자|편저|원작자|원작|감수|해설|옮긴이|역자)\s*[:：]\s*/g, '').trim();
  s = s.replace(/\s*\((?:지은이|지음|저자|저|글|그림|엮은이|엮음|편저|원작|감수|옮김|역)\)\s*/g, ' ').trim();
  let prev = '';
  while (s !== prev) {
    prev = s;
    s = s.replace(/\s+(?:지음|지은이|저자|저|글|그림|옮김|역|편저|감수|엮음|엮은이|원작|외\s*\d*명?|외)\s*$/g, '').trim();
  }
  return s.replace(/\s+/g, ' ').trim();
}

function selectBookmarkAuthorFilter(authorName) {
  const clean = String(authorName || '').trim();
  if (!clean || clean === 'all' || bmActiveAuthorFilter === clean) bmActiveAuthorFilter = 'all';
  else bmActiveAuthorFilter = clean;
  loadBookmarks(false);
}

function renderBookmarkAuthorFilterBar(bookmarks) {
  const row = document.getElementById('bmAuthorFilterRow');
  const bar = document.getElementById('bmAuthorFilterBar');
  if (!row || !bar) return;

  const counts = new Map();
  const displayMap = new Map();
  (Array.isArray(bookmarks) ? bookmarks : []).forEach(b => {
    const primary = normalizeBmPrimaryAuthor_(b.author);
    if (!primary || primary.length < 2) return;
    const key = primary.toLowerCase().replace(/\s+/g, '');
    counts.set(key, (counts.get(key) || 0) + 1);
    if (!displayMap.has(key)) displayMap.set(key, primary);
  });

  const multi = Array.from(counts.entries())
    .filter(([, cnt]) => cnt >= 2)
    .map(([key, cnt]) => ({ name: displayMap.get(key), count: cnt }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ko'));

  if (multi.length === 0) {
    row.classList.add('hidden');
    if (bmActiveAuthorFilter !== 'all') bmActiveAuthorFilter = 'all';
    return;
  }

  if (bmActiveAuthorFilter !== 'all' && !multi.some(m => m.name === bmActiveAuthorFilter)) {
    bmActiveAuthorFilter = 'all';
  }
  row.classList.remove('hidden');

  let html = `<button type="button" class="bm-tag-filter-chip ${bmActiveAuthorFilter === 'all' ? 'active' : ''}" onclick="selectBookmarkAuthorFilter('all')">전체</button>`;
  multi.forEach(({ name, count }) => {
    const safe = escapeHtml(name).replace(/'/g, "\\'");
    html += `<button type="button" class="bm-tag-filter-chip ${bmActiveAuthorFilter === name ? 'active' : ''}" onclick="selectBookmarkAuthorFilter('${safe}')">${escapeHtml(name)} <span style="opacity:0.7;">${count}</span></button>`;
  });
  bar.innerHTML = html;
}


/* =========================================================
 * v208: 북마크 필터 드로어 (태그 · 저자별) & 저자별 전체보기 버튼 제어
 * ========================================================= */
function getBookmarkMultiAuthorsList(bookmarks) {
  const counts = new Map();
  const displayMap = new Map();
  (Array.isArray(bookmarks) ? bookmarks : []).forEach(b => {
    const primary = normalizeBmPrimaryAuthor_(b.author);
    if (!primary || primary.length < 2) return;
    const key = primary.toLowerCase().replace(/\s+/g, '');
    counts.set(key, (counts.get(key) || 0) + 1);
    if (!displayMap.has(key)) displayMap.set(key, primary);
  });
  return Array.from(counts.entries())
    .filter(([, cnt]) => cnt >= 2)
    .map(([key, cnt]) => ({ name: displayMap.get(key), count: cnt }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ko'));
}

function toggleBmFilterDrawer(forceOpen) {
  const drawer = document.getElementById('bmFilterDrawer');
  const btn = document.getElementById('bmFilterToggleBtn');
  if (!drawer) return;
  const willOpen = typeof forceOpen === 'boolean' ? forceOpen : drawer.classList.contains('hidden');
  drawer.classList.toggle('hidden', !willOpen);
  if (btn) {
    btn.classList.toggle('active', willOpen);
    btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
  }
  if (willOpen) renderBmFilterDrawerContents();
}

function resetBmFilters() {
  bmActiveTagFilter = 'all';
  bmActiveAuthorFilter = 'all';
  loadBookmarks(false);
  renderBmFilterDrawerContents();
}

function updateBmFilterCountBadge() {
  const badge = document.getElementById('bmFilterCountBadge');
  if (!badge) return;
  let cnt = 0;
  if (bmActiveTagFilter && bmActiveTagFilter !== 'all') cnt++;
  if (bmActiveAuthorFilter && bmActiveAuthorFilter !== 'all') cnt++;
  badge.textContent = String(cnt);
  badge.classList.toggle('hidden', cnt === 0);
}

function renderBmFilterDrawerContents() {
  const bms = getBookmarks();
  const tagBox = document.getElementById('bmTagDrawerFilters');
  const auBox = document.getElementById('bmAuthorDrawerFilters');

  if (tagBox) {
    const tagCounts = new Map();
    bms.forEach(b => parseBookmarkTags(b.tags).forEach(t => tagCounts.set(t, (tagCounts.get(t) || 0) + 1)));
    const sorted = Array.from(tagCounts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'));
    let html = `<button type="button" class="ridi-chip ${bmActiveTagFilter === 'all' ? 'active' : ''}" onclick="selectBookmarkTagFilter('all'); renderBmFilterDrawerContents();">전체</button>`;
    sorted.forEach(([t, c]) => {
      const safe = escapeHtml(t).replace(/'/g, "\\'");
      html += `<button type="button" class="ridi-chip ${bmActiveTagFilter === t ? 'active' : ''}" onclick="selectBookmarkTagFilter('${safe}'); renderBmFilterDrawerContents();">#${escapeHtml(t)} (${c})</button>`;
    });
    tagBox.innerHTML = html;
  }

  if (auBox) {
    const multi = getBookmarkMultiAuthorsList(bms);
    let html = `<button type="button" class="ridi-chip ${bmActiveAuthorFilter === 'all' ? 'active' : ''}" onclick="selectBookmarkAuthorFilter('all'); renderBmFilterDrawerContents();">전체</button>`;
    multi.forEach(({ name, count }) => {
      const safe = escapeHtml(name).replace(/'/g, "\\'");
      html += `<button type="button" class="ridi-chip ${bmActiveAuthorFilter === name ? 'active' : ''}" onclick="selectBookmarkAuthorFilter('${safe}'); renderBmFilterDrawerContents();">${escapeHtml(name)} (${count})</button>`;
    });
    auBox.innerHTML = html;
  }
}

const _v208OrigRenderBmAuthorBar = typeof renderBookmarkAuthorFilterBar === 'function' ? renderBookmarkAuthorFilterBar : null;
if (_v208OrigRenderBmAuthorBar) {
  renderBookmarkAuthorFilterBar = function(bookmarks) {
    const res = _v208OrigRenderBmAuthorBar.call(this, bookmarks);
    const bar = document.getElementById('bmAuthorFilterBar');
    const expBtn = document.getElementById('bmAuthorExpandBtn');
    if (bar && expBtn) {
      const cnt = bar.querySelectorAll('.bm-tag-filter-chip').length;
      const show = cnt >= 4 || bar.scrollWidth > bar.clientWidth + 4;
      expBtn.classList.toggle('hidden', !show);
    }
    updateBmFilterCountBadge();
    const drawer = document.getElementById('bmFilterDrawer');
    if (drawer && !drawer.classList.contains('hidden')) renderBmFilterDrawerContents();
    return res;
  };
}
