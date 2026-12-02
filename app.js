/* =========================================================
   글 커미션 아카이브 — 동작 스크립트
   (보통은 이 파일을 고칠 필요 없어요. 글 추가는 works.js에서!)
   ========================================================= */

// 사이트 설정과 글 목록은 works.json에서 불러와요 (없으면 예전 works.js 사용)
let SITE = {};
let WORKS = [];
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
  } else if (parts[0] === "admin") {
    show("view-admin");
    document.title = `관리 · ${SITE.title || "아카이브"}`;
    renderAdmin();
  } else if ((parts[0] === "new" || (parts[0] === "edit" && parts[1])) && isAdmin()) {
    show("view-edit");
    document.title = `글 ${parts[0] === "new" ? "올리기" : "수정"} · ${SITE.title || "아카이브"}`;
    renderEdit(parts[0] === "edit" ? parts[1] : null);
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
  $("#search").addEventListener("input", debounce(e => { home.query = e.target.value.trim().toLowerCase(); renderList(); }, 120));
  $("#sort").addEventListener("change", e => { home.sort = e.target.value; renderList(); });
  home.inited = true;
}

function renderSiteText() {
  $("#site-title").textContent = SITE.title || "글 커미션 아카이브";
  $("#site-subtitle").textContent = SITE.subtitle || "";
  $("#site-desc").textContent = SITE.description || "";
  $("#site-foot").innerHTML = `<span>© ${esc(SITE.author || "")} · 무단 전재 및 재배포 금지</span>` +
    (SITE.contact ? `<a href="${esc(SITE.contact)}" target="_blank" rel="noopener">연락하기</a>` : "") +
    `<span class="ver">${APP_VERSION}</span>`;
  // 관리자 버튼 (이 기기에서 로그인한 저장소 주인에게만 보임)
  $("#admin-actions").hidden = !isAdmin();
}

function renderHome() {
  if (!home.inited) initHome();
  renderSiteText();
  const tags = [...new Set(WORKS.filter(w => !w.hidden || isAdmin()).flatMap(w => w.tags || []))];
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
  let list = WORKS.filter(w => !w.hidden || isAdmin());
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
    <li class="work-item"><a class="work-card" href="#/read/${encodeURIComponent(w.id)}">
      <span class="w-type">${w.hidden ? `<em class="hid">숨김</em> ` : ""}${esc(w.type || "")}</span>
      <span class="w-date">${esc(w.date || "")}</span>
      <h3>${esc(w.title)}</h3>
      ${w.summary ? `<p class="w-sum">${esc(w.summary)}</p>` : ""}
      <div class="w-foot">
        ${w.client ? `<span>커미션주 · ${esc(w.client)}</span>` : ""}
        ${w.length ? `<span>${esc(w.length)}</span>` : ""}
        ${exCount[w.id] ? `<span>발췌 ${exCount[w.id]}</span>` : ""}
        ${(w.tags || []).length ? `<span class="w-tags">${w.tags.map(t => `<span>#${esc(t)}</span>`).join("")}</span>` : ""}
      </div>
    </a>${isAdmin() ? `<a class="edit-btn" href="#/edit/${encodeURIComponent(w.id)}">수정</a>` : ""}</li>`).join("");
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
  // 회색 글씨: 커미션주 (works.js의 client)
  $("#reader-meta").textContent = work.client ? `커미션주 · ${work.client}` : "";
  $("#reader-meta").hidden = !work.client;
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
  if (act === "image") { shot.open(text, reader.work?.title); window.getSelection().removeAllRanges(); return; }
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

/* ---------- 발췌 이미지 만들기 ---------- */
// 선택한 문장(또는 발췌함의 문장)을 인용 카드 PNG로 만들어요.
const shot = (() => {
  const dlg = $("#ss"), cv = $("#ssCv"), ctx = cv.getContext("2d"), note = $("#ssNote");
  const opt = Object.assign({ theme: "dark", ratio: "1:1", align: "justify", size: 0, src: "on" }, store.get("ca-shot", {}));
  if (opt.theme !== "light") opt.theme = "dark";
  const DEF = 40;
  const FONT = '"Pretendard Variable", Pretendard, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  const TH = {
    dark:  { bg: "#000000", fg: "#ffffff", sub: "#a0a0a0" },
    light: { bg: "#ffffff", fg: "#111111", sub: "#666666" },
  };
  let text = "", source = "", lastSize = 0, lineEnds = [], lastFocus = null;
  const p2 = n => String(n).padStart(2, "0");

  const wrap = (str, maxW) => {
    const out = [], NOSTART = /[.,!?;:)\]}」』’”…·~%]/;
    str.split("\n").forEach(p => {
      p = p.replace(/\s+/g, " ").trim();
      if (!p) { out.push(""); return; }
      let line = "";
      Array.from(p).forEach(ch => {
        if (!line && ch === " ") return;
        if (ctx.measureText(line + ch).width > maxW && line && !NOSTART.test(ch)) {
          const cut = line.lastIndexOf(" ");
          if (cut > line.length * .6) { out.push(line.slice(0, cut)); line = line.slice(cut + 1) + ch; }
          else { out.push(line.replace(/\s+$/, "")); line = ch === " " ? "" : ch; }
        } else line += ch;
      });
      out.push(line.replace(/\s+$/, ""));
      lineEnds[out.length - 1] = true;
    });
    return out;
  };

  const draw = () => {
    const W = opt.ratio === "16:9" ? 1920 : 1080;
    const H = opt.ratio === "4:5" ? 1350 : opt.ratio === "9:16" ? 1920 : 1080;
    const T = TH[opt.theme] || TH.dark;
    cv.width = W; cv.height = H;
    ctx.fillStyle = T.bg; ctx.fillRect(0, 0, W, H);
    const pad = 110, size = opt.size || DEF, lh = size * 1.8, cw = W - pad * 2;
    ctx.font = `400 ${size}px ${FONT}`;
    lineEnds = [];
    const txt = text.length > 900 ? text.slice(0, 900) + " …" : text;
    let lines = wrap(txt, cw);
    const showSrc = opt.src === "on" && source, srcH = showSrc ? size * 1.9 : 0;
    const maxL = Math.max(1, Math.floor((H - pad * 2 - srcH) / lh));
    if (lines.length > maxL) { lines = lines.slice(0, maxL); lines[maxL - 1] = lines[maxL - 1].replace(/.{0,2}$/, "") + "…"; }
    lastSize = size;
    const y0 = (H - (lines.length * lh + srcH)) / 2;
    const cx = opt.align === "center" ? W / 2 : pad;
    ctx.textAlign = opt.align === "center" ? "center" : "left";
    ctx.textBaseline = "alphabetic"; ctx.fillStyle = T.fg;
    let ly = y0;
    lines.forEach((l, i) => {
      ly = y0 + lh * (i + 1) - size * .45;
      const last = i === lines.length - 1 || !lines[i + 1] || lineEnds[i];
      if (opt.align !== "justify" || last || !l) { ctx.fillText(l, cx, ly); return; }
      const chs = Array.from(l), sp = chs.length > 1 ? (cw - ctx.measureText(l).width) / (chs.length - 1) : 0;
      if (sp <= 0 || sp > size * .6) { ctx.fillText(l, cx, ly); return; }
      let x = pad;
      chs.forEach(ch => { ctx.fillText(ch, x, ly); x += ctx.measureText(ch).width + sp; });
    });
    if (showSrc) {
      ctx.font = `300 ${Math.round(size * .62)}px ${FONT}`; ctx.fillStyle = T.sub;
      let t1 = source; while (ctx.measureText(t1).width > cw && t1.length > 2) t1 = t1.slice(0, -2) + "…";
      ctx.fillText(t1, cx, ly + size * 1.7);
    }
  };

  const segs = $$(".seg[data-k]", dlg), szV = $("#ssSz");
  const sync = () => segs.forEach(s => { const k = s.dataset.k; $$("button", s).forEach(b => b.setAttribute("aria-pressed", b.dataset.v === opt[k] ? "true" : "false")); });
  const redraw = () => { draw(); szV.textContent = lastSize + "px"; };
  const saveOpt = () => store.set("ca-shot", opt);
  $("#ssMinus").addEventListener("click", () => { opt.size = Math.max(20, (opt.size || lastSize) - 2); saveOpt(); redraw(); });
  $("#ssPlus").addEventListener("click", () => { opt.size = Math.min(110, (opt.size || lastSize) + 2); saveOpt(); redraw(); });
  segs.forEach(s => s.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; opt[s.dataset.k] = b.dataset.v; saveOpt(); sync(); redraw(); }));

  const open = (t, src) => {
    text = t; source = src || "";
    lastFocus = document.activeElement;
    hideSelMenu();
    note.textContent = "선택한 문장이 그대로 들어갑니다. 너무 길면 뒷부분이 …로 줄어듭니다.";
    dlg.hidden = false; document.documentElement.classList.add("ss-open"); sync();
    const go = () => { redraw(); $("#ssX").focus(); };
    if (document.fonts?.load) Promise.all([document.fonts.load('400 40px "Pretendard Variable"'), document.fonts.load('300 26px "Pretendard Variable"')]).then(go, go);
    else go();
  };
  const close = () => { dlg.hidden = true; document.documentElement.classList.remove("ss-open"); lastFocus?.focus?.(); };
  $("#ssX").addEventListener("click", close);
  dlg.addEventListener("click", e => { if (e.target === dlg) close(); });
  addEventListener("keydown", e => { if (e.key === "Escape" && !dlg.hidden) close(); });

  const fname = () => { const n = new Date(); return `excerpt-${n.getFullYear()}${p2(n.getMonth() + 1)}${p2(n.getDate())}-${p2(n.getHours())}${p2(n.getMinutes())}${p2(n.getSeconds())}.png`; };
  $("#ssSave").addEventListener("click", () => {
    cv.toBlob(b => { if (!b) return; download(b, fname()); toast("발췌 이미지 저장됨 · PNG로 내려받았어요"); }, "image/png");
  });
  const cp = $("#ssCopy");
  if (!(navigator.clipboard && window.ClipboardItem)) cp.hidden = true;
  cp.addEventListener("click", () => {
    // 아이패드(사파리)에서도 되도록 Promise 형태로 넘김
    const blob = new Promise(res => cv.toBlob(res, "image/png"));
    navigator.clipboard.write([new ClipboardItem({ "image/png": blob })])
      .then(() => toast("발췌 이미지 저장됨 · 클립보드에 복사했어요"),
            () => { note.textContent = "이 브라우저에서는 복사가 막혀 있어요. PNG 저장을 써 주세요."; });
  });

  return { open };
})();

function excerptImage(ex) { shot.open(ex.text, ex.workTitle); }

/* =========================================================
   관리자 (저장소 주인 전용)
   ---------------------------------------------------------
   GitHub 토큰을 이 기기에만 저장해 두고, GitHub API로 저장소에 직접 저장해요.
   토큰이 없는 방문자에게는 관리 버튼이 보이지 않고, 아무것도 바꿀 수 없어요.
   ========================================================= */
const APP_VERSION = "v1.10";
const GH_API = "https://api.github.com";
const adminStore = {
  get token() { return store.get("ca-gh-token", ""); },
  set token(v) { v ? store.set("ca-gh-token", v) : localStorage.removeItem("ca-gh-token"); },
  get repo() { return store.get("ca-gh-repo", null); },
  set repo(v) { v ? store.set("ca-gh-repo", v) : localStorage.removeItem("ca-gh-repo"); },
};
const isAdmin = () => !!(adminStore.token && adminStore.repo);
let dataSource = { hasJson: false, hasJs: false }; // 저장소에 어떤 데이터 파일이 있는지

function guessRepo() {
  const h = location.hostname;
  if (!h.endsWith(".github.io")) return "";
  const owner = h.split(".")[0];
  const seg = location.pathname.split("/").filter(Boolean)[0];
  return `${owner}/${seg && !/\.html?$/.test(seg) ? seg : h}`;
}

async function gh(path, { method = "GET", body, raw = false, token = adminStore.token, repo = adminStore.repo } = {}) {
  const res = await fetch(`${GH_API}/repos/${repo}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  if (!res.ok) {
    const err = new Error(`GitHub ${res.status}`);
    err.status = res.status;
    try { err.detail = (await res.json()).message; } catch {}
    throw err;
  }
  return raw ? res.text() : res.status === 204 ? null : res.json();
}

const bytesToB64 = bytes => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const textToB64 = t => bytesToB64(new TextEncoder().encode(t));

// 여러 파일을 커밋 하나로 저장 (content: base64, null이면 삭제)
async function ghCommit(files, message) {
  const repoInfo = await gh("");
  const branch = repoInfo.default_branch;
  const ref = await gh(`/git/ref/heads/${encodeURIComponent(branch)}`);
  const head = await gh(`/git/commits/${ref.object.sha}`);
  const tree = [];
  for (const f of files) {
    if (f.content == null) { tree.push({ path: f.path, mode: "100644", type: "blob", sha: null }); continue; }
    const blob = await gh("/git/blobs", { method: "POST", body: { content: f.content, encoding: "base64" } });
    tree.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
  }
  const newTree = await gh("/git/trees", { method: "POST", body: { base_tree: head.tree.sha, tree } });
  const commit = await gh("/git/commits", { method: "POST", body: { message, tree: newTree.sha, parents: [head.sha] } });
  await gh(`/git/refs/heads/${encodeURIComponent(branch)}`, { method: "PATCH", body: { sha: commit.sha } });
}

async function ghExists(path) {
  try { await gh(`/contents/${path}`); return true; } catch (e) { if (e.status === 404) return false; throw e; }
}

/* ---------- 데이터 불러오기 ---------- */
function applyData(d) {
  SITE = d.site || {};
  WORKS = (d.works || []).filter(w => w && w.id && w.file);
  applyFavicon();
}

// 파비콘 (관리 화면에서 바꾼 이미지가 있으면 그걸로)
const DEFAULT_ICON = $("#favicon").getAttribute("href");
function applyFavicon(preview) {
  const href = preview || (SITE.favicon ? `${SITE.favicon}?v=${SITE.faviconVer || 1}` : DEFAULT_ICON);
  $("#favicon").href = href;
  const touch = $("#touch-icon");
  if (SITE.favicon || preview) touch.href = href; else touch.removeAttribute("href");
}

async function loadData() {
  // 관리자는 GitHub에서 바로 읽음 (방금 저장한 내용도 바로 보이게)
  if (isAdmin()) {
    try {
      const txt = await gh("/contents/works.json", { raw: true });
      dataSource = { hasJson: true, hasJs: await ghExists("works.js").catch(() => false) };
      return applyData(JSON.parse(txt));
    } catch (e) {
      if (e.status === 404) dataSource = { hasJson: false, hasJs: await ghExists("works.js").catch(() => false) };
      else if (e.status === 401) toast("GitHub 연결이 만료됐어요. 관리 화면에서 다시 연결해 주세요");
    }
  }
  try {
    const r = await fetch(`works.json?v=${Date.now()}`, { cache: "no-store" });
    if (r.ok) return applyData(await r.json());
  } catch {}
  applyData({ site: window.SITE || {}, works: window.WORKS || [] });
}

async function saveData(extraFiles, message) {
  const data = { site: SITE, works: WORKS };
  const files = [...extraFiles, { path: "works.json", content: textToB64(JSON.stringify(data, null, 2) + "\n") }];
  // 예전 works.js는 처음 저장할 때 정리 (내용은 works.json으로 옮겨짐)
  if (dataSource.hasJs) files.push({ path: "works.js", content: null });
  await ghCommit(files, message);
  dataSource = { hasJson: true, hasJs: false };
}

function busy(btns, on, label) {
  btns.forEach(b => { if (!b) return; if (on) { b.dataset.label = b.textContent; b.textContent = label || "저장 중…"; } else if (b.dataset.label) b.textContent = b.dataset.label; b.disabled = on; });
}
const errMsg = e => e?.status === 401 ? "토큰이 올바르지 않거나 만료됐어요"
  : e?.status === 403 ? "권한이 없어요 (토큰의 Contents 권한을 Read and write로 해 주세요)"
  : e?.status === 404 ? "저장소를 찾을 수 없어요 (저장소 이름과 토큰 권한을 확인해 주세요)"
  : e?.status === 409 || e?.status === 422 ? "저장이 겹쳤어요. 잠시 후 다시 시도해 주세요"
  : "저장하지 못했어요. 인터넷 연결을 확인해 주세요";

// 고른 이미지를 180×180 정사각형 PNG로 바꿈 (가운데 기준으로 잘라냄)
async function imageToIconPng(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const S = 180, c = document.createElement("canvas");
    c.width = c.height = S;
    const w = img.naturalWidth || S, h = img.naturalHeight || S, m = Math.min(w, h);
    c.getContext("2d").drawImage(img, (w - m) / 2, (h - m) / 2, m, m, 0, 0, S, S);
    const blob = await new Promise(r => c.toBlob(r, "image/png"));
    return { dataUrl: c.toDataURL("image/png"), bytes: new Uint8Array(await blob.arrayBuffer()) };
  } finally { URL.revokeObjectURL(url); }
}

/* ---------- 관리 화면 (#/admin) ---------- */
function renderAdmin() {
  const box = $("#admin-box");
  if (!isAdmin()) {
    box.innerHTML = `
      <p class="admin-lead">저장소 주인만 쓸 수 있는 화면이에요. GitHub 토큰을 넣으면 <b>이 기기에서만</b> 글 올리기·수정 버튼이 생겨요.</p>
      <form class="form" id="login-form">
        <label><span>저장소 <small>아이디/저장소이름</small></span><input name="repo" required placeholder="아이디/저장소이름" value="${esc(adminStore.repo || guessRepo())}" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
        <label>GitHub 토큰<input name="token" type="password" required placeholder="github_pat_…" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
        <button class="btn-main wide" type="submit">연결하기</button>
        <p class="form-note">토큰 만드는 법은 README의 「관리자 기능 켜기」를 봐 주세요. 토큰은 이 기기의 브라우저에만 저장되고, 사이트에 올라가지 않아요.</p>
      </form>`;
    $("#login-form").onsubmit = async e => {
      e.preventDefault();
      const f = e.target, btn = f.querySelector("button");
      const repo = f.repo.value.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\/$/, "");
      const token = f.token.value.trim();
      busy([btn], true, "확인 중…");
      try {
        const info = await gh("", { token, repo });
        if (!info.permissions?.push) throw Object.assign(new Error(), { status: 403 });
        adminStore.token = token; adminStore.repo = repo;
        await loadData();
        toast("연결했어요");
        location.hash = "#/";
      } catch (err) { toast(errMsg(err)); }
      busy([btn], false);
    };
    return;
  }
  box.innerHTML = `
    <p class="admin-lead">연결된 저장소: <b>${esc(adminStore.repo)}</b></p>
    <div class="admin-quick"><a class="btn-main" href="#/new">+ 새 글 올리기</a><a class="btn-sub" href="#/">목록 보기</a></div>
    <h3 class="form-title">사이트 정보</h3>
    <form class="form" id="site-form">
      <label>사이트 제목<input name="title" value="${esc(SITE.title || "")}"></label>
      <label>제목 위 작은 영문<input name="subtitle" value="${esc(SITE.subtitle || "")}"></label>
      <label>소개 문구<input name="description" value="${esc(SITE.description || "")}"></label>
      <label><span>작가명 <small>맨 아래 © 옆</small></span><input name="author" value="${esc(SITE.author || "")}"></label>
      <label><span>연락처 링크 <small>비워두면 숨김</small></span><input name="contact" value="${esc(SITE.contact || "")}" placeholder="https://" autocapitalize="off"></label>
      <button class="btn-main wide" type="submit">사이트 정보 저장</button>
    </form>
    <h3 class="form-title spaced">파비콘 <small>브라우저 탭·홈 화면에 보이는 아이콘</small></h3>
    <form class="form" id="icon-form">
      <div class="icon-row">
        <img class="icon-pv" id="icon-pv" alt="현재 파비콘" src="${esc($("#favicon").href)}">
        <label class="grow"><span>새 이미지 <small>정사각형이 좋아요 · 가운데 기준으로 잘려요</small></span><input name="img" type="file" accept="image/*"></label>
      </div>
      <button class="btn-main wide" type="submit">파비콘 저장</button>
      ${SITE.favicon ? `<button class="btn-sub wide" type="button" id="icon-reset">기본 아이콘으로 되돌리기</button>` : ""}
    </form>
    <button class="btn-sub wide logout" id="logout" type="button">이 기기에서 연결 끊기</button>`;
  let iconPng = null;
  $("#icon-form").img.onchange = async e => {
    const f = e.target.files[0]; iconPng = null;
    if (!f) return;
    try { iconPng = await imageToIconPng(f); $("#icon-pv").src = iconPng.dataUrl; }
    catch { toast("이미지를 읽지 못했어요. PNG나 JPG로 다시 골라 주세요"); }
  };
  $("#icon-form").onsubmit = async e => {
    e.preventDefault();
    if (!iconPng) return toast("먼저 이미지를 골라 주세요");
    const btn = e.target.querySelector("button[type=submit]");
    const prev = SITE;
    SITE = { ...SITE, favicon: "favicon.png", faviconVer: Date.now() };
    busy([btn], true);
    try {
      await saveData([{ path: "favicon.png", content: bytesToB64(iconPng.bytes) }], "파비콘 변경");
      applyFavicon(iconPng.dataUrl);
      toast("파비콘을 바꿨어요 · 사이트에는 1~2분 뒤 반영돼요");
      renderAdmin();
    } catch (err) { SITE = prev; toast(errMsg(err)); busy([btn], false); }
  };
  if (SITE.favicon) $("#icon-reset").onclick = async () => {
    const btn = $("#icon-reset");
    const prev = SITE;
    const { favicon, faviconVer, ...rest } = SITE;
    SITE = rest;
    busy([btn], true);
    try {
      const del = (await ghExists(favicon).catch(() => false)) ? [{ path: favicon, content: null }] : [];
      await saveData(del, "파비콘 기본으로");
      applyFavicon();
      toast("기본 아이콘으로 되돌렸어요");
      renderAdmin();
    } catch (err) { SITE = prev; toast(errMsg(err)); busy([btn], false); }
  };
  $("#site-form").onsubmit = async e => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector("button");
    const prev = SITE;
    SITE = { ...SITE, ...Object.fromEntries(["title", "subtitle", "description", "author", "contact"].map(k => [k, f[k].value.trim()])) };
    busy([btn], true);
    try { await saveData([], "사이트 정보 수정"); toast("저장했어요 · 사이트에는 1~2분 뒤 반영돼요"); }
    catch (err) { SITE = prev; toast(errMsg(err)); }
    busy([btn], false);
  };
  $("#logout").onclick = () => {
    adminStore.token = ""; adminStore.repo = null;
    toast("연결을 끊었어요");
    location.hash = "#/";
  };
}

/* ---------- 글 올리기 / 수정 (#/new, #/edit/아이디) ---------- */
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const newId = () => `w-${today().replace(/-/g, "")}-${Math.random().toString(36).slice(2, 6)}`;

function renderEdit(id) {
  const w = id ? workById(id) : null;
  if (id && !w) { location.hash = "#/"; return; }
  $("#edit-title").textContent = w ? "글 수정" : "새 글 올리기";
  const box = $("#edit-box");
  box.innerHTML = `
    <form class="form" id="edit-form">
      <label><span>PDF 파일 ${w ? "<small>바꿀 때만 선택</small>" : ""}</span><input name="pdf" type="file" accept="application/pdf,.pdf" ${w ? "" : "required"}></label>
      <label>제목<input name="title" required value="${esc(w?.title || "")}"></label>
      <label><span>커미션주 <small>비워두면 숨김</small></span><input name="client" value="${esc(w?.client || "")}"></label>
      <div class="form-row">
        <label>분류<input name="type" value="${esc(w?.type || "")}" placeholder="단편, 연성…"></label>
        <label>날짜<input name="date" type="date" value="${esc(w?.date || today())}"></label>
      </div>
      <div class="form-row">
        <label><span>분량 <small>비워두면 쪽수 자동</small></span><input name="length" value="${esc(w?.length || "")}"></label>
        <label><span>태그 <small>쉼표로 구분</small></span><input name="tags" value="${esc((w?.tags || []).join(", "))}"></label>
      </div>
      <label>한 줄 소개<input name="summary" value="${esc(w?.summary || "")}"></label>
      <label class="check"><input name="hidden" type="checkbox" ${w?.hidden ? "checked" : ""}> 목록에서 숨기기 <small>주소를 아는 사람만 볼 수 있음</small></label>
      <button class="btn-main wide" type="submit">${w ? "수정 저장" : "올리기"}</button>
      ${w ? `<button class="btn-danger wide" type="button" id="del-btn">이 글 삭제</button>` : ""}
      <a class="btn-sub wide" href="#/">취소</a>
      <p class="form-note">저장하면 GitHub 저장소에 바로 올라가고, 사이트에는 1~2분 뒤 반영돼요.</p>
    </form>`;

  const form = $("#edit-form");
  form.onsubmit = async e => {
    e.preventDefault();
    const btns = [...form.querySelectorAll("button")];
    const file = form.pdf.files[0];
    if (file && !/\.pdf$/i.test(file.name) && file.type !== "application/pdf") return toast("PDF 파일만 올릴 수 있어요");
    const item = {
      ...(w || { id: newId() }),
      title: form.title.value.trim(),
      client: form.client.value.trim(),
      type: form.type.value.trim(),
      date: form.date.value,
      length: form.length.value.trim(),
      tags: form.tags.value.split(/[,，]/).map(t => t.trim().replace(/^#/, "")).filter(Boolean),
      summary: form.summary.value.trim(),
    };
    if (form.hidden.checked) item.hidden = true; else delete item.hidden;
    item.file = w?.file || `${item.id}.pdf`;

    busy(btns, true, file ? "올리는 중…" : "저장 중…");
    const extra = [];
    try {
      if (file) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (!item.length) {
          try { const lib = await loadPdfjs(); const d = await lib.getDocument({ data: bytes.slice() }).promise; item.length = `${d.numPages}쪽`; d.destroy(); } catch {}
        }
        extra.push({ path: item.file, content: bytesToB64(bytes) });
      }
      const prev = WORKS;
      WORKS = w ? WORKS.map(x => (x.id === w.id ? item : x)) : [...WORKS, item];
      try { await saveData(extra, `${w ? "글 수정" : "글 올리기"}: ${item.title}`); }
      catch (err) { WORKS = prev; throw err; }
      if (reader.work?.id === item.id) { try { reader.doc?.destroy(); } catch {} reader.doc = null; reader.work = null; }
      toast(`${w ? "수정했어요" : "올렸어요"} · 사이트에는 1~2분 뒤 반영돼요`);
      location.hash = "#/";
    } catch (err) { toast(errMsg(err)); }
    busy(btns, false);
  };

  if (w) $("#del-btn").onclick = async () => {
    if (!confirm(`「${w.title}」을(를) 삭제할까요? PDF 파일도 저장소에서 지워져요.`)) return;
    const btns = [...form.querySelectorAll("button")];
    busy(btns, true, "삭제 중…");
    const prev = WORKS;
    WORKS = WORKS.filter(x => x.id !== w.id);
    try {
      const del = (await ghExists(w.file).catch(() => false)) ? [{ path: w.file, content: null }] : [];
      await saveData(del, `글 삭제: ${w.title}`);
      toast("삭제했어요 · 사이트에는 1~2분 뒤 반영돼요");
      location.hash = "#/";
    } catch (err) { WORKS = prev; toast(errMsg(err)); }
    busy(btns, false);
  };
}

/* ---------- 시작 ---------- */
(async () => {
  await loadData();
  updateCounts();
  route();
})();
