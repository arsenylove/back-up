/* =========================================================
   글 커미션 아카이브 — 동작 스크립트
   (보통은 이 파일을 고칠 필요 없어요. 글 추가는 works.js에서!)
   ========================================================= */

const SITE = window.SITE || {};
const WORKS = (window.WORKS || []).filter(w => w && w.id && w.file);
// PDF 뷰어 엔진(PDF.js)은 인터넷(CDN)에서 불러와요 → 저장소에 따로 올릴 필요 없음
const PDFJS_VER = "6.2.108";
const PDFJS_DIR = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VER}/`;

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const workById = id => WORKS.find(w => w.id === id);

/* ---------- 저장소 (브라우저 localStorage) ---------- */
const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch { toast("브라우저 저장 공간에 저장하지 못했어요"); }
  },
};
const EX_KEY = "ca-excerpts";
const getExcerpts = () => store.get(EX_KEY, []);
const setExcerpts = list => { store.set(EX_KEY, list); updateCounts(); };
const opt = {
  get cite() { return store.get("ca-opt-cite", true); },
  set cite(v) { store.set("ca-opt-cite", !!v); },
  get join() { return store.get("ca-opt-join", true); },
  set join(v) { store.set("ca-opt-join", !!v); },
};

/* ---------- 텍스트 정리 ---------- */
// PDF에서 드래그하면 줄 끝마다 줄바꿈이 들어가요.
// '줄바꿈 정리'가 켜져 있으면 문장 중간에서 끊긴 줄은 이어 붙이고, 문장이 끝난 줄바꿈만 남겨요.
//
// 줄 잇는 방식(wrap)
//  - "word": 줄이 항상 띄어쓰기 자리에서 끊긴 PDF (워드·구글 문서 등) → 띄어쓰기 넣고 이음
//  - "char": 단어 중간에서도 줄이 끊긴 PDF (한글 HWP 기본값) → 띄울지 붙일지 추측해서 이음
const SENT_END = /[.!?。…~”"’'」』)\]】>＊*]/;
const HANGUL = /[\uAC00-\uD7A3]/;
const NEVER_START = "었았였겠렸셨겼을를은는의에께랑며냐죠";            // 단어 첫 글자로 거의 안 오는 글자
const WORD_END = "은는이가을를에의도고며서다게지요로와과만까라면데한된던든할야니죠듯인어아";  // 단어 끝에 자주 오는 글자
const strip = w => w.replace(/^[^\uAC00-\uD7A3A-Za-z0-9]+|[^\uAC00-\uD7A3A-Za-z0-9]+$/g, "");

function needSpace(prevLine, nextLine, mode, vocab) {
  const a = prevLine.slice(-1), b = nextLine[0];
  if (mode !== "char" || !HANGUL.test(a) || !HANGUL.test(b)) return true;
  const A = strip(prevLine.split(/\s+/).pop()), B = strip(nextLine.split(/\s+/)[0]);
  if (vocab?.size && A && B) {
    if (vocab.has(A + B)) return false;              // 붙인 단어가 글 안에 있으면 붙임
    if (vocab.has(A) && vocab.has(B)) return true;   // 따로따로 있으면 띄움
  }
  if (NEVER_START.includes(b)) return false;
  if (A.length === 1) return !!vocab?.has(A) && (vocab.has(B) || B.length >= 3); // 한 글자 조각은 신중하게
  if ((a.charCodeAt(0) - 0xAC00) % 28 === 8) return true; // 'ㄹ' 받침(할·갈·굶길…)으로 끝나면 띄움
  return WORD_END.includes(a);
}

function cleanText(raw, join = opt.join, mode = reader.wrap, vocab = reader.vocab) {
  let t = String(raw)
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!join) return t;
  const lines = t.split("\n");
  let out = lines[0] ?? "";
  for (let i = 1; i < lines.length; i++) {
    const prev = lines[i - 1], cur = lines[i];
    if (!prev || !cur || SENT_END.test(prev.slice(-1))) out += "\n" + cur;
    else out += (needSpace(prev, cur, mode, vocab) ? " " : "") + cur;
  }
  return out.replace(/ {2,}/g, " ");
}

function citeLine(ex) { return `— ${ex.workTitle}${ex.page ? `, p.${ex.page}` : ""}`; }
function excerptToText(ex, withCite = opt.cite) { return withCite ? `${ex.text}\n${citeLine(ex)}` : ex.text; }

/* ---------- 토스트 ---------- */
let toastTimer;
function toast(msg, action) {
  const el = $("#toast");
  el.innerHTML = esc(msg);
  if (action) {
    const b = document.createElement("button");
    b.textContent = action.label;
    b.style.cssText = "margin-left:12px;border:0;background:none;color:inherit;font-weight:700;text-decoration:underline;cursor:pointer;pointer-events:auto";
    b.onclick = () => { action.run(); el.classList.remove("show"); };
    el.append(b);
    el.style.pointerEvents = "auto";
  } else el.style.pointerEvents = "none";
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), action ? 4500 : 1800);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.cssText = "position:fixed;opacity:0";
    document.body.append(ta); ta.select();
    document.execCommand("copy"); ta.remove();
  }
  toast("복사했어요");
}

function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const safeName = s => String(s).replace(/[\\/:*?"<>|]/g, "").slice(0, 40);

/* =========================================================
   라우터
   ========================================================= */
function parseHash() {
  const h = location.hash.replace(/^#\/?/, "");
  const [path, qs] = h.split("?");
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  return { parts, q: new URLSearchParams(qs || "") };
}

function show(id) {
  $$(".view").forEach(v => (v.hidden = v.id !== id));
}

function route() {
  hideSelMenu();
  const { parts, q } = parseHash();
  if (parts[0] === "read" && parts[1]) {
    const w = workById(parts[1]);
    if (!w) { location.hash = "#/"; return; }
    show("view-reader");
    openReader(w, parseInt(q.get("p"), 10) || null, q.get("ex"));
  } else if (parts[0] === "excerpts") {
    show("view-excerpts");
    document.title = `발췌함 · ${SITE.title || "아카이브"}`;
    renderExcerptsPage(q.get("w") || "");
  } else {
    show("view-home");
    document.title = SITE.title || "글 커미션 아카이브";
    renderHome();
  }
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);

function updateCounts() {
  const all = getExcerpts();
  $("#excerpt-count-home").textContent = all.length;
  const cur = reader.work ? all.filter(e => e.workId === reader.work.id).length : 0;
  $("#excerpt-count-reader").textContent = cur;
}

/* =========================================================
   목록 화면
   ========================================================= */
const home = { query: "", tag: "", sort: "new", inited: false };

function initHome() {
  $("#site-title").textContent = SITE.title || "글 커미션 아카이브";
  $("#site-subtitle").textContent = SITE.subtitle || "";
  $("#site-desc").textContent = SITE.description || "";
  const foot = $("#site-foot");
  foot.innerHTML = `<span>© ${esc(SITE.author || "")} · 무단 전재 및 재배포 금지</span>` +
    (SITE.contact ? `<a href="${esc(SITE.contact)}" target="_blank" rel="noopener">연락하기</a>` : "");

  $("#search").addEventListener("input", debounce(e => { home.query = e.target.value.trim().toLowerCase(); renderList(); }, 120));
  $("#sort").addEventListener("change", e => { home.sort = e.target.value; renderList(); });
  home.inited = true;
}

function renderHome() {
  if (!home.inited) initHome();
  const tags = [...new Set(WORKS.filter(w => !w.hidden).flatMap(w => w.tags || []))];
  const row = $("#tag-row");
  row.innerHTML = tags.length
    ? [`<button class="tag ${home.tag ? "" : "on"}" data-tag="">전체</button>`,
       ...tags.map(t => `<button class="tag ${home.tag === t ? "on" : ""}" data-tag="${esc(t)}">#${esc(t)}</button>`)].join("")
    : "";
  row.onclick = e => {
    const b = e.target.closest(".tag"); if (!b) return;
    home.tag = b.dataset.tag; renderHome();
  };
  renderList();
  updateCounts();
}

function renderList() {
  let list = WORKS.filter(w => !w.hidden);
  if (home.tag) list = list.filter(w => (w.tags || []).includes(home.tag));
  if (home.query) list = list.filter(w =>
    [w.title, w.client, w.type, w.summary, ...(w.tags || [])].join(" ").toLowerCase().includes(home.query));
  list.sort((a, b) =>
    home.sort === "title" ? String(a.title).localeCompare(String(b.title), "ko")
    : home.sort === "old" ? String(a.date).localeCompare(String(b.date))
    : String(b.date).localeCompare(String(a.date)));

  $("#result-count").textContent = `${list.length}편`;
  const ul = $("#work-list");
  if (!list.length) { ul.innerHTML = `<li class="empty">${WORKS.length ? "검색 결과가 없어요" : "아직 올린 글이 없어요"}</li>`; return; }
  const exCount = getExcerpts().reduce((m, e) => (m[e.workId] = (m[e.workId] || 0) + 1, m), {});
  ul.innerHTML = list.map(w => `
    <li><a class="work-card" href="#/read/${encodeURIComponent(w.id)}">
      <span class="w-type">${esc(w.type || "")}</span>
      <span class="w-date">${esc(w.date || "")}</span>
      <h3>${esc(w.title)}</h3>
      ${w.summary ? `<p class="w-sum">${esc(w.summary)}</p>` : ""}
      <div class="w-foot">
        ${w.client ? `<span>${esc(w.client)} 님 신청</span>` : ""}
        ${w.length ? `<span>${esc(w.length)}</span>` : ""}
        ${exCount[w.id] ? `<span>발췌 ${exCount[w.id]}</span>` : ""}
        ${(w.tags || []).length ? `<span class="w-tags">${w.tags.map(t => `<span>#${esc(t)}</span>`).join("")}</span>` : ""}
      </div>
    </a></li>`).join("");
}

/* =========================================================
   PDF 뷰어
   ========================================================= */
let pdfjs = null;
async function loadPdfjs() {
  if (pdfjs) return pdfjs;
  pdfjs = await import(PDFJS_DIR + "legacy/build/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_DIR + "legacy/build/pdf.worker.min.mjs";
  return pdfjs;
}

const reader = {
  work: null, doc: null, pages: [], gen: 0,
  zoom: 1, baseScale: 1, scale: 1, observer: null, lastWidth: 0,
  wrap: "word", vocab: null,
};
const pagesEl = $("#pages");

async function openReader(work, page, exId) {
  document.title = `${work.title} · ${SITE.title || "아카이브"}`;
  $("#reader-title").textContent = work.title;
  $("#reader-meta").textContent = [work.type, work.client && `${work.client} 님 신청`, work.date, work.length].filter(Boolean).join(" · ");
  const dl = $("#download-btn");
  dl.hidden = SITE.allowDownload === false;
  dl.href = work.file;
  dl.setAttribute("download", `${safeName(work.title)}.pdf`);
  const target = page || store.get("ca-last-page", {})[work.id] || 1;

  // 이미 열려 있는 글이면 페이지 이동만
  if (reader.work?.id === work.id && reader.doc) {
    renderDrawer(exId);
    goToPage(target);
    return;
  }

  reader.work = work;
  updateCounts();
  renderDrawer(exId);
  if (reader.doc) { try { await reader.doc.destroy(); } catch {} reader.doc = null; }
  reader.pages = []; reader.zoom = 1;
  pagesEl.innerHTML = `<div class="loading" id="reader-loading">불러오는 중…</div>`;

  try {
    const lib = await loadPdfjs();
    const task = lib.getDocument({
      url: new URL(work.file, location.href).href,
      cMapUrl: PDFJS_DIR + "cmaps/",
      cMapPacked: true,
      standardFontDataUrl: PDFJS_DIR + "standard_fonts/",
      wasmUrl: PDFJS_DIR + "wasm/",
      iccUrl: PDFJS_DIR + "iccs/",
    });
    const doc = await task.promise;
    if (reader.work !== work) { doc.destroy(); return; } // 그 사이 다른 글로 이동함
    reader.doc = doc;
    reader.vocab = null;
    reader.wrap = work.wrap && work.wrap !== "auto" ? work.wrap : "word";
    if (!work.wrap || work.wrap === "auto") {
      // 한글(HWP)로 만든 PDF는 단어 중간에서 줄이 끊기는 경우가 많아서 자동으로 "char" 방식 사용
      doc.getMetadata().then(({ info }) => {
        if (reader.doc === doc && /hwp|hancom|한컴/i.test(`${info?.Creator || ""} ${info?.Producer || ""}`)) reader.wrap = "char";
      }).catch(() => {});
    }
    buildVocab(doc);
    const pdfPages = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => doc.getPage(i + 1)));
    reader.pages = pdfPages.map((p, i) => ({ num: i + 1, page: p, el: null, state: null, task: null }));
    $("#page-total").textContent = doc.numPages;
    $("#page-input").max = doc.numPages;
    layout();
    goToPage(Math.min(target, doc.numPages), false);
  } catch (err) {
    console.error(err);
    pagesEl.innerHTML = `<div class="loading error">PDF를 불러오지 못했어요.<br><small>${esc(work.file)} 경로를 확인해 주세요.</small></div>`;
  }
}

// 글 전체에서 단어 목록을 모아 둠 (줄 끝에서 끊긴 단어를 붙일지 띄울지 판단할 때 사용)
async function buildVocab(doc) {
  const vocab = new Set();
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      for (const it of tc.items) {
        const words = (it.str || "").split(/\s+/).filter(Boolean);
        // 줄의 첫 단어·마지막 단어는 잘린 조각일 수 있어서 제외
        words.slice(1, -1).forEach(w => { const x = strip(w); if (x) vocab.add(x); });
      }
    }
  } catch { return; }
  if (reader.doc === doc) reader.vocab = vocab;
}

function computeBaseScale() {
  const first = reader.pages[0]?.page;
  if (!first) return 1;
  const w = first.getViewport({ scale: 1 }).width;
  const avail = pagesEl.clientWidth - (window.innerWidth <= 720 ? 12 : 48);
  return Math.max(0.3, Math.min(Math.min(avail, 860) / w, 1.8)); // 화면 폭에 맞추되 너무 커지지 않게 (최대 860px)
}

function layout() {
  const keep = currentPagePosition();
  reader.gen++;
  reader.observer?.disconnect();
  reader.pages.forEach(p => { try { p.task?.cancel(); } catch {} p.state = null; p.task = null; });

  reader.baseScale = computeBaseScale();
  reader.scale = reader.baseScale * reader.zoom;
  reader.lastWidth = pagesEl.clientWidth;

  const frag = document.createDocumentFragment();
  for (const p of reader.pages) {
    const vp = p.page.getViewport({ scale: reader.scale });
    const el = document.createElement("div");
    el.className = "page";
    el.dataset.page = p.num;
    el.style.width = `${Math.floor(vp.width)}px`;
    el.style.height = `${Math.floor(vp.height)}px`;
    el.style.setProperty("--scale-factor", reader.scale);
    el.style.setProperty("--total-scale-factor", reader.scale);
    el.innerHTML = `<span class="pnum">${p.num}</span>`;
    p.el = el;
    frag.append(el);
  }
  pagesEl.replaceChildren(frag);

  reader.observer = new IntersectionObserver(entries => {
    for (const en of entries) if (en.isIntersecting) renderPage(reader.pages[en.target.dataset.page - 1]);
  }, { root: pagesEl, rootMargin: "800px 0px" });
  reader.pages.forEach(p => reader.observer.observe(p.el));

  if (keep) restorePagePosition(keep);
}

async function renderPage(p) {
  if (!p || p.state) return;
  const gen = reader.gen;
  p.state = "rendering";
  const vp = p.page.getViewport({ scale: reader.scale });
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(vp.width * dpr);
  canvas.height = Math.floor(vp.height * dpr);
  const ctx = canvas.getContext("2d");
  try {
    p.task = p.page.render({
      canvasContext: ctx, canvas, viewport: vp,
      transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null,
    });
    await p.task.promise;
    if (gen !== reader.gen) return;
    p.el.prepend(canvas);

    // 텍스트 레이어: 캔버스 위에 투명한 글자를 겹쳐서 드래그·복사가 되게 함
    const tl = document.createElement("div");
    tl.className = "textLayer";
    const textLayer = new pdfjs.TextLayer({
      textContentSource: p.page.streamTextContent({ includeMarkedContent: true, disableNormalization: true }),
      container: tl,
      viewport: vp,
    });
    await textLayer.render();
    if (gen !== reader.gen) return;
    const end = document.createElement("div");
    end.className = "endOfContent";
    tl.append(end);
    tl.addEventListener("pointerdown", () => tl.classList.add("selecting"));
    p.el.append(tl);
    p.state = "done";
  } catch (err) {
    if (err?.name !== "RenderingCancelledException") console.error(err);
    if (gen === reader.gen) p.state = null;
  }
}
document.addEventListener("pointerup", () => $$(".textLayer.selecting").forEach(t => t.classList.remove("selecting")));

/* 현재 페이지 계산 / 이동 */
function currentPagePosition() {
  if (!reader.pages.length || !reader.pages[0].el?.isConnected) return null;
  const top = pagesEl.scrollTop + 1;
  for (const p of reader.pages) {
    const el = p.el;
    if (el.offsetTop + el.offsetHeight > top) {
      return { num: p.num, frac: Math.max(0, (top - el.offsetTop) / el.offsetHeight) };
    }
  }
  return { num: reader.pages.length, frac: 0 };
}
function restorePagePosition({ num, frac }) {
  const el = reader.pages[num - 1]?.el;
  if (el) pagesEl.scrollTop = el.offsetTop + el.offsetHeight * frac - 1;
}
function goToPage(n, smooth = true) {
  n = Math.max(1, Math.min(n, reader.pages.length));
  const el = reader.pages[n - 1]?.el;
  if (!el) return;
  pagesEl.scrollTo({ top: el.offsetTop - 12, behavior: smooth ? "smooth" : "auto" });
  setPageIndicator(n);
}
function setPageIndicator(n) {
  const input = $("#page-input");
  if (document.activeElement !== input) input.value = n;
}

const onReaderScroll = debounce(() => {
  if (!reader.work || !reader.pages.length) return;
  const pos = currentPagePosition();
  if (!pos) return;
  // 화면 가운데쯤 보이는 페이지를 현재 페이지로
  const mid = pagesEl.scrollTop + pagesEl.clientHeight * 0.35;
  const cur = reader.pages.find(p => p.el.offsetTop + p.el.offsetHeight > mid) || reader.pages.at(-1);
  setPageIndicator(cur.num);
  const last = store.get("ca-last-page", {});
  last[reader.work.id] = cur.num;
  store.set("ca-last-page", last);
}, 150);
pagesEl.addEventListener("scroll", () => { onReaderScroll(); hideSelMenu(); });

$("#page-input").addEventListener("change", e => goToPage(parseInt(e.target.value, 10) || 1));
$("#page-input").addEventListener("keydown", e => { if (e.key === "Enter") e.target.blur(); });

function setZoom(z) {
  reader.zoom = Math.max(0.5, Math.min(3, Math.round(z * 100) / 100));
  if (reader.pages.length) layout();
}
$("#zoom-in").addEventListener("click", () => setZoom(reader.zoom + 0.15));
$("#zoom-out").addEventListener("click", () => setZoom(reader.zoom - 0.15));
$("#zoom-fit").addEventListener("click", () => setZoom(1));

window.addEventListener("resize", debounce(() => {
  if ($("#view-reader").hidden || !reader.pages.length) return;
  if (Math.abs(pagesEl.clientWidth - reader.lastWidth) > 30) layout();
}, 200));

/* =========================================================
   드래그 메뉴 (복사 / 발췌)
   ========================================================= */
const selMenu = $("#sel-menu");
const isTouch = matchMedia("(pointer: coarse)").matches;

function getPdfSelection() {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  if (!pagesEl.contains(range.commonAncestorContainer)) return null;
  const raw = sel.toString();
  if (!raw.trim()) return null;
  const node = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
  const pageEl = node?.closest(".page");
  return { raw, range, page: pageEl ? +pageEl.dataset.page : null };
}

function hideSelMenu() { selMenu.hidden = true; }

const updateSelMenu = debounce(() => {
  if ($("#view-reader").hidden) return hideSelMenu();
  const s = getPdfSelection();
  if (!s) return hideSelMenu();
  const rects = [...s.range.getClientRects()].filter(r => r.width > 0 && r.height > 0);
  if (!rects.length) return hideSelMenu();
  const first = rects[0], last = rects.at(-1);
  selMenu.hidden = false;
  const mh = selMenu.offsetHeight || 40;
  const bodyRect = pagesEl.getBoundingClientRect();
  let x, y;
  if (isTouch || first.top - mh - 10 < bodyRect.top) {
    // 모바일은 기본 메뉴와 겹치지 않게 선택 영역 아래쪽에
    x = (last.left + last.right) / 2; y = last.bottom + 12;
  } else {
    x = (first.left + first.right) / 2; y = first.top - mh - 8;
  }
  const mw = selMenu.offsetWidth || 120;
  x = Math.max(mw / 2 + 8, Math.min(window.innerWidth - mw / 2 - 8, x));
  y = Math.max(bodyRect.top + 4, Math.min(window.innerHeight - mh - 8, y));
  selMenu.style.left = `${x}px`;
  selMenu.style.top = `${y}px`;
}, 160);
document.addEventListener("selectionchange", updateSelMenu);

// 메뉴를 눌러도 선택이 풀리지 않게
selMenu.addEventListener("pointerdown", e => e.preventDefault());
selMenu.addEventListener("mousedown", e => e.preventDefault());
selMenu.addEventListener("click", e => {
  const act = e.target.closest("button")?.dataset.act;
  const s = getPdfSelection();
  if (!act || !s) return;
  const text = cleanText(s.raw);
  if (act === "copy") copyText(text);
  if (act === "excerpt") addExcerpt(text, s.page);
  window.getSelection().removeAllRanges();
  hideSelMenu();
});

// Ctrl+C / 길게 눌러 복사할 때도 줄바꿈 정리 적용
pagesEl.addEventListener("copy", e => {
  const s = getPdfSelection();
  if (!s || !e.clipboardData) return;
  e.clipboardData.setData("text/plain", cleanText(s.raw));
  e.preventDefault();
});

/* =========================================================
   발췌
   ========================================================= */
function addExcerpt(text, page) {
  if (!text) return;
  const w = reader.work;
  const list = getExcerpts();
  if (list.some(e => e.workId === w.id && e.text === text)) { toast("이미 발췌한 문장이에요"); return; }
  const ex = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    workId: w.id, workTitle: w.title, page, text, createdAt: new Date().toISOString(),
  };
  list.push(ex);
  setExcerpts(list);
  renderDrawer(ex.id);
  toast("발췌함에 담았어요", { label: "보기", run: () => openDrawer(true) });
}

function removeExcerpt(id, rerender) {
  const list = getExcerpts();
  const idx = list.findIndex(e => e.id === id);
  if (idx < 0) return;
  const [removed] = list.splice(idx, 1);
  setExcerpts(list);
  rerender();
  toast("삭제했어요", { label: "되돌리기", run: () => { const l = getExcerpts(); l.splice(idx, 0, removed); setExcerpts(l); rerender(); } });
}

function excerptCard(ex, { showTitle = false } = {}) {
  const href = `#/read/${encodeURIComponent(ex.workId)}?p=${ex.page || 1}&ex=${ex.id}`;
  return `<li class="ex-card" data-id="${esc(ex.id)}">
    <p class="ex-text">${esc(ex.text)}</p>
    <p class="ex-src">${showTitle ? `${esc(ex.workTitle)} · ` : ""}<a href="${href}" data-act="goto">${ex.page ? `p.${ex.page}` : "본문"}로 이동</a> · ${new Date(ex.createdAt).toLocaleDateString("ko-KR")}</p>
    <div class="ex-actions">
      <button type="button" data-act="copy">복사</button>
      <button type="button" data-act="image">이미지로 저장</button>
      <button type="button" data-act="delete" class="danger">삭제</button>
    </div>
  </li>`;
}

function bindExcerptActions(ul, rerender) {
  ul.onclick = e => {
    const btn = e.target.closest("[data-act]");
    const card = e.target.closest(".ex-card");
    if (!btn || !card) return;
    const ex = getExcerpts().find(x => x.id === card.dataset.id);
    if (!ex) return;
    const act = btn.dataset.act;
    if (act === "goto") {
      // 같은 글 안에서는 페이지만 이동
      if (reader.work?.id === ex.workId && !$("#view-reader").hidden) { e.preventDefault(); goToPage(ex.page || 1); if (window.innerWidth <= 720) openDrawer(false); }
      return;
    }
    if (act === "copy") copyText(excerptToText(ex));
    if (act === "image") excerptImage(ex);
    if (act === "delete") removeExcerpt(ex.id, rerender);
  };
}

/* 뷰어 옆 서랍 */
function openDrawer(open) {
  $("#drawer").classList.toggle("open", open);
  $("#drawer-toggle").classList.toggle("on", open);
  setTimeout(() => { if (reader.pages.length && Math.abs(pagesEl.clientWidth - reader.lastWidth) > 30) layout(); }, 0);
}
$("#drawer-toggle").addEventListener("click", () => openDrawer(!$("#drawer").classList.contains("open")));
$("#drawer-close").addEventListener("click", () => openDrawer(false));

function renderDrawer(flashId) {
  const ul = $("#drawer-list");
  const list = getExcerpts().filter(e => e.workId === reader.work?.id).sort((a, b) => (a.page || 0) - (b.page || 0));
  ul.innerHTML = list.length ? list.map(ex => excerptCard(ex)).join("") : `<li class="ex-empty">아직 발췌한 문장이 없어요</li>`;
  bindExcerptActions(ul, () => renderDrawer());
  updateCounts();
  if (flashId) {
    const card = ul.querySelector(`[data-id="${CSS.escape(flashId)}"]`);
    if (card) { card.classList.add("flash"); card.scrollIntoView({ block: "nearest" }); }
  }
}

/* 발췌함 페이지 */
function renderExcerptsPage(filter) {
  const all = getExcerpts();
  const ids = [...new Set(all.map(e => e.workId))];
  const sel = $("#ex-filter");
  sel.innerHTML = `<option value="">전체 (${all.length})</option>` +
    ids.map(id => {
      const title = workById(id)?.title || all.find(e => e.workId === id).workTitle;
      return `<option value="${esc(id)}">${esc(title)} (${all.filter(e => e.workId === id).length})</option>`;
    }).join("");
  sel.value = ids.includes(filter) ? filter : "";
  sel.onchange = () => renderExcerptsPage(sel.value);

  $("#opt-cite").checked = opt.cite;
  $("#opt-cite").onchange = e => (opt.cite = e.target.checked);
  $("#opt-join").checked = opt.join;
  $("#opt-join").onchange = e => (opt.join = e.target.checked);

  const shown = all.filter(e => !sel.value || e.workId === sel.value);
  const ul = $("#ex-list");
  if (!shown.length) {
    ul.innerHTML = `<li class="ex-empty">발췌한 문장이 없어요.<br>글을 읽다가 드래그하고 <b>발췌</b>를 눌러 보세요.</li>`;
  } else {
    const groups = {};
    shown.forEach(e => (groups[e.workId] ||= []).push(e));
    ul.innerHTML = Object.entries(groups).map(([id, items]) => {
      items.sort((a, b) => (a.page || 0) - (b.page || 0));
      const title = workById(id)?.title || items[0].workTitle;
      return `<li class="group-title"><span>${esc(title)}</span>${workById(id) ? `<a href="#/read/${encodeURIComponent(id)}">글 열기 →</a>` : ""}</li>` +
        items.map(ex => excerptCard(ex)).join("");
    }).join("");
  }
  bindExcerptActions(ul, () => renderExcerptsPage(sel.value));
  updateCounts();

  const asText = () => shown.map(ex => excerptToText(ex)).join("\n\n");
  $("#ex-copy-all").onclick = () => shown.length ? copyText(asText()) : toast("복사할 발췌가 없어요");
  $("#ex-export").onclick = () => {
    if (!shown.length) return toast("저장할 발췌가 없어요");
    const name = sel.value ? `발췌_${safeName(workById(sel.value)?.title || sel.value)}.txt` : "발췌_전체.txt";
    download(new Blob([shown.map(ex => excerptToText(ex, true)).join("\n\n")], { type: "text/plain;charset=utf-8" }), name);
  };
}

/* ---------- 발췌 이미지 카드 ---------- */
async function excerptImage(ex) {
  const serif = `"Noto Serif KR", "Nanum Myeongjo", serif`;
  try { await Promise.all([document.fonts.load(`400 40px "Noto Serif KR"`), document.fonts.load(`600 40px "Noto Serif KR"`)]); } catch {}
  const W = 1080, PAD = 110, FS = 38, LH = 70, maxW = W - PAD * 2;
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d");
  ctx.font = `400 ${FS}px ${serif}`;

  // 줄 나누기: 띄어쓰기 기준, 한 단어가 너무 길면 글자 단위
  const lines = [];
  for (const para of ex.text.split("\n")) {
    if (!para.trim()) { lines.push(""); continue; }
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      if (!word) continue;
      const test = line + word;
      if (ctx.measureText(test).width <= maxW) { line = test; continue; }
      if (line.trim()) { lines.push(line.trimEnd()); line = ""; }
      if (/^\s+$/.test(word)) continue;
      for (const ch of word) {
        if (ctx.measureText(line + ch).width > maxW) { lines.push(line); line = ""; }
        line += ch;
      }
    }
    if (line.trim()) lines.push(line.trimEnd());
  }

  const H = Math.max(W, PAD + 120 + lines.length * LH + 150 + PAD);
  c.width = W; c.height = H;
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#e8e8e8"; ctx.lineWidth = 2; ctx.strokeRect(40, 40, W - 80, H - 80);
  const blockH = lines.length * LH;
  let y = Math.max(PAD + 120, (H - blockH) / 2 - 30);
  ctx.fillStyle = "#1a1a1a";
  ctx.font = `600 120px ${serif}`;
  ctx.textBaseline = "top";
  ctx.fillText("“", PAD - 10, y - 110);

  ctx.fillStyle = "#1a1a1a";
  ctx.font = `400 ${FS}px ${serif}`;
  for (const l of lines) { ctx.fillText(l, PAD, y + (LH - FS) / 2); y += LH; }

  y += 50;
  ctx.fillStyle = "#1a1a1a"; ctx.fillRect(PAD, y, 60, 3);
  ctx.fillStyle = "#555555";
  ctx.font = `600 28px ${serif}`;
  ctx.fillText(`${ex.workTitle}${ex.page ? `  ·  p.${ex.page}` : ""}`, PAD, y + 26);
  ctx.font = `400 22px ${serif}`;
  ctx.fillStyle = "#a0a0a0";
  ctx.textAlign = "right";
  ctx.fillText(SITE.author || SITE.title || "", W - PAD, H - PAD + 20);

  c.toBlob(b => { if (b) { download(b, `발췌_${safeName(ex.workTitle)}_p${ex.page || 0}.png`); toast("이미지를 저장했어요"); } }, "image/png");
}

/* ---------- 시작 ---------- */
updateCounts();
route();
