/* 레미 앱 - 글(또는 사진에서 읽은 글)에서 일정 이름/날짜/시간/장소 찾기
   PC 레미(일정비서) smart_parse.py / file_import.parse_quick 를 옮긴 것.
   parseText(text, today) -> {mode:"single", event} | {mode:"multi", items:[...]} | null
   parseQuick(text, today) -> {kind:"event", event} | {kind:"task", title} | {kind:"paste"}
   event = {title, date, end_date, start_time, end_time, location, memo, guessed} */
(function (G) {
  const pad = n => String(n).padStart(2, "0");
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const WD = "일월화수목금토";

  const TITLE_KEYS = ["행사명", "회의명", "교육명", "과정명", "건명", "제목", "사업명", "명칭", "행사", "회의", "교육", "모임", "안건", "주제", "일정명"];
  const TIME_KEYS = ["일시", "일자", "날짜", "기간", "시간", "일정", "교육기간", "행사일", "행사일시", "회의일시", "교육일시", "개최일시", "시행일", "모임일시", "때"];
  const PLACE_KEYS = ["장소", "위치", "교육장소", "행사장소", "회의장소", "개최장소", "모임장소", "곳", "주소", "회의실"];
  const EVENT_WORDS = ["회의", "워크숍", "워크샵", "교육", "행사", "설명회", "간담회", "송년회", "신년회", "회식", "세미나", "점검", "훈련", "보고회", "면담", "방문", "예약", "약속", "모임", "포럼", "연수", "총회", "발표", "시험", "검진", "출장", "미팅", "결혼식", "돌잔치", "장례", "생일", "파티", "축제", "공연", "진료", "치과", "병원", "당직", "숙직", "일직"];
  const P_FIELD = /^[\s\d.)\-–□■○●◦•▪·*※>#가-하]{0,6}?[.)]?\s*((?:[가-힣]\s*){1,6}?)\s*[:：]\s*(.+)$/;
  const P_FIELD_NC = /^[\s\d.)\-–□■○●◦•▪·*※>#]{0,6}\s*(일\s*시|장\s*소|일\s*자|기\s*간|위\s*치|시\s*간|날\s*짜|행\s*사\s*명|회\s*의\s*명|교\s*육\s*명)\s+(.+)$/;
  const P_ENDING = /\s*(?:이|가|을|를|은|는|도)?\s*(?:있습니다|있어요|있음|있으니.*|예정입니다|예정이에요|예정|진행됩니다|진행합니다|진행|개최됩니다|개최합니다|개최|열립니다|열려요|합니다|해요|입니다|이에요|예요|하오니.*|바랍니다.*|참석.*|부탁.*|알려드립니다.*|안내드립니다.*|있을 예정.*)[.!~ㅎㅋ^]*\s*$/;
  const P_DOC_TAIL = /\s*(?:을|를)?\s*(?:(?:개최|실시|시행|운영|참석|참가)\s*)?(?:알림|안내|통보|공지|협조\s*요청|요청|알려드립니다|안내드립니다)\s*$/;
  const P_PLACE = /[(（[]?\s*(?:장소|위치)\s*[:：]?\s*([^\n,/|)）\]]+)[)）\]]?/;
  const P_RANGE = /^[\s()（）월화수목금토일요.]*[~∼\-–부터]/;

  function key(s) { return s.replace(/\s+/g, ""); }

  /* ── 날짜 ── */
  function mk(y, m, d) { const t = new Date(y, m - 1, d); return t.getMonth() === m - 1 ? t : null; }
  function inferYear(m, d, today) {
    let t = mk(today.getFullYear(), m, d);
    if (t && t < new Date(today.getFullYear(), today.getMonth() - 2, today.getDate())) t = mk(today.getFullYear() + 1, m, d);
    return t;
  }
  function findDates(s, today) {
    const out = [];
    const push = (t, i, j) => { if (t && !out.some(o => i < o.j && j > o.i)) out.push({ d: ymd(t), i, j }); };
    let m;
    const r1 = /(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*일?\.?/g;
    while ((m = r1.exec(s))) push(mk(+m[1], +m[2], +m[3]), m.index, m.index + m[0].length);
    const r2 = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/g;
    while ((m = r2.exec(s))) push(inferYear(+m[1], +m[2], today), m.index, m.index + m[0].length);
    const r3 = /(^|[^\d.:])(\d{1,2})\s*[./]\s*(\d{1,2})(?![\d:]|\s*[./]\s*\d)\.?/g;
    while ((m = r3.exec(s))) {
      const a = +m[2], b = +m[3];
      if (a >= 1 && a <= 12 && b >= 1 && b <= 31) push(inferYear(a, b, today), m.index + m[1].length, m.index + m[0].length);
    }
    const r4 = /(오늘|내일|낼|모레|글피)/g;
    while ((m = r4.exec(s))) {
      const n = { 오늘: 0, 내일: 1, 낼: 1, 모레: 2, 글피: 3 }[m[1]];
      const t = new Date(today); t.setDate(t.getDate() + n); push(t, m.index, m.index + m[0].length);
    }
    const r5 = /(이번\s*주|금주|다음\s*주|담주|차주|다다음\s*주)?\s*([월화수목금토일])요일/g;
    while ((m = r5.exec(s))) {
      const wd = WD.indexOf(m[2]);
      const w = m[1] ? key(m[1]) : "";
      const t = new Date(today);
      const mon = new Date(today); mon.setDate(mon.getDate() - ((today.getDay() + 6) % 7));   // 이번 주 월요일
      const offs = (wd + 6) % 7;
      if (!w) { let diff = (wd - today.getDay() + 7) % 7; t.setDate(t.getDate() + diff); }
      else {
        const weeks = /다다음/.test(w) ? 2 : /다음|담|차/.test(w) ? 1 : 0;
        t.setTime(mon.getTime()); t.setDate(mon.getDate() + weeks * 7 + offs);
      }
      push(t, m.index + (m[0].length - m[0].trimStart().length), m.index + m[0].length);
    }
    return out.sort((a, b) => a.i - b.i);
  }

  /* ── 시간 ── */
  function adj(mark, h) {
    if (/오후|저녁|밤/.test(mark) && h < 12) return h + 12;
    if (/낮/.test(mark) && h < 6) return h + 12;
    if (/오전|새벽|아침/.test(mark) && h === 12) return 0;
    if (!mark && h >= 1 && h <= 7) return h + 12;      // '3시 치과' → 오후
    return h;
  }
  function findTimes(s, skip) {
    const out = [];
    const busy = (i, j) => (skip || []).some(o => i < o.j && j > o.i) || out.some(o => i < o.j && j > o.i);
    let m;
    const r1 = /(오전|오후|아침|낮|저녁|밤|새벽)?\s*(\d{1,2}):(\d{2})/g;
    while ((m = r1.exec(s))) {
      const i = m.index + (m[0].length - m[0].trimStart().length), j = m.index + m[0].length;
      const h = adj(m[1] || (out.length && /오후|저녁|밤/.test(out[out.length - 1].mark) ? out[out.length - 1].mark : ""), +m[2]);
      if (+m[2] < 24 && +m[3] < 60 && !busy(i, j)) out.push({ t: `${pad(h)}:${m[3]}`, i, j, mark: m[1] || "" });
    }
    const r2 = /(오전|오후|아침|낮|저녁|밤|새벽)?\s*(\d{1,2})\s*시(?!간)\s*(?:(\d{1,2})\s*분|(반))?/g;
    while ((m = r2.exec(s))) {
      const i = m.index + (m[0].length - m[0].trimStart().length), j = m.index + m[0].length;
      if (+m[2] > 24 || busy(i, j)) continue;
      const prev = out.filter(o => o.i < i).pop();
      const mark = m[1] || (prev && prev.mark) || "";
      const h = adj(mark, +m[2]) % 24, mi = m[3] ? +m[3] : m[4] ? 30 : 0;
      out.push({ t: `${pad(h)}:${pad(mi)}`, i, j, mark });
    }
    return out.sort((a, b) => a.i - b.i);
  }

  function datetimeFrom(text, today) {
    const ds = findDates(text, today);
    const ts = findTimes(text, ds);
    const d0 = ds[0] ? ds[0].d : "";
    let endD = "";
    if (ds.length >= 2 && P_RANGE.test(text.slice(ds[0].j, ds[1].i) || "x") && ds[1].d > d0) endD = ds[1].d;
    let st = ts[0] ? ts[0].t : "", et = ts[1] ? ts[1].t : "";
    if (et && et <= st && !endD) et = "";
    return { d0, endD, st, et, spans: ds.concat(ts) };
  }

  function mask(s, spans) {
    spans = spans.slice().sort((a, b) => a.i - b.i);
    let out = "", last = 0;
    for (const sp of spans) { if (sp.i < last) continue; out += s.slice(last, sp.i) + "|"; last = sp.j; }
    return out + s.slice(last);
  }

  function cleanTitle(t) {
    t = t.replace(/[|]+/g, " ").replace(/[[\]【】「」『』<>〈〉《》]+/g, " ").trim();
    t = t.replace(/^[\s,.\-–~∼:：·•○●□■※*#>()]+/, "");
    t = t.replace(/^(?:에는|에|부터|까지|에서|은|는)\s+/, "");
    t = t.replace(/[ㄱ-ㅎㅏ-ㅣ~!^]+\s*$/, "");
    for (let k = 0; k < 3; k++) {
      const n = t.replace(P_ENDING, "").replace(P_DOC_TAIL, "").trim();
      if (n === t) break; t = n;
    }
    t = t.replace(/^(?:\(\s*[월화수목금토일]\s*\)|요일)\s*/, "");
    t = t.replace(/[\s,.\-–~∼:：·()]+$/, "").replace(/\s{2,}/g, " ").trim();
    return t.slice(0, 60);
  }

  function placeFromSentence(masked) {
    const m = masked.match(/([^|,.\n]{2,40}?)\s*에서/);
    if (!m) return ["", masked];
    let p = m[1].replace(/^\s*(?:에는|에|부터|까지|,)\s*/, "").replace(/^(?:은|는)\s+/, "").trim();
    p = p.replace(/^(?:오전|오후|저녁|아침|밤|낮)\s*/, "");
    if (p.length < 2) return ["", masked];
    return [p, masked.slice(0, m.index) + " | " + masked.slice(m.index + m[0].length)];
  }

  function fields(lines) {
    const out = {};
    for (const ln of lines) {
      const m = ln.match(P_FIELD) || ln.match(P_FIELD_NC);
      if (!m) continue;
      const k = key(m[1]), v = m[2].trim();
      if (!v) continue;
      for (const [name, keys] of [["title", TITLE_KEYS], ["time", TIME_KEYS], ["place", PLACE_KEYS]]) {
        if (!(name in out) && (keys.includes(k) || keys.some(x => x.length >= 2 && k.endsWith(x)))) { out[name] = v; break; }
      }
    }
    return out;
  }

  function fromLine(line, today) {
    const dt = datetimeFrom(line, today);
    let masked = mask(line, dt.spans), place;
    [place, masked] = placeFromSentence(masked);
    const pm = masked.match(P_PLACE);
    if (!place && pm) { place = pm[1].trim(); masked = masked.replace(P_PLACE, " "); }
    const parts = masked.split(/\s*\|\s*/).filter(p => cleanTitle(p));
    const best = parts.slice().reverse().find(p => EVENT_WORDS.some(w => p.includes(w))) || parts[parts.length - 1] || line;
    return { title: cleanTitle(best) || "새 일정", date: dt.d0, end_date: dt.endD, start_time: dt.st, end_time: dt.et, location: (place || "").replace(/^[\s,.]+|[\s,.]+$/g, ""), memo: "" };
  }

  function parseText(text, today) {
    today = today || new Date();
    text = String(text || "").replace(/\r/g, "");
    const lines = text.split("\n").map(s => s.trim()).filter(Boolean);
    if (!lines.length) return null;
    const f = fields(lines);

    if (!("time" in f)) {
      const multi = lines.map(ln => findDates(ln, today).length ? fromLine(ln, today) : null).filter(Boolean);
      const keys = new Set(multi.map(c => c.date + c.start_time));
      if (multi.length >= 2 && keys.size >= 2) return { mode: "multi", items: multi };
    }

    let dt = datetimeFrom(f.time || lines.join(" "), today);
    if (!dt.d0) { const d2 = datetimeFrom(lines.join(" "), today); dt = { ...d2, st: dt.st || d2.st, et: dt.et || d2.et }; }
    let guessed = false, date = dt.d0;
    if (!date) { date = ymd(today); guessed = true; }

    let place = f.place || "";
    let title = cleanTitle(f.title || "");
    const free = lines.filter(ln => !P_FIELD.test(ln) && !P_FIELD_NC.test(ln));
    if (!title && free.length) {
      let cand = free.find(ln => EVENT_WORDS.some(w => ln.includes(w)));
      if (!cand) cand = free.find(ln => findDates(ln, today).length || findTimes(ln).length) || free[0];
      const sents = cand.split(/(?<=[.!?])\s+/).filter(x => x.trim());
      if (sents.length > 1) cand = sents.find(x => EVENT_WORDS.some(w => x.includes(w))) || sents.find(x => findDates(x, today).length) || sents[0];
      const c = fromLine(cand, today);
      title = c.title; if (!place) place = c.location;
      // 행사 단어가 없는 첫 줄(포스터 제목)이 더 나을 때
      if ((!title || title === "새 일정") && lines[0] !== cand) title = cleanTitle(lines[0]);
    }
    if (!place) { const m = text.match(P_PLACE); if (m) place = m[1].trim(); }
    if (!place) {
      const all = lines.join(" ");
      const [p] = placeFromSentence(mask(all, datetimeFrom(all, today).spans));
      if (p && !/시간|오전|오후/.test(p)) place = p;
    }
    if (!place) place = guessPlace(lines);
    return { mode: "single", event: { title: title || "새 일정", date, end_date: dt.endD, start_time: dt.st, end_time: dt.et, location: place.replace(/^[\s,.]+|[\s,.]+$/g, ""), memo: "", guessed } };
  }

  const PLACE_WORDS = ["층", "실", "관", "홀", "센터", "강당", "역", "호", "빌딩", "회관", "학교", "청", "공원", "카페", "식당", "병원", "타워", "광장", "체육관", "도서관", "연수원", "교육장", "호텔", "점"];
  function guessPlace(lines) {
    for (const ln of lines) {
      const m = ln.match(/^\S{1,4}(?:\s\S)?\s{2,}(.+)$/);
      if (!m) continue;
      const v = m[1].trim();
      if (/\d{1,2}\s*[:시월]|\d{4}\s*[.년]/.test(v)) continue;
      if (PLACE_WORDS.some(w => v.includes(w)) && v.length <= 40) return v;
    }
    return "";
  }

  function looksLikePaste(t) { t = t || ""; return t.trim().includes("\n") || t.length > 45 || P_FIELD.test(t); }

  function parseQuick(text, today) {
    today = today || new Date();
    if (looksLikePaste(text)) return { kind: "paste" };
    const ds = findDates(text, today), ts = findTimes(text, ds);
    if (!ds.length && !ts.length) return { kind: "task", title: text.trim() };
    const c = fromLine(text, today);
    if (!c.date) c.date = ymd(today);
    return { kind: "event", event: c };
  }

  /* OCR 결과 다듬기: 한 글자씩 띄어진 한글 붙이기, 흔한 오인식 */
  function cleanOcr(text) {
    const LABEL = /^([\s\d.)\-–□■○●◦•▪·*※>#가-하]{0,4}?[.)]?\s*)(일\s*시|장\s*소|일\s*자|기\s*간|위\s*치|시\s*간|날\s*짜|대\s*상|주\s*소|행\s*사\s*명|회\s*의\s*명|교\s*육\s*명|제\s*목)\s*[:：]?\s+/;
    const join1 = s => s.replace(/(?:^|(?<=\s))((?:[가-힣]\s){1,}[가-힣])(?=\s|$)/g, m => m.replace(/\s/g, ""));
    return text.split("\n").map(s => {
      const lm = s.match(LABEL);
      if (lm) s = lm[1] + lm[2].replace(/\s/g, "") + ": " + join1(s.slice(lm[0].length));
      else if (/(?:[가-힣]\s){2,}[가-힣]/.test(s)) s = join1(s);
      s = s.replace(/(\d)\s*증(?=\s|$|[가-힣])/g, "$1층");
      s = s.replace(/(\d{1,2}:\d{2}\s*[~∼\-–]\s*)(\d{1,2})[.,](\d{2})\b/g, "$1$2:$3");
      s = s.replace(/：/g, ":").replace(/∼/g, "~").replace(/[|]/g, " ");
      return s.trim();
    }).filter(Boolean).join("\n");
  }

  G.IJParse = { parseText, parseQuick, looksLikePaste, cleanOcr, findDates, findTimes, ymd };
})(typeof window !== "undefined" ? window : globalThis);
