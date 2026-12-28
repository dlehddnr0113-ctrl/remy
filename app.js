/* 레미(Remy) 앱 (안드로이드 설치형 웹앱) - 구글 캘린더·할 일 직접 연동 */
(() => {
const P = window.IJParse;
let VER = { current: "", history: [] };   // version.json (PC·폰 공통 버전 기록)
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const pd = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ymd(d); };
const WD = "일월화수목금토";
const korDay = s => { const d = pd(s); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WD[d.getDay()]})`; };
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Seoul";
const off = () => { const m = -new Date().getTimezoneOffset(); return `${m >= 0 ? "+" : "-"}${pad(Math.floor(Math.abs(m) / 60))}:${pad(Math.abs(m) % 60)}`; };
const GC = { "1": "#7986CB", "2": "#33B679", "3": "#8E24AA", "4": "#E67C73", "5": "#F6BF26", "6": "#F4511E", "7": "#039BE5", "8": "#616161", "9": "#3F51B5", "10": "#0B8043", "11": "#D50000" };
const store = {
  get(k, d) { try { const v = localStorage.getItem("ij_" + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("ij_" + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem("ij_" + k); } catch {} },
};
const today = () => new Date();
$("dt").textContent = korDay(ymd(today()));

/* ───────── 구글 로그인 (Google Identity Services) ───────── */
const CFG = window.IJ_CONFIG || {};
let clientId = CFG.clientId || store.get("cid", "");
let tokenClient = null, pending = null;
let tok = store.get("tok", null);    // {t, exp}

function loadScript(src) {
  return new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.async = true; s.onload = ok; s.onerror = () => no(new Error("불러오기 실패: " + src)); document.head.appendChild(s); });
}
let gisReady = null;
function gis() {
  if (!gisReady) gisReady = loadScript("https://accounts.google.com/gsi/client").then(() => {
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: CFG.scopes,
      callback: r => {
        const p = pending; pending = null;
        if (r.error) { p && p.no(new Error(r.error_description || r.error)); return; }
        tok = { t: r.access_token, exp: Date.now() + (r.expires_in - 120) * 1000, sc: r.scope || "" };
        store.set("tok", tok); store.set("signed", true);
        p && p.ok(tok.t);
      },
      error_callback: e => { const p = pending; pending = null; p && p.no(new Error(e.type === "popup_closed" ? "로그인 창이 닫혔어요." : (e.message || e.type))); },
    });
  });
  return gisReady;
}
const valid = (ms = 0) => !!(tok && tok.exp > Date.now() + ms);
const authErr = m => Object.assign(new Error(m), { code: "auth" });
/* 로그인 유지: 구글 출입증은 1시간짜리. 폰 브라우저는 '손가락으로 누른 순간'에만 구글 창을 열 수 있어서,
   끝나기 전후에 화면을 누르면 그때 조용히 새로 받음(계정 선택·동의 없이 창이 스스로 닫힘). 동시에 여러 번 열지 않게 하나로 묶음 */
let renewing = null, renewFail = 0;
function renew() {
  if (renewing) return renewing;
  const run = (async () => {
    await gis();
    return new Promise((ok, no) => {
      const me = { ok, no }; pending = me;
      setTimeout(() => { if (pending === me) { pending = null; no(new Error("구글 응답이 없어요.")); } }, 90000);
      const o = { prompt: store.get("signed", false) ? "" : "consent", scope: CFG.scopes }, mail = store.get("mail", "");
      if (mail) o.login_hint = mail;
      try { tokenClient.requestAccessToken(o); } catch (e) { pending = null; no(e); }
    });
  })();
  renewing = run.then(t => { renewing = null; renewFail = 0; tapBar(false); return t; },
                      e => { renewing = null; renewFail = Date.now(); throw e; });
  return renewing;
}
async function getToken(interactive) {
  if (valid()) return tok.t;
  if (!interactive) throw authErr("로그인 필요");
  if (renewing) return renewing;
  if (store.get("signed", false) && navigator.userActivation && !navigator.userActivation.isActive) { tapBar(true); throw authErr("화면을 한 번 누르면 구글에 다시 이어져요."); }
  return renew();
}
function tapBar(on) {
  const b = $("sync");
  if (on) { b.hidden = false; b.className = "sync tap"; b.textContent = "여기를 누르면 구글에 바로 이어져요"; }
  else if (b.classList.contains("tap")) { b.hidden = true; b.className = "sync"; b.textContent = ""; }
}
function lostAuth(msg) { if (store.get("signed", false)) tapBar(true); else showLogin(msg); }
document.addEventListener("click", e => {
  if (!store.get("signed", false) || !clientId || renewing || valid(15 * 60000)) return;
  const bar = e.target.closest("#sync");
  if (!bar) {   // 입력 중이거나 사진 고르는 중에는 끼어들지 않음, 방금 실패했으면 1분 쉼
    if (e.target.closest("input,textarea,select,label,#over,#login,#gear,#go,#doInstall") || Date.now() - renewFail < 60000) return;
  }
  const was = valid();
  renew().then(() => { if (!was) loadAll(); }).catch(() => { if (!valid()) tapBar(true); });
}, true);
async function api(method, url, body, retry = true) {
  const t = await getToken(false);
  const r = await fetch(url, { method, headers: { Authorization: "Bearer " + t, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401 && retry) { tok = null; store.del("tok"); throw Object.assign(new Error("로그인이 만료됐어요."), { code: "auth" }); }
  if (!r.ok) { let m = r.statusText; try { m = (await r.json()).error.message; } catch {} throw new Error(`구글 오류 ${r.status}: ${m}`); }
  return r.status === 204 ? null : r.json();
}
const CAL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const TASKS = "https://tasks.googleapis.com/tasks/v1/lists/@default/tasks";

function showLogin(msg) {
  const b = $("loginBody");
  if (!clientId) {
    b.innerHTML = `<p><b>처음 한 번만 설정이 필요해요.</b> 구글 클라우드에서 만든 '웹 애플리케이션' 클라이언트 ID를 넣어 주세요.</p>
      <input type="text" id="cidIn" placeholder="xxxxxxxx.apps.googleusercontent.com" autocomplete="off">
      <button class="btn" id="cidSave">저장</button>
      <p style="font-size:14px">${esc(location.origin)} 주소를 그 클라이언트의 '승인된 JavaScript 원본'에 넣어야 해요.</p>`;
    $("cidSave").onclick = () => { const v = $("cidIn").value.trim(); if (!/\.apps\.googleusercontent\.com$/.test(v)) { alert2("클라이언트 ID 형식이 아니에요."); return; } clientId = v; store.set("cid", v); gisReady = null; showLogin(); };
  } else {
    b.innerHTML = `<button class="btn" id="signin">구글 계정으로 로그인</button>${msg ? `<p style="margin-top:12px">${esc(msg)}</p>` : ""}`;
    $("signin").onclick = async () => {
      try { await getToken(true); $("login").hidden = true; loadAll(); }
      catch (e) { showLogin("로그인하지 못했어요: " + e.message + (/idpiframe|origin|redirect/i.test(e.message) ? " (클라이언트의 JavaScript 원본 설정을 확인해 주세요)" : "")); }
    };
  }
  $("login").hidden = false;
}
function alert2(m) { const s = $("st"); s.textContent = m; s.className = "status err"; }
async function guarded(fn) {
  try { return await fn(); }
  catch (e) {
    if (e.code === "auth") {
      try { await getToken(true); return await fn(); } catch (e2) { lostAuth("다시 로그인해 주세요."); throw e2; }
    }
    throw e;
  }
}

/* ───────── 화면 전환 ───────── */
let view = "add";
function go(v) {
  view = v;
  for (const s of ["add", "cal", "tasks"]) $("v-" + s).hidden = s !== v;
  document.querySelectorAll("nav.tabs button").forEach(b => { if (b.dataset.v === v) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  document.querySelector("main").scrollTop = 0;
  if (v === "cal") loadMonth(); if (v === "tasks") loadTasks();
}
document.querySelectorAll("nav.tabs button").forEach(b => b.onclick = () => go(b.dataset.v));

/* ───────── 일정 읽기 ───────── */
const isDuty = e => /당직|숙직|일직/.test(e.summary || "") || /^\[일정비서-당직\]/.test(e.description || "");
const evDate = e => e.start?.date || (e.start?.dateTime || "").slice(0, 10);
const evEnd = e => e.end?.date ? addDays(e.end.date, -1) : (e.end?.dateTime || "").slice(0, 10) || evDate(e);
const evColor = e => GC[e.colorId] || (isDuty(e) ? "var(--tom)" : "var(--sky)");
async function listEvents(from, to) {
  const q = new URLSearchParams({ timeMin: `${from}T00:00:00${off()}`, timeMax: `${to}T23:59:59${off()}`, singleEvents: "true", orderBy: "startTime", maxResults: "250" });
  const r = await guarded(() => api("GET", `${CAL}?${q}`));
  if (/^\S+@\S+$/.test(r.summary || "")) store.set("mail", r.summary);   // 다음 갱신 때 계정 고르기 화면을 건너뛰게
  return (r.items || []).filter(e => e.status !== "cancelled");
}
let evCache = {};   // id -> event
function evRow(e, showDate) {
  evCache[e.id] = e;
  const tm = e.start?.dateTime ? `<div class="t">${esc(e.start.dateTime.slice(11, 16))}</div>` : `<div class="t all">종일</div>`;
  const multi = evEnd(e) > evDate(e) ? ` ~ ${esc(korDay(evEnd(e)))}` : "";
  return `<div class="ev" data-id="${esc(e.id)}" style="--c:${evColor(e)}">${tm}<div>
    <div class="tt">${esc(e.summary || "(제목 없음)")}</div>
    ${showDate || multi ? `<div class="dd">${showDate ? esc(korDay(evDate(e))) : ""}${multi}</div>` : ""}
    ${e.location ? `<div class="loc">${esc(e.location)}</div>` : ""}</div></div>`;
}
document.addEventListener("click", e => { const r = e.target.closest(".ev[data-id]"); if (r && evCache[r.dataset.id]) openEvent(evCache[r.dataset.id]); });

async function loadUpcoming() {
  const t = ymd(today());
  try {
    const evs = await listEvents(t, addDays(t, 30));
    const now = Date.now();
    const up = evs.filter(e => e.end?.dateTime ? new Date(e.end.dateTime) > now : evEnd(e) >= t).slice(0, 8);
    $("upcoming").innerHTML = up.length ? up.map(e => evRow(e, true)).join("") : `<p class="empty">앞으로 30일 동안 일정이 없어요.</p>`;
  } catch (e) { $("upcoming").innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
}

/* ───────── 달력 ───────── */
let month = (() => { const d = today(); return new Date(d.getFullYear(), d.getMonth(), 1); })();
let selDay = ymd(today()), monthEvents = [];
async function loadMonth() {
  const first = new Date(month), start = new Date(first); start.setDate(1 - first.getDay());
  const end = new Date(start); end.setDate(start.getDate() + 41);
  $("mtitle").textContent = `${month.getFullYear()}년 ${month.getMonth() + 1}월`;
  drawCal(start);
  try { monthEvents = await listEvents(ymd(start), ymd(end)); drawCal(start); }
  catch (e) { $("dayList").innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
}
function eventsOn(d) { return monthEvents.filter(e => evDate(e) <= d && evEnd(e) >= d); }
function drawCal(start) {
  const t = ymd(today());
  let h = [..."일월화수목금토"].map(w => `<div class="wd">${w}</div>`).join("");
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const s = ymd(d), evs = eventsOn(s);
    const cls = ["c", d.getMonth() !== month.getMonth() ? "out" : "", s === t ? "today" : "", s === selDay ? "sel" : "", d.getDay() === 0 ? "sun" : "", d.getDay() === 6 ? "sat" : ""].join(" ");
    h += `<button class="${cls}" data-d="${s}" aria-label="${esc(korDay(s))} 일정 ${evs.length}개"><span class="n">${d.getDate()}</span><span class="dots">${evs.slice(0, 4).map(e => `<i style="--c:${evColor(e)}"></i>`).join("")}</span></button>`;
  }
  $("cal").innerHTML = h;
  drawDay();
}
function drawDay() {
  $("dayTitle").textContent = korDay(selDay) + (selDay === ymd(today()) ? " · 오늘" : "");
  const evs = eventsOn(selDay);
  $("dayList").innerHTML = evs.length ? evs.map(e => evRow(e)).join("") : `<p class="empty">일정이 없어요.</p>`;
}
$("cal").onclick = e => { const b = e.target.closest("button[data-d]"); if (!b) return; selDay = b.dataset.d; document.querySelectorAll(".cal .c").forEach(c => c.classList.toggle("sel", c.dataset.d === selDay)); drawDay(); };
$("prev").onclick = () => { month.setMonth(month.getMonth() - 1); loadMonth(); };
$("next").onclick = () => { month.setMonth(month.getMonth() + 1); loadMonth(); };
$("todayBtn").onclick = () => { const d = today(); month = new Date(d.getFullYear(), d.getMonth(), 1); selDay = ymd(d); loadMonth(); };
$("addOnDay").onclick = () => { showFound([{ title: "", date: selDay, end_date: "", start_time: "", end_time: "", location: "", memo: "" }], ""); go("add"); setTimeout(() => $("t0")?.focus(), 50); };

/* ───────── 일정 상세 시트 ───────── */
let sheetLock = false;   // 사진 올리는 중에는 바깥을 눌러도 창이 닫히지 않게
function sheet(html) { $("sheet").innerHTML = html; $("over").hidden = false; }
function closeSheet() { $("over").hidden = true; }
$("over").onclick = e => { if (e.target === $("over") && !sheetLock) closeSheet(); };
function openEvent(e) {
  const when = e.start?.dateTime ? `${korDay(evDate(e))} ${e.start.dateTime.slice(11, 16)}${e.end?.dateTime ? " ~ " + e.end.dateTime.slice(11, 16) : ""}`
    : `${korDay(evDate(e))}${evEnd(e) > evDate(e) ? " ~ " + korDay(evEnd(e)) : ""} 종일`;
  const q = encodeURIComponent(e.location || "");
  sheet(`<h3>${esc(e.summary || "(제목 없음)")}</h3><p>${esc(when)}</p>
    ${e.location ? `<p>${esc(e.location)}</p><div class="row"><a class="btn" href="https://www.google.com/maps/search/?api=1&query=${q}" target="_blank" rel="noopener">지도</a><a class="btn" href="https://www.google.com/maps/dir/?api=1&destination=${q}" target="_blank" rel="noopener">길찾기</a></div>` : ""}
    ${e.description ? `<p class="memo">${esc(e.description)}</p>` : ""}
    <div class="row">${/^https:\/\//.test(e.htmlLink || "") ? `<a class="btn" href="${esc(e.htmlLink)}" target="_blank" rel="noopener">구글 캘린더에서 수정</a>` : ""}<span class="grow"></span><button class="btn dng" id="delEv">삭제</button></div>
    <div class="row"><button class="btn grow" id="closeS">닫기</button></div>`);
  $("closeS").onclick = closeSheet;
  $("delEv").onclick = async () => {
    const b = $("delEv");
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = "정말 삭제"; return; }
    b.disabled = true;
    try { await guarded(() => api("DELETE", `${CAL}/${encodeURIComponent(e.id)}`)); closeSheet(); toast("일정을 지웠어요."); refreshAll(); }
    catch (err) { b.disabled = false; b.textContent = "삭제"; toast(err.message, true); }
  };
}
function toast(m, err) { const s = $("st"); s.textContent = m; s.className = "status " + (err ? "err" : "ok"); if (view !== "add") { sheet(`<p>${esc(m)}</p><div class="row"><button class="btn grow" id="closeS">확인</button></div>`); $("closeS").onclick = closeSheet; } }

/* ───────── 빠른 추가 ───────── */
let images = [];
async function prep(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const big = Math.max(img.naturalWidth, img.naturalHeight);
    const k = big > 2400 ? 2400 / big : big < 1400 ? Math.min(2.2, 1400 / big) : 1;
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext("2d"); g.drawImage(img, 0, 0, c.width, c.height);
    return { canvas: c, url: c.toDataURL("image/jpeg", .7) };
  } finally { URL.revokeObjectURL(url); }
}
async function addImages(files) {
  for (const f of files) {
    if (!f.type.startsWith("image/")) continue;
    if (images.length >= 3) { alert2("사진은 한 번에 3장까지 넣을 수 있어요."); break; }
    try { images.push(await prep(f)); } catch { alert2("사진을 열 수 없어요."); }
  }
  $("thumbs").innerHTML = images.map((im, i) => `<div class="thumb"><img src="${im.url}" alt="넣은 사진 ${i + 1}"><button data-rm="${i}" aria-label="사진 빼기">×</button></div>`).join("");
  if (images.length) { const s = $("st"); s.className = "status"; s.textContent = "사진을 넣었어요. '일정 찾기'를 눌러 주세요."; }
}
$("thumbs").onclick = e => { const i = e.target.dataset.rm; if (i === undefined) return; images.splice(+i, 1); addImages([]); };
$("pic").onchange = e => { addImages([...e.target.files]); e.target.value = ""; };
$("cam").onchange = e => { addImages([...e.target.files]); e.target.value = ""; };
$("txt").addEventListener("paste", e => { const f = [...(e.clipboardData?.files || [])].filter(x => x.type.startsWith("image/")); if (f.length) { e.preventDefault(); addImages(f); } });

let ocrWorker = null;
async function ocr(canvas, onProg) {
  if (!window.Tesseract) await loadScript("https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js");
  if (!ocrWorker) ocrWorker = await Tesseract.createWorker("kor+eng", 1, { logger: m => onProg(m) });
  const { data } = await ocrWorker.recognize(canvas);
  return data.text || "";
}
function progress(p, label) {
  $("prog").hidden = p === null; if (p !== null) $("prog").firstElementChild.style.width = Math.round(p * 100) + "%";
  if (label) { const s = $("st"); s.className = "status"; s.textContent = label; }
}

$("go").onclick = async () => {
  let text = $("txt").value.trim();
  if (!text && !images.length) { alert2("글을 쓰거나 사진을 넣어 주세요."); $("txt").focus(); return; }
  $("go").disabled = true;
  try {
    let fromImg = "";
    if (images.length) {
      for (let i = 0; i < images.length; i++) {
        progress(0, `사진 ${i + 1}/${images.length} 글자 읽는 중…`);
        const t = await ocr(images[i].canvas, m => {
          if (m.status === "recognizing text") progress(m.progress, `사진 ${i + 1}/${images.length} 글자 읽는 중… ${Math.round(m.progress * 100)}%`);
          else if (/load|initializ/.test(m.status)) progress(m.progress || 0, "처음 한 번은 글자 인식 자료를 내려받아요 (약 10MB)…");
        });
        fromImg += (fromImg ? "\n" : "") + P.cleanOcr(t);
      }
      progress(null);
      if (!fromImg.trim()) { alert2("사진에서 글자를 찾지 못했어요. 글씨가 크게 보이게 다시 찍어 주세요."); return; }
    }
    const all = [text, fromImg].filter(Boolean).join("\n");
    if (!images.length) {
      const q = P.parseQuick(text, today());
      if (q.kind === "task") { await addTask(q.title, ""); $("txt").value = ""; toast(`할 일에 추가했어요: ${q.title}`); return; }
      if (q.kind === "event") { showFound([q.event], text); return; }
    }
    const r = P.parseText(all, today());
    if (!r) { alert2("일정을 찾지 못했어요."); return; }
    showFound(r.mode === "multi" ? r.items : [r.event], all, !!images.length);
  } catch (e) { progress(null); alert2(e.message || String(e)); }
  finally { $("go").disabled = false; }
};

let srcText = "";
function showFound(list, src, fromImg) {
  srcText = src || "";
  const s = $("st"); s.className = "status";
  s.textContent = list.length > 1 ? `${list.length}개 찾았어요. 확인하고 등록하세요.` : src ? `${fromImg ? "사진" : "글"}에서 찾았어요. 확인하고 고쳐서 등록하세요.` : "";
  $("found").innerHTML = list.map((e, i) => `
  <div class="found">
    <h3>${list.length > 1 ? "찾은 일정 " + (i + 1) : src ? "찾은 일정" : "새 일정"}</h3>
    <div class="grid">
      <label class="f full"><span>일정 이름</span><input type="text" id="t${i}" value="${esc(e.title)}"></label>
      <label class="f"><span>날짜</span><input type="date" id="d${i}" value="${esc(e.date || ymd(today()))}"></label>
      <label class="f"><span>끝나는 날 (여러 날)</span><input type="date" id="e${i}" value="${esc(e.end_date)}"></label>
      <label class="f"><span>시작 시간</span><input type="time" id="s${i}" value="${esc(e.start_time)}"></label>
      <label class="f"><span>끝 시간</span><input type="time" id="n${i}" value="${esc(e.end_time)}"></label>
      <label class="f full"><span>장소</span><input type="text" id="l${i}" value="${esc(e.location)}" placeholder="장소 없음"></label>
      <label class="f full"><span>메모</span><input type="text" id="m${i}" value="${esc(e.memo)}"></label>
      <label class="chk full"><input type="checkbox" id="a${i}" ${e.start_time ? "" : "checked"}> 종일 일정 (시간 없음)</label>
    </div>
    ${e.guessed ? `<p class="warn">날짜를 못 찾아서 오늘로 넣었어요. 날짜를 꼭 확인해 주세요.</p>` : ""}
    <div class="row"><button class="btn pri grow" data-add="${i}">구글 캘린더에 등록</button><button class="btn" data-skip="${i}">빼기</button></div>
  </div>`).join("");
  list.forEach((_, i) => $("s" + i).addEventListener("input", ev => { if (ev.target.value) $("a" + i).checked = false; }));
}
$("found").onclick = async e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.skip !== undefined) { b.closest(".found").remove(); return; }
  if (b.dataset.add === undefined) return;
  const i = b.dataset.add, v = k => $(k + i).value.trim();
  const date = v("d"); if (!date) { alert2("날짜를 넣어 주세요."); return; }
  const allDay = $("a" + i).checked || !v("s");
  const endDate = v("e") && v("e") >= date ? v("e") : date;
  const body = { summary: v("t") || "새 일정" };
  if (allDay) { body.start = { date }; body.end = { date: addDays(endDate, 1) }; }
  else {
    let et = v("n"), ed = endDate;
    if (!et || (ed === date && et <= v("s"))) { const d = new Date(pd(date).getTime() + ((+v("s").slice(0, 2)) * 60 + +v("s").slice(3) + 60) * 60000); ed = ymd(d); et = `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
    body.start = { dateTime: `${date}T${v("s")}:00`, timeZone: TZ }; body.end = { dateTime: `${ed}T${et}:00`, timeZone: TZ };
  }
  if (v("l")) body.location = v("l");
  body.description = [v("m"), srcText ? "[원문]\n" + srcText.slice(0, 1500) : "", "(레미 앱에서 등록)"].filter(Boolean).join("\n\n");
  b.disabled = true; b.textContent = "등록하는 중…";
  try {
    await guarded(() => api("POST", CAL, body));
    b.closest(".found").innerHTML = `<h3>등록 완료</h3><p style="margin:0">${esc(korDay(date))} ${allDay ? "종일" : esc(v("s"))} · ${esc(body.summary)}</p>`;
    toast("구글 캘린더에 등록했어요. PC 레미에도 곧 보여요.");
    if (!$("found").querySelector("[data-add]")) { $("txt").value = ""; images = []; addImages([]); $("st").textContent = "구글 캘린더에 등록했어요."; }
    refreshAll();
  } catch (err) { b.disabled = false; b.textContent = "구글 캘린더에 등록"; alert2(err.message); }
};

/* ───────── 할 일 ───────── */
let tasks = [];
let tasksSig = "";
async function loadTasks(quiet) {
  try {
    const r = await guarded(() => api("GET", `${TASKS}?showCompleted=true&showHidden=false&maxResults=100`));
    tasks = (r.items || []).filter(t => t.title && t.status !== "completed");
    tasks.sort((a, b) => (a.status === "completed") - (b.status === "completed") || (a.due || "9").localeCompare(b.due || "9"));
    const sigNow = JSON.stringify(tasks.map(t => [t.id, t.title, t.status, t.due, t.notes]));
    if (sigNow === tasksSig && $("tasks").children.length) return;   // 바뀐 게 없으면 다시 그리지 않음 (깜빡임 방지)
    tasksSig = sigNow;
    drawTasks();
  } catch (e) { if (!quiet) $("tasks").innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
}
function drawTasks() {
  $("tasks").innerHTML = tasks.length ? tasks.map(t => `
    <div class="task ${t.status === "completed" ? "done" : ""}"><input type="checkbox" data-tg="${esc(t.id)}" ${t.status === "completed" ? "checked" : ""} aria-label="완료">
      <div class="tx">${esc(t.title)}${t.due ? `<small>${esc(korDay(t.due.slice(0, 10)))}까지</small>` : ""}${t.notes ? `<small>${esc(t.notes.slice(0, 80))}</small>` : ""}</div>
      <button data-rmt="${esc(t.id)}" aria-label="삭제">×</button></div>`).join("") : `<p class="empty">할 일을 모두 끝냈어요!</p>`;
}
async function addTask(title, due) {
  const body = { title }; if (due) body.due = `${due}T00:00:00.000Z`;
  await guarded(() => api("POST", TASKS, body));
  if (view === "tasks") loadTasks();
}
$("addTask").onclick = async () => {
  const raw = $("newTask").value.trim(); if (!raw) return;
  const ds = P.findDates(raw, today());
  const title = ds.length ? (raw.slice(0, ds[0].i) + raw.slice(ds[0].j)).replace(/\s*(까지)\s*/g, " ").trim() || raw : raw;
  try { await addTask(title, ds[0]?.d || ""); $("newTask").value = ""; loadTasks(); } catch (e) { toast(e.message, true); }
};
$("newTask").addEventListener("keydown", e => { if (e.key === "Enter") $("addTask").click(); });
$("tasks").onclick = async e => {
  const tg = e.target.dataset.tg, rm = e.target.dataset.rmt;
  try {
    if (tg) { const t = tasks.find(x => x.id === tg); e.target.checked = false; if (t) procSheet(t); return; }
    if (rm) { await guarded(() => api("DELETE", `${TASKS}/${encodeURIComponent(rm)}`)); loadTasks(); }
  } catch (err) { toast(err.message, true); loadTasks(); }
};

/* ───────── 설정 ───────── */
$("gear").onclick = () => {
  sheet(`<h3>설정</h3>
    <p>구글 연결: ${tok && tok.exp > Date.now() ? "연결됨" : "화면을 누르면 자동으로 이어짐"}</p>
    <label class="f"><span>웹 클라이언트 ID</span><input type="text" id="cidE" value="${esc(clientId)}" autocomplete="off"></label>
    <div class="row"><button class="btn" id="cidS">ID 저장</button><button class="btn dng" id="logout">로그아웃</button></div>
    <div class="row"><button class="btn grow" id="verS">레미 v${esc(VER.current)} · 업데이트 기록</button></div>
    <p style="font-size:14px;color:var(--sub)">일정·할 일은 구글 계정에만 저장되고, 이 앱은 폰 안에 로그인 정보만 잠깐 보관해요. 사진 글자 인식은 폰 안에서 처리해요.</p>
    <div class="row"><button class="btn grow" id="closeS">닫기</button></div>`);
  $("closeS").onclick = closeSheet;
  $("verS").onclick = () => showVersions();
  $("cidS").onclick = () => { clientId = $("cidE").value.trim(); store.set("cid", clientId); gisReady = null; closeSheet(); };
  $("logout").onclick = () => {
    if (tok && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(tok.t, () => {});
    tok = null; store.del("tok"); store.del("signed"); store.del("mail"); closeSheet(); showLogin();
  };
};

/* ───────── 설치 버튼 ───────── */
let installEvt = null;
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; $("install").hidden = false; });
$("doInstall").onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $("install").hidden = true; };
window.addEventListener("appinstalled", () => { $("install").hidden = true; });
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});

/* ───────── 시작 ───────── */
function refreshAll() { evCache = {}; loadUpcoming(); if (view === "cal") loadMonth(); if (view === "tasks") loadTasks(); }
function loadAll() { refreshAll(); }
$("refresh").onclick = async () => {
  $("refresh").classList.add("spin");
  try { await getToken(!(tok && tok.exp > Date.now())); refreshAll(); askKonex(); } catch { lostAuth("다시 로그인해 주세요."); }
  setTimeout(() => $("refresh").classList.remove("spin"), 700);
};

/* ───────── 새로고침 → PC 레미에 코넥스 조회 요청 ─────────
   구글 할 일의 '레미 신호' 목록에 요청을 남기면 PC 레미가 15초 안에 보고 조회한 뒤 결과를 적어 줌 */
const SIG_LIST = "레미 신호(자동·지우지 마세요)", SIG_TITLE = "코넥스 조회 요청";
const TL = "https://tasks.googleapis.com/tasks/v1";
let sig = store.get("sig", null), asking = false;
const sleep = ms => new Promise(r => setTimeout(r, ms));
function syncBar(msg, kind) { const b = $("sync"); b.hidden = !msg; b.textContent = msg || ""; b.className = "sync" + (kind ? " " + kind : ""); }
async function sigIds() {
  if (sig) return sig;
  const ls = await api("GET", `${TL}/users/@me/lists?maxResults=100`);
  let l = (ls.items || []).find(x => x.title === SIG_LIST);
  if (!l) l = await api("POST", `${TL}/users/@me/lists`, { title: SIG_LIST });
  const ts = await api("GET", `${TL}/lists/${encodeURIComponent(l.id)}/tasks?showCompleted=true&showHidden=true&maxResults=20`);
  let t = (ts.items || []).find(x => x.title === SIG_TITLE);
  if (!t) t = await api("POST", `${TL}/lists/${encodeURIComponent(l.id)}/tasks`, { title: SIG_TITLE, notes: "idle" });
  sig = { l: l.id, t: t.id }; store.set("sig", sig); return sig;
}
async function askKonex(all) {
  if (asking) return;
  asking = true;
  syncBar(all ? "PC 레미에 서비스접수대장 불러오기를 요청했어요…" : "PC 레미에 코넥스 조회를 요청했어요…");
  try {
    let s, ms = String(Date.now());
    try { s = await guarded(sigIds); await guarded(() => api("PATCH", `${TL}/lists/${encodeURIComponent(s.l)}/tasks/${encodeURIComponent(s.t)}`, { notes: `${all ? "reqall" : "req"}|${ms}` })); }
    catch (e) { sig = null; store.del("sig"); s = await guarded(sigIds); await guarded(() => api("PATCH", `${TL}/lists/${encodeURIComponent(s.l)}/tasks/${encodeURIComponent(s.t)}`, { notes: `${all ? "reqall" : "req"}|${ms}` })); }
    loadTasks();
    for (let i = 0; i < 60; i++) {
      await sleep(1500);
      const t = await guarded(() => api("GET", `${TL}/lists/${encodeURIComponent(s.l)}/tasks/${encodeURIComponent(s.t)}`));
      const p = String(t.notes || "").split("|");
      if (p[1] !== ms || p[0].startsWith("req")) { if (i === 6) syncBar("PC 레미가 코넥스를 조회하는 중… (최대 1분)"); continue; }
      if (p[0] === "done") {
        const n = +p[2] || 0, rm = +p[4] || 0;
        syncBar((n ? `코넥스 ${all ? "미처리" : "새"} 접수 ${n}건을 오늘 할 일에 넣었어요` : all ? `서비스접수대장 확인 완료 · 새로 넣을 접수 없음` : `코넥스 조회 완료 · 새 접수 없음`) + (rm ? ` · 완료/삭제 ${rm}건 지움` : "") + ` (${p[3] || ""})`, "ok");
        loadTasks(); loadUpcoming();
      } else syncBar("PC 레미: " + (p[2] || "조회하지 못했어요"), "err");
      setTimeout(() => syncBar(""), 9000);
      return;
    }
    syncBar("PC 레미 응답이 없어요. PC에서 레미가 켜져 있고 코넥스에 로그인돼 있는지 확인해 주세요.", "err");
    setTimeout(() => syncBar(""), 12000);
  } catch (e) { syncBar("조회 요청 실패: " + e.message, "err"); setTimeout(() => syncBar(""), 9000); }
  finally { asking = false; }
}

/* ───────── 실시간: 앱이 화면에 떠 있으면 할 일을 자주 새로 받아 옴 ─────────
   PC 레미가 5분마다(또는 요청 때) 넣은 할 일이 폰을 따로 누르지 않아도 바로 보이게 */
const LIVE_SEC = 15;
function liveTick() {
  if (document.hidden) return;
  if (!valid()) { if (store.get("signed", false) && !renewing) tapBar(true); return; }
  if (sub === "h") return;
  loadTasks(true);
}
setInterval(liveTick, LIVE_SEC * 1000);
document.addEventListener("visibilitychange", () => {
  if (document.hidden || renewing) return;
  if (valid()) { refreshAll(); loadTasks(); askKonex(); }
  else if (store.get("signed", false)) tapBar(true);
});

/* ───────── 처리 기록 (처리내용·사진) ─────────
   할 일 메모 끝에 "[레미-처리] 날짜 · 폰 / 처리내용: … / 사진: 드라이브ID,…" (PC history.py 와 같은 형식)
   사진은 내 구글 드라이브 '레미 처리사진' 폴더에 올림 (PC 레미가 내려받아 PC 폴더에 저장) */
const PROC = "[레미-처리]", DRIVE = "https://www.googleapis.com/drive/v3/files";
function parseProc(notes) {
  notes = notes || ""; const i = notes.indexOf(PROC);
  if (i < 0) return { base: notes, proc: null };
  const lines = notes.slice(i + PROC.length).split("\n"), head = lines.shift().trim();
  let photos = [], pc = 0; const text = [];
  for (const l of lines) {
    let m;
    if ((m = l.match(/^사진:\s*(.*)$/))) photos = m[1].split(",").map(s => s.trim()).filter(Boolean);
    else if ((m = l.match(/^PC사진:\s*(\d+)/))) pc = +m[1];
    else text.push(l.replace(/^처리내용:\s?/, ""));
  }
  const k = head.indexOf("·");
  return { base: notes.slice(0, i).replace(/\s+$/, ""), proc: { when: (k < 0 ? head : head.slice(0, k)).trim(), by: k < 0 ? "" : head.slice(k + 1).trim(), text: text.join("\n").trim(), photos, pc } };
}
function buildProc(base, p) {
  return (base && base.trim() ? base.replace(/\s+$/, "") + "\n\n" : "") + `${PROC} ${p.when} · ${p.by}\n처리내용: ${p.text.trim()}`
    + (p.photos.length ? `\n사진: ${p.photos.join(",")}` : "") + (p.pc ? `\nPC사진: ${p.pc}장` : "");
}
const nowStr = () => { const d = new Date(); return `${ymd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const hasDrive = () => !!(tok && tok.exp > Date.now() && /drive\.file/.test(tok.sc || ""));
async function ensureDrive() {
  if (hasDrive()) return;
  await renew();
  if (!hasDrive()) throw new Error("사진을 올리려면 구글 드라이브 권한을 허용해 주세요.");
}
function shrink(file) {   // 긴 변 1600px · 400KB 안팎 JPEG 로 줄여 올림 (20초 안에 못 줄이면 원본 그대로, PC 가 받을 때 다시 줄임)
  return Promise.race([shrink1(file).catch(() => file), new Promise(ok => setTimeout(() => ok(file), 20000))]).then(b => b || file);
}
/* 한 건에 붙일 수 있는 사진 수: 사진 ID(한 장 34자)를 할 일 메모에 적는데 구글 메모 한도가 8192자 → 최대 200장 */
const PHOTO_MAX = 200, NOTE_MAX = 8192;
const photoRoom = notes => Math.max(0, Math.min(PHOTO_MAX, Math.floor((NOTE_MAX - 150 - notes.length) / 34)));
async function shrink1(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  if (bmp.close) bmp.close();          // 여러 장일 때 폰 메모리가 쌓이지 않게
  let out = null;
  for (const q of [.75, .65, .55]) { out = await new Promise(ok => c.toBlob(ok, "image/jpeg", q)); if (!out || out.size <= 400 * 1024) break; }
  c.width = c.height = 0;
  return out && (out.size < file.size || k < 1) ? out : file;
}
/* 잠깐 끊기거나 구글이 바쁠 때 다시 시도 (로그인 만료·권한 오류는 바로 알림) */
async function retry(fn, n = 4) {
  for (let k = 1; ; k++) {
    try { return await fn(); }
    catch (e) { if (e.code === "auth" || e.stop || k >= n) throw e; await sleep(800 * 2 ** (k - 1)); }
  }
}
async function driveFolder() {
  const cached = store.get("dfolder", "");
  if (cached) return cached;
  const q = encodeURIComponent("name='레미 처리사진' and mimeType='application/vnd.google-apps.folder' and trashed=false");
  const r = await api("GET", `${DRIVE}?q=${q}&fields=files(id)&spaces=drive`);
  const id = r.files && r.files[0] ? r.files[0].id : (await api("POST", DRIVE, { name: "레미 처리사진", mimeType: "application/vnd.google-apps.folder" })).id;
  store.set("dfolder", id); return id;
}
async function driveUpload(blob, name) {
  let folder = await driveFolder();
  const send = async () => {
    const b = "remy" + Math.random().toString(36).slice(2);
    const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, mimeType: blob.type || "image/jpeg", parents: [folder] })}\r\n--${b}\r\nContent-Type: ${blob.type || "image/jpeg"}\r\n\r\n`, blob, `\r\n--${b}--`]);
    return fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", { method: "POST", headers: { Authorization: "Bearer " + await getToken(false), "Content-Type": `multipart/related; boundary=${b}` }, body });
  };
  let r = await send();
  if (r.status === 404) { store.del("dfolder"); folder = await driveFolder(); r = await send(); }   // 폴더를 지운 경우
  if (r.status === 401) { tok = null; store.del("tok"); throw authErr("로그인이 만료됐어요."); }
  if (!r.ok) {
    const why = await r.text().catch(() => "");
    throw Object.assign(new Error(/storageQuota/i.test(why) ? "구글 드라이브 용량이 가득 찼어요." : `사진 올리기 실패 (${r.status})`),
      { stop: !(r.status === 429 || r.status >= 500 || /rateLimit/i.test(why)) });
  }
  return (await r.json()).id;
}
const phCache = {};
let phRun = 0; const phWait = [];
async function phSlot(fn) {             // 사진이 많아도 한 번에 5장씩만 내려받음
  if (phRun >= 5) await new Promise(ok => phWait.push(ok)); else phRun++;
  try { return await fn(); } finally { if (phWait.length) phWait.shift()(); else phRun--; }
}
function photoUrl(id) {
  if (!phCache[id]) phCache[id] = phSlot(async () => {
    const r = await fetch(`${DRIVE}/${encodeURIComponent(id)}?alt=media`, { headers: { Authorization: "Bearer " + await getToken(false) } });
    if (!r.ok) throw new Error(r.status);
    return URL.createObjectURL(await r.blob());
  }).catch(e => { delete phCache[id]; throw e; });
  return phCache[id];
}
function fillPhotos(root) {
  if (!hasDrive()) return;
  root.querySelectorAll("img[data-ph]:not([src])").forEach(img => photoUrl(img.dataset.ph).then(u => { img.src = u; }).catch(() => { img.alt = "사진 없음"; }));
}

function procSheet(t) {
  const { base, proc: old } = parseProc(t.notes);
  let files = [], busy = false;
  const notesFor = ids => buildProc(base, { when: nowStr(), by: "폰", text: $("pText").value.trim() || (old ? old.text : ""), photos: (old ? old.photos : []).concat(ids), pc: old ? old.pc : 0 });
  sheet(`<h3>처리 완료</h3><p style="margin:0 0 10px"><b>${esc(t.title)}</b></p>
    <label class="f"><span>처리내용</span><textarea class="pt" id="pText" placeholder="예: 전등 안정기 교체 완료, 세대 확인함">${esc(old ? old.text : "")}</textarea></label>
    <div class="row"><button class="btn" id="pPick">🖼️ 사진 선택</button><button class="btn" id="pCam">📷 촬영</button></div>
    <input type="file" id="pFile" accept="image/*" multiple hidden><input type="file" id="pCamF" accept="image/*" capture="environment" hidden>
    <div class="thumbs" id="pThumbs"></div>
    <p id="pMsg" style="font-size:14px;color:var(--sub);min-height:1em"></p>
    <div class="row"><button class="btn" id="pCancel">취소</button><button class="btn" id="pQuick">그냥 완료</button><button class="btn pri grow" id="pOk">✔ 완료 처리</button></div>`);
  const draw = () => {
    $("pThumbs").innerHTML = files.map((f, i) => `<div class="x"><img src="${f.url}" loading="lazy" decoding="async" alt="처리 사진 ${i + 1}"><button data-rm="${i}" aria-label="빼기">×</button></div>`).join("");
    if (!busy) $("pMsg").textContent = files.length ? `사진 ${files.length}장` : "";
  };
  const add = e => {
    const room = photoRoom(notesFor([])), picked = [...e.target.files], ok = picked.slice(0, Math.max(0, room - files.length));
    for (const f of ok) files.push({ f, url: URL.createObjectURL(f), id: "" });
    e.target.value = ""; draw();
    if (ok.length < picked.length) $("pMsg").textContent = `한 건에 ${room}장까지 붙일 수 있어요. ${picked.length - ok.length}장은 빠졌어요.`;
  };
  $("pFile").onchange = add; $("pCamF").onchange = add;
  $("pPick").onclick = () => $("pFile").click();
  $("pCam").onclick = () => $("pCamF").click();
  $("pThumbs").onclick = e => { const i = e.target.dataset.rm; if (i !== undefined && !busy) { files.splice(+i, 1); draw(); } };
  $("pCancel").onclick = closeSheet;
  $("pQuick").onclick = async () => {
    try { await guarded(() => api("PATCH", `${TASKS}/${encodeURIComponent(t.id)}`, { status: "completed", deleted: false })); closeSheet(); loadTasks(); syncBar("완료했어요 🎉", "ok"); setTimeout(() => syncBar(""), 4000); }
    catch (e) { $("pMsg").textContent = e.message; }
  };
  $("pOk").onclick = async () => {
    if (busy) return;
    const btns = ["pOk", "pQuick", "pCancel", "pPick", "pCam"].map($);
    const room = photoRoom(notesFor([]));
    if (files.length > room) { $("pMsg").textContent = `처리내용이 길어서 사진은 ${room}장까지 붙일 수 있어요.`; return; }
    try {
      busy = sheetLock = true; btns.forEach(b => b.disabled = true);
      if (files.length) await ensureDrive();          // 버튼 누른 바로 그때 권한 창 (팝업 차단 방지)
      // 3장씩 같이 올림. 줄이기는 한 장씩(폰 메모리). 올라간 사진은 id 를 기억해 두어, 중간에 끊기면 다시 눌렀을 때 남은 것만 올림
      const count = () => { $("pMsg").textContent = `사진 올리는 중… ${files.filter(x => x.id).length}/${files.length}`; };
      const stamp = nowStr().replace(/[: ]/g, "");
      let next = 0, fail = null, line = Promise.resolve();
      const worker = async () => {
        while (!fail && next < files.length) {
          const i = next++, x = files[i];
          if (x.id) continue;
          try {
            const blob = await (line = line.then(() => shrink(x.f)));
            x.id = await retry(() => guarded(() => driveUpload(blob, `${stamp}_${t.title.slice(0, 30)}_${i + 1}.jpg`)));
            count();
          } catch (e) { fail = fail || e; }
        }
      };
      if (files.length) { count(); await guarded(driveFolder); await Promise.all([worker(), worker(), worker()]); }
      if (fail) throw new Error(`${fail.message} · ${files.filter(x => x.id).length}/${files.length}장 올렸어요. '완료 처리'를 다시 누르면 나머지만 올려요.`);
      const ids = files.map(x => x.id);
      $("pMsg").textContent = "저장하는 중…";
      // deleted:false → 그 사이 다른 곳에서 지워진 할 일이면 되살려서 저장 (안 그러면 구글이 성공이라고 해도 이력에 안 보임)
      const saved = await retry(() => guarded(() => api("PATCH", `${TASKS}/${encodeURIComponent(t.id)}`, { notes: notesFor(ids), status: "completed", deleted: false })), 3);
      if (!saved || saved.deleted || saved.status !== "completed") throw new Error("처리 기록이 저장되지 않았어요. 다시 눌러 주세요.");
      sheetLock = false; files.forEach(x => URL.revokeObjectURL(x.url));
      closeSheet(); loadTasks();
      syncBar(`처리 완료 · 처리내용${ids.length ? `과 사진 ${ids.length}장` : ""} 저장 (PC 레미에도 1분 안에 저장돼요)`, "ok"); setTimeout(() => syncBar(""), 7000);
    } catch (e) { busy = sheetLock = false; if ($("pMsg")) $("pMsg").textContent = e.message; btns.forEach(b => b.disabled = false); }
  };
}

/* ───────── 처리 이력 ───────── */
let sub = "t", hist = [];
function setSub(s) {
  sub = s;
  $("segT").setAttribute("aria-pressed", s === "t"); $("segH").setAttribute("aria-pressed", s === "h");
  $("tPane").hidden = s !== "t"; $("hPane").hidden = s !== "h";
  if (s === "h") loadHist(); else loadTasks();
}
$("segT").onclick = () => setSub("t");
$("segH").onclick = () => setSub("h");
$("konexAll").onclick = () => askKonex(true);
async function loadHist() {
  $("hist").innerHTML = `<p class="empty">불러오는 중…</p>`;
  const min = new Date(); min.setMonth(min.getMonth() - +$("hp").value);
  try {
    let items = [], pt = "";
    for (let k = 0; k < 8; k++) {
      const r = await guarded(() => api("GET", `${TASKS}?showCompleted=true&showHidden=true&showDeleted=true&completedMin=${encodeURIComponent(min.toISOString())}&maxResults=100${pt ? `&pageToken=${encodeURIComponent(pt)}` : ""}`));
      items = items.concat(r.items || []);
      if (!(pt = r.nextPageToken)) break;
    }
    hist = items.filter(t => t.status === "completed" && t.title && (!t.deleted || (t.notes || "").includes(PROC))).sort((a, b) => (b.completed || "").localeCompare(a.completed || ""));
    drawHist();
  } catch (e) { $("hist").innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
}
function histWhen(t) { const p = parseProc(t.notes).proc; if (p && p.when) return p.when; const d = new Date(t.completed); return isNaN(d) ? "" : `${ymd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function drawHist() {
  const q = $("hq").value.trim().toLowerCase();
  const rows = hist.filter(t => !q || (t.title + " " + (t.notes || "")).toLowerCase().includes(q));
  let day = "", h = "";
  for (const t of rows) {
    const p = parseProc(t.notes).proc, w = histWhen(t);
    if (w.slice(0, 10) !== day) { day = w.slice(0, 10); h += `<div class="hday">${esc(day ? korDay(day) : "날짜 없음")}</div>`; }
    const n = p ? p.photos.length + p.pc : 0;
    h += `<div class="hi" data-hid="${esc(t.id)}"><div class="tt">${esc(t.title)}</div>
      <div class="mt">${esc(w.slice(11))}${p && p.by ? ` · ${esc(p.by)}` : ""}${n ? ` · 사진 ${n}장` : ""}</div>
      ${p && p.text ? `<div class="pt">${esc(p.text)}</div>` : ""}
      ${p && p.photos.length && hasDrive() ? `<div class="thumbs">${p.photos.slice(0, 4).map(id => `<img data-ph="${esc(id)}" alt="처리 사진">`).join("")}${p.photos.length > 4 ? `<span class="ph">+${p.photos.length - 4}장</span>` : ""}</div>` : ""}</div>`;
  }
  $("hist").innerHTML = h || `<p class="empty">${q ? "찾는 이력이 없어요." : "이 기간에 완료한 일이 없어요."}</p>`;
  fillPhotos($("hist"));
}
$("hq").addEventListener("input", drawHist);
$("hp").onchange = loadHist;
$("hist").onclick = e => {
  const el = e.target.closest("[data-hid]"); if (!el) return;
  const t = hist.find(x => x.id === el.dataset.hid); if (!t) return;
  const { base, proc: p } = parseProc(t.notes);
  sheet(`<h3>${esc(t.title)}</h3>
    <p style="color:var(--sub);font-size:14px;margin:0">완료 ${esc(histWhen(t))}${p && p.by ? ` · ${esc(p.by)}에서 처리` : ""}</p>
    ${p ? `<p style="white-space:pre-wrap">${esc(p.text || "(처리내용 없음)")}</p>` : `<p>처리내용 없이 완료한 일이에요.</p>`}
    ${p && p.photos.length ? (hasDrive() ? p.photos.map(id => `<img class="bigph" data-ph="${esc(id)}" alt="처리 사진">`).join("") : `<button class="btn" id="hDrive">사진 ${p.photos.length}장 보기 (드라이브 권한 허용)</button>`) : ""}
    ${p && p.pc ? `<p style="font-size:14px;color:var(--sub)">PC에서 붙인 사진 ${p.pc}장은 PC 레미의 처리이력 폴더에 있어요.</p>` : ""}
    ${base.trim() ? `<p style="font-size:13px;color:var(--sub);white-space:pre-wrap">${esc(base.replace(/\[레미-코넥스\][^\n]*/g, "").trim())}</p>` : ""}
    <div class="row"><button class="btn" id="hUndo">↩️ 할 일로 되돌리기</button><button class="btn pri grow" id="closeS">닫기</button></div>`);
  fillPhotos($("sheet"));
  $("closeS").onclick = closeSheet;
  if ($("hDrive")) $("hDrive").onclick = async () => { try { await ensureDrive(); closeSheet(); drawHist(); el.click(); } catch (er) { toast(er.message, true); } };
  $("hUndo").onclick = async () => {
    try { await guarded(() => api("PATCH", `${TASKS}/${encodeURIComponent(t.id)}`, { status: "needsAction", completed: null, deleted: false })); closeSheet(); loadHist(); }
    catch (er) { toast(er.message, true); }
  };
};

/* ───────── 버전 ───────── */
function showVersions(isNew) {
  const h = VER.history || [];
  sheet(`<h3>${isNew ? `레미 v${esc(VER.current)}로 업데이트됐어요 🎉` : `업데이트 기록 · 현재 v${esc(VER.current)}`}</h3>
    ${(isNew ? h.filter(x => String(x.v) === String(VER.current)) : h).map(x => `
      <p style="margin:14px 0 4px"><b>v${esc(x.v)}</b> <span style="color:var(--sub);font-size:14px">${esc(x.date || "")}</span></p>
      <ul style="margin:0;padding-left:20px">${(x.items || []).map(i => `<li>${esc(i)}</li>`).join("")}</ul>`).join("") || "<p>기록이 없어요.</p>"}
    <div class="row">${isNew ? `<button class="btn" id="allV">전체 기록</button>` : ""}<button class="btn pri grow" id="closeS">확인</button></div>`);
  $("closeS").onclick = closeSheet;
  if (isNew) $("allV").onclick = () => showVersions(false);
}
fetch("version.json", { cache: "no-store" }).then(r => r.json()).then(v => {
  VER = v; $("ver").textContent = "v" + v.current; $("ver").hidden = false;
  const seen = store.get("seenVer", "");
  if (seen !== v.current) { store.set("seenVer", v.current); if (seen) setTimeout(() => showVersions(true), 600); }
}).catch(() => {});
$("ver").onclick = () => showVersions(false);
// 다른 앱에서 '공유'로 보낸 글
const sp = new URLSearchParams(location.search);
const shared = [sp.get("title"), sp.get("text"), sp.get("url")].filter(Boolean).join("\n");
if (shared) { $("txt").value = shared; history.replaceState(null, "", location.pathname); }

if (!clientId) showLogin();
else if (tok && tok.exp > Date.now()) loadAll();
else if (store.get("signed", false)) {
  // 예전에 로그인했으면 첫 화면에서 버튼 한 번으로 다시 연결
  $("upcoming").innerHTML = `<p class="empty">화면을 한 번 누르면 일정을 불러와요.</p>`;
  tapBar(true);
} else showLogin();
if (shared) setTimeout(() => $("go").click(), 300);
if (clientId && store.get("signed", false)) gis().catch(() => { gisReady = null; });   // 누르는 순간 바로 열 수 있게 미리 준비
})();
