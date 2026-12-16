/* bac-math-trainer: static study app for the Romanian Bac (Matematică, M_mate-info).
   No build step, no backend. All progress lives in localStorage (versioned). */
(function () {
  "use strict";
  const MD = window.MD;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = MD.esc;
  const APP_VERSION = "1.0.2";
  const KEY = "bacmathro.progress";
  const SCHEMA = 1;

  // ------------------------------------------------------------------ dates
  const dayNum = (d = new Date()) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
  const dayKey = (n) => new Date(n * 864e5).toISOString().slice(0, 10);
  const TODAY = () => dayNum(window.__fakeNow ? new Date(window.__fakeNow) : new Date());
  const weekNum = (n) => Math.floor((n + 3) / 7);

  // ------------------------------------------------------------------ data
  let Q = [], BYID = {}, PAPERS = [], CATS = [], CATBY = {}, GUIDE = "";
  let SUBJ_I_CATS = []; // category ids used in Subject I, computed at boot
  let YMIN = 2010, YMAX = 2027; // year range of the data, set at boot

  // ------------------------------------------------------------------ state
  const fresh = () => ({
    schema: SCHEMA, created: Date.now(), onboarded: false,
    settings: { goal: 20, sound: null, haptics: true, soundOffered: false },
    xp: 0, items: {}, cat: {}, prior: {}, days: {},
    streak: { n: 0, last: null, freezes: 0, best: 0, frozen: [] },
    papers: [], badges: {}, cards: {}, road: { skip: {} },
    chal: {}, boss: {}, gradeHist: {}, totals: { answered: 0, correct: 0, reviewsCleared: 0, chests: 0, bestCombo: 0 },
  });
  let S = fresh();

  function migrate(o) {
    const base = fresh();
    if (!o || typeof o !== "object") return base;
    // future schema changes go here (if o.schema < 2 ...). Unknown keys are kept; missing keys filled.
    const out = Object.assign(base, o);
    out.settings = Object.assign(fresh().settings, o.settings || {});
    out.streak = Object.assign(fresh().streak, o.streak || {});
    out.totals = Object.assign(fresh().totals, o.totals || {});
    out.road = Object.assign({ skip: {} }, o.road || {});
    out.schema = SCHEMA;
    return out;
  }
  function load() {
    try { S = migrate(JSON.parse(localStorage.getItem(KEY))); } catch (e) { S = fresh(); }
    // ask the browser not to evict progress under storage pressure / Safari's 7-day rule
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { console.warn(e); } }

  // ------------------------------------------------------------------ levels
  const TIERS = ["Nota 5", "Nota 5.5", "Nota 6", "Nota 6.5", "Nota 7", "Nota 7.5", "Nota 8", "Nota 8.5", "Nota 9", "Nota 9.5"];
  const MAXL = 21;
  const lvlXP = (L) => Math.round(60 * Math.pow(L - 1, 1.8));
  function levelOf(xp) { let L = 1; while (L < MAXL && xp >= lvlXP(L + 1)) L++; return L; }
  function levelTitle(L) { return L >= MAXL ? "10 perfect" : TIERS[Math.floor((L - 1) / 2)] + " · " + (L % 2 ? "I" : "II"); }

  // ------------------------------------------------------------------ mastery & grade
  const BOXDAYS = [0, 1, 2, 4, 8, 16, 35];
  function catStats(c) {
    const hist = S.cat[c] || [];
    const n = hist.length, sum = hist.reduce((a, b) => a + b, 0);
    const pr = S.prior[c];
    const hasP = pr !== undefined && pr !== null;
    const e = n + (hasP ? 3 : 0);
    const acc = e ? ((hasP ? pr * 3 : 0) + sum) / e : 0;
    let seen = 0, boxSum = 0;
    for (const id in S.items) { const q = BYID[id]; if (q && q.category === c) { seen++; boxSum += S.items[id].b; } }
    const boxAvg = seen ? boxSum / seen / 6 : 0;
    const coverage = Math.min(1, seen / 12);
    const conf = Math.min(1, e / 12);
    const last20acc = n ? sum / n : 0;
    const mastered = n >= 20 && last20acc >= 0.9;
    let m = e ? Math.round(100 * (0.7 * acc * conf + 0.2 * boxAvg + 0.1 * coverage)) : 0;
    if (mastered) m = Math.max(m, 90); else m = Math.min(m, 89);
    return { n, acc, last20acc, seen, mastered, mastery: m, est: estimate(acc, e) };
  }
  function placementBase() {
    const v = Object.values(S.prior).filter((x) => x !== null && x !== undefined);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0.35;
  }
  function estimate(acc, e) { const conf = Math.min(1, e / 10); return conf * acc + (1 - conf) * placementBase() * 0.9; }
  function predictedGrade() {
    let w = 0, s = 0;
    for (const c of CATS) { const st = catStats(c.id); w += c.weight; s += c.weight * st.est; }
    return Math.max(1, Math.min(10, 1 + 9 * (w ? s / w : 0)));
  }
  function levers() {
    const W = CATS.reduce((a, c) => a + c.weight, 0);
    return CATS.map((c) => { const st = catStats(c.id); return { c, gain: 9 * c.weight * Math.max(0, 0.95 - st.est) / W }; }).sort((a, b) => b.gain - a.gain);
  }
  const hoursLeft = () => { const n = new Date(); return Math.max(1, 24 - n.getHours()); };
  const bossDaysLeft = () => 7 - ((TODAY() + 3) % 7);
  function tomorrowPreview() {
    const t = TODAY();
    const n = Object.values(S.items).filter((it) => it.d <= t + 1 && it.b < 6).length;
    return n;
  }
  function masterySnapshot() { const o = {}; for (const c of CATS) o[c.id] = catStats(c.id).mastery; return o; }
  function correctToMaster(c) {
    const hist = (S.cat[c] || []).slice();
    for (let k = 1; k <= 20; k++) {
      hist.push(1); if (hist.length > 20) hist.shift();
      if (hist.length >= 20 && hist.reduce((a, b) => a + b, 0) / hist.length >= 0.9) return k;
    }
    return 21;
  }

  // ------------------------------------------------------------------ streak
  function checkStreakOnLoad() {
    const t = TODAY(), st = S.streak;
    if (st.last === null || st.n === 0) return;
    const gap = t - st.last;
    if (gap <= 1) return;
    const missed = gap - 1;
    if (st.freezes >= missed) {
      st.freezes -= missed;
      for (let d = st.last + 1; d < t; d++) st.frozen.push(d);
      st.last = t - 1;
      save();
      setTimeout(() => toast("🧊", `Îngheț de serie folosit pentru ${missed} ${missed > 1 ? "zile" : "zi"} ratate. Seria ta de ${st.n} zile este în siguranță.`), 600);
    } else {
      const was = st.n;
      st.n = 0; save();
      setTimeout(() => toast("🌱", `Început nou azi. Cea mai bună serie a ta este de ${Math.max(st.best, was)} zile — doboară-o.`), 600);
    }
  }
  const streakNow = () => (S.streak.last !== null && TODAY() - S.streak.last <= 1 ? S.streak.n : 0);
  const todayRec = () => (S.days[dayKey(TODAY())] ||= { a: 0, c: 0, xp: 0 });

  // ------------------------------------------------------------------ badges
  const BADGES = [
    { id: "first", e: "🎯", n: "Primul sânge", d: "Primul răspuns corect" },
    { id: "placed", e: "🧭", n: "Calibrat", d: "Încheie testul de plasare" },
    { id: "q100", e: "💯", n: "Centurie", d: "Răspunde la 100 de întrebări" },
    { id: "q500", e: "🏋️", n: "Muncitorul", d: "Răspunde la 500 de întrebări" },
    { id: "qall", e: "🗺️", n: "Ai văzut tot", d: "Încearcă fiecare item din bancă" },
    { id: "combo10", e: "🔥", n: "În flăcări", d: "10 corecte la rând" },
    { id: "perfect", e: "✨", n: "Fără greșeli", d: "O rundă rapidă perfectă" },
    { id: "s3", e: "📅", n: "Obișnuință", d: "Serie de 3 zile" },
    { id: "s7", e: "🗓️", n: "Războinicul săptămânii", d: "Serie de 7 zile" },
    { id: "s30", e: "🏔️", n: "De neclintit", d: "Serie de 30 de zile" },
    { id: "rev50", e: "♻️", n: "Expert în recapitulare", d: "Termină 50 de iteme de recapitulare" },
    { id: "theory", e: "📚", n: "Teorie gata", d: "Învață fiecare fișă de teorie" },
    { id: "cat1", e: "🏅", n: "Specialist", d: "Stăpânește o categorie" },
    { id: "subj1", e: "🥇", n: "Subiectul I stăpânit", d: "Stăpânește toate categoriile de la Subiectul I" },
    { id: "allcats", e: "🧠", n: "Complet", d: "Stăpânește toate categoriile" },
    { id: "paper1", e: "📝", n: "Lucrare completă", d: "Termină prima ta lucrare completă" },
    { id: "paper9", e: "🚀", n: "Peste nouă", d: "Notă ≥ 9 la o lucrare completă" },
    { id: "paper10", e: "👑", n: "10 perfect", d: "Nota 10 la o lucrare completă" },
    { id: "boss", e: "🐉", n: "Ucigașul bossului", d: "Învinge un boss săptămânal (≥ 8.5)" },
    { id: "chal7", e: "⚡", n: "Provocatorul", d: "Câștigă 7 provocări zilnice" },
    { id: "ready", e: "🎓", n: "Pregătit pentru examen", d: "Atinge ultima etapă din traseu" },
  ];
  function checkBadges(ctx = {}) {
    const got = [];
    const give = (id) => { if (!S.badges[id]) { S.badges[id] = Date.now(); got.push(BADGES.find((b) => b.id === id)); } };
    const T = S.totals;
    if (T.correct >= 1) give("first");
    if (S.placed) give("placed");
    if (T.answered >= 100) give("q100");
    if (T.answered >= 500) give("q500");
    if (Object.keys(S.items).length >= Q.length) give("qall");
    if (T.bestCombo >= 10) give("combo10");
    if (ctx.perfect) give("perfect");
    const sn = streakNow();
    if (sn >= 3) give("s3"); if (sn >= 7) give("s7"); if (sn >= 30) give("s30");
    if (T.reviewsCleared >= 50) give("rev50");
    if (Object.keys(S.cards).length >= CATS.length) give("theory");
    const ms = CATS.map((c) => catStats(c.id));
    if (ms.some((m) => m.mastered)) give("cat1");
    if (SUBJ_I_CATS.every((c) => catStats(c).mastered)) give("subj1");
    if (ms.every((m) => m.mastered)) give("allcats");
    if (S.papers.length) give("paper1");
    if (S.papers.some((p) => p.g >= 9)) give("paper9");
    if (S.papers.some((p) => p.g >= 9.995)) give("paper10");
    if (Object.values(S.boss).some((g) => g >= 8.5)) give("boss");
    if (Object.values(S.chal).filter((v) => v === 2).length >= 7) give("chal7");
    if (roadmap().every((s) => s.done)) give("ready");
    return got;
  }

  // ------------------------------------------------------------------ roadmap
  function roadmap() {
    const ms = CATS.map((c) => catStats(c.id));
    const avg = ms.reduce((a, m) => a + m.mastery, 0) / ms.length;
    const cards = Object.keys(S.cards).length;
    const drilled = ms.filter((m) => m.mastery >= 60).length;
    const good = S.papers.filter((p) => p.g >= 9);
    const goodPapers = new Set(good.map((p) => p.p)).size;
    const last3 = S.papers.slice(-3);
    const last3avg = last3.length === 3 ? last3.reduce((a, p) => a + p.g, 0) / 3 : 0;
    const high = ms.filter((m) => m.mastery >= 85).length;
    const st = [
      { id: "theory", n: "Fișe de teorie", d: `Învață cele ${CATS.length} fișe „ce trebuie să stăpânești”: regulile pe care le punctează baremul.`, prog: cards / CATS.length, label: `${cards}/${CATS.length} fișe`, unlock: true, go: "#/skills" },
      { id: "drills", n: "Exersări pe categorii", d: "Exersează fiecare categorie până la 60% stăpânire, începând cu cea mai mare.", prog: drilled / CATS.length, label: `${drilled}/${CATS.length} categorii ≥ 60%`, unlockRule: "Se deblochează după 8 fișe de teorie", unlockOk: cards >= 8, go: "#/practice" },
      { id: "papers", n: "Lucrări complete, cele mai noi primele", d: "Condiții de examen, barem strict. Mai întâi Modelul 2027, apoi 2026, 2025… Obiectiv: 5 lucrări cu notă ≥ 9.", prog: Math.min(1, goodPapers / 5), label: `${goodPapers}/5 lucrări ≥ 9`, unlockRule: "Se deblochează la 60% stăpânire medie", unlockOk: avg >= 60, go: "#/papers" },
      { id: "ready", n: "Pregătit pentru examen", d: "Fiecare categorie ≥ 85% și media ultimelor 3 lucrări ≥ 9.5. Asta înseamnă un 10.", prog: (Math.min(1, high / CATS.length) + Math.min(1, last3avg / 9.5)) / 2, label: `${high}/${CATS.length} la 85% · ultimele 3 lucrări ${last3avg ? last3avg.toFixed(2) : "–"}`, unlockRule: "Se deblochează după etapa 3", unlockOk: goodPapers >= 5, go: "#/papers" },
    ];
    st[0].done = cards >= CATS.length;
    st[1].done = drilled === CATS.length;
    st[2].done = goodPapers >= 5;
    st[3].done = high === CATS.length && last3avg >= 9.5;
    for (let i = 0; i < st.length; i++) {
      st[i].unlocked = i === 0 || st[i - 1].done || st[i].unlockOk || !!S.road.skip[st[i].id];
      st[i].skipped = !!S.road.skip[st[i].id];
    }
    return st;
  }
  const currentStage = () => { const r = roadmap(); return r.find((s) => !s.done) || r[r.length - 1]; };

  // ------------------------------------------------------------------ queues
  const dueItems = () => Object.entries(S.items).filter(([id, it]) => BYID[id] && it.d <= TODAY() && it.b < 6 && Date.now() - it.t > 10 * 60e3).map(([id]) => id)
    .sort((a, b) => S.items[a].b - S.items[b].b || S.items[a].d - S.items[b].d);
  const mistakes = () => Object.entries(S.items).filter(([id, it]) => BYID[id] && it.r < 1).sort((a, b) => b[1].t - a[1].t).map(([id]) => id);
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  function seeded(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  function weakestCats(k = 3) {
    return CATS.slice().filter((c) => c.count >= 10).map((c) => ({ c, m: catStats(c.id).mastery }))
      .sort((a, b) => a.m - b.m || b.c.weight - a.c.weight).slice(0, k).map((x) => x.c.id);
  }
  function quickRoundQueue() {
    const due = dueItems().slice(0, 4);
    const used = new Set(due);
    const weak = weakestCats(4);
    const pool = Q.filter((q) => !used.has(q.id) && !q.thin && q.points <= 6 && q.year >= 2015);
    const out = due.slice();
    let w = 0, guard = 0;
    while (out.length < 9 && guard++ < 400) {
      const c = weak[w++ % weak.length];
      const cand = pool.filter((q) => q.category === c && !used.has(q.id));
      if (!cand.length) continue;
      const unseen = cand.filter((q) => !S.items[q.id]);
      const pick = (unseen.length ? unseen : cand)[Math.floor(Math.random() * (unseen.length || cand.length))];
      out.push(pick.id); used.add(pick.id);
    }
    // one random item from anywhere for variety
    const any = shuffle(pool.filter((q) => !used.has(q.id)))[0];
    if (any) out.push(any.id);
    return shuffle(out.slice(0, 10));
  }
  function dailyChallenge() {
    const t = TODAY();
    const rnd = seeded(t * 7919);
    const weak = weakestCats(3);
    const c = weak[Math.floor(rnd() * weak.length)] || CATS[0].id;
    let cand = Q.filter((q) => q.category === c && !q.thin && q.points >= 5 && q.year >= 2019 && !(S.items[q.id] && S.items[q.id].r === 1));
    if (!cand.length) cand = Q.filter((q) => q.points >= 5);
    return cand[Math.floor(rnd() * cand.length)].id;
  }
  function weeklyBoss() {
    const done = new Set(S.papers.filter((p) => p.g >= 9).map((p) => p.p));
    const cur = PAPERS.filter((p) => !p.layoutOld);
    const p = cur.find((x) => !done.has(x.paper)) || PAPERS[0];
    return p.paper;
  }

  // ------------------------------------------------------------------ sound & haptics
  let AC = null;
  function tone(freqs, dur = 0.09, type = "sine", gap = 0.07, vol = 0.12) {
    if (!S.settings.sound) return;
    try {
      AC ||= new (window.AudioContext || window.webkitAudioContext)();
      const t0 = AC.currentTime;
      freqs.forEach((f, i) => {
        const o = AC.createOscillator(), g = AC.createGain();
        o.type = type; o.frequency.value = f;
        g.gain.setValueAtTime(0, t0 + i * gap);
        g.gain.linearRampToValueAtTime(vol, t0 + i * gap + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * gap + dur + 0.15);
        o.connect(g).connect(AC.destination);
        o.start(t0 + i * gap); o.stop(t0 + i * gap + dur + 0.2);
      });
    } catch (e) { /* audio not available */ }
  }
  const SFX = {
    right: () => tone([660, 990], 0.08, "triangle"),
    combo: () => tone([660, 880, 1320], 0.07, "triangle", 0.05),
    partly: () => tone([520, 600], 0.08, "sine"),
    wrong: () => tone([220, 180], 0.12, "sawtooth", 0.09, 0.05),
    level: () => tone([523, 659, 784, 1047, 1319], 0.12, "triangle", 0.09),
    chest: () => tone([880, 1175, 1568, 2093], 0.06, "sine", 0.05),
    goal: () => tone([784, 988, 1175], 0.1, "triangle", 0.08),
  };
  const buzz = (p) => { if (S.settings.haptics && navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) try { navigator.vibrate(p); } catch (e) { } };

  // KaTeX: $...$ and $$...$$ inside rendered markdown (MD keeps the TeX intact)
  const renderMath = (el) => {
    if (!el || !window.renderMathInElement) return;
    try { renderMathInElement(el, { delimiters: [{ left: "$$", right: "$$", display: true }, { left: "$", right: "$", display: false }], throwOnError: false }); } catch (e) { }
  };

  // ------------------------------------------------------------------ fx
  function toast(ic, html, ms = 3200, btn) {
    const box = $("#toasts");
    const el = document.createElement("div");
    el.className = "toast";
    el.innerHTML = `<span class="ic">${ic}</span><div class="grow">${html}</div>` + (btn ? `<button class="btn sm primary">${btn.label}</button>` : "");
    if (btn) el.querySelector("button").onclick = () => { btn.fn(); close(); };
    box.appendChild(el);
    const close = () => { el.classList.add("out"); setTimeout(() => el.remove(), 300); };
    setTimeout(close, ms);
  }
  function floatXP(n, x, y) {
    const el = document.createElement("div");
    el.className = "float-xp";
    el.textContent = "+" + n + " XP";
    el.style.left = (x ?? innerWidth / 2) + "px";
    el.style.top = (y ?? innerHeight / 2) + "px";
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1200);
  }
  function confetti(power = 1, ox, oy) {
    const cv = document.createElement("canvas");
    cv.id = "confetti";
    document.body.appendChild(cv);
    const dpr = devicePixelRatio || 1;
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
    const cx = cv.getContext("2d"); cx.scale(dpr, dpr);
    const cols = ["#8b6bff", "#c8f53c", "#ff8a3d", "#2fe39b", "#ff5d73", "#5cc8ff", "#ffc847"];
    const P = [];
    const N = Math.round(140 * power);
    for (let i = 0; i < N; i++) P.push({
      x: (ox ?? innerWidth / 2) + (Math.random() - .5) * 40, y: oy ?? innerHeight * 0.42,
      vx: (Math.random() - .5) * 15 * Math.max(.5, power), vy: -Math.random() * 15 * Math.max(.55, power) - 4, r: Math.random() * 6 + 4,
      c: cols[i % cols.length], a: Math.random() * 6, va: (Math.random() - .5) * .4, life: 0,
    });
    let f = 0;
    (function step() {
      cx.clearRect(0, 0, innerWidth, innerHeight);
      for (const p of P) {
        p.vy += 0.38; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.a += p.va;
        cx.save(); cx.translate(p.x, p.y); cx.rotate(p.a); cx.fillStyle = p.c;
        cx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); cx.restore();
      }
      if (++f < (power < .5 ? 70 : 150)) requestAnimationFrame(step); else cv.remove();
    })();
  }
  function modal(html, onClose) {
    const ov = document.createElement("div");
    ov.className = "overlay";
    ov.innerHTML = `<div class="modal">${html}</div>`;
    document.body.appendChild(ov);
    const close = () => { ov.remove(); onClose && onClose(); };
    ov.addEventListener("click", (e) => { if (e.target === ov || e.target.closest("[data-close]")) close(); });
    return { el: ov, close };
  }
  function countUp(el, from, to, ms = 900, dec = 0) {
    const t0 = performance.now();
    // shortcut: rAF pauses in hidden tabs, so always land on the final value; upgrade if animation is ever needed in background
    setTimeout(() => { el.textContent = Number(to).toFixed(dec); }, ms + 80);
    (function step(t) {
      const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      el.textContent = (from + (to - from) * e).toFixed(dec);
      if (k < 1) requestAnimationFrame(step);
    })(t0);
    // rAF pauses in background tabs: make sure the final value always lands
    setTimeout(() => { el.textContent = to.toFixed(dec); }, ms + 150);
  }
  function ring(pct, color, size = 78, stroke = 8, label = "") {
    const r = (size - stroke) / 2, C = 2 * Math.PI * r;
    return `<svg viewBox="0 0 ${size} ${size}"><circle class="ring-bg" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/>` +
      `<circle class="ring-fg" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - Math.max(0, Math.min(1, pct)))}"/></svg>` +
      (label !== "" ? `<div class="lab">${label}</div>` : "");
  }

  // ------------------------------------------------------------------ answering
  let SES = null; // current session

  function award(xp, why) { S.xp += xp; todayRec().xp += xp; return xp; }

  function grade(id, result) {
    const q = BYID[id];
    const t = TODAY();
    const prev = S.items[id];
    const firstTry = !prev;
    const wasDue = prev && prev.d <= t && prev.b < 6 && Date.now() - prev.t > 10 * 60e3;
    const levelBefore = levelOf(S.xp);
    // Leitner
    let it = prev ? { ...prev } : { b: 0, d: t, n: 0, c: 0, r: 0, t: 0 };
    it.n++; it.t = Date.now(); it.r = result;
    if (result === 1) { it.c++; it.b = firstTry ? 3 : Math.min(6, it.b + 1); }
    else if (result === 0.5) it.b = Math.max(1, it.b - 1);
    else it.b = 1;
    // missed: back in the review queue later today (after 10 min); partly: tomorrow
    it.d = t + (result === 1 ? BOXDAYS[Math.min(it.b, 6)] : result === 0.5 ? 1 : 0);
    S.items[id] = it;
    // category window
    const h = (S.cat[q.category] ||= []);
    h.push(result); if (h.length > 20) h.shift();
    // totals / day
    const d = todayRec();
    const goalBefore = d.a >= S.settings.goal;
    d.a++; if (result === 1) d.c++;
    S.totals.answered++; if (result === 1) S.totals.correct++;
    // combo
    if (SES) {
      if (result === 1) SES.combo++; else SES.combo = 0;
      SES.bestCombo = Math.max(SES.bestCombo, SES.combo);
      S.totals.bestCombo = Math.max(S.totals.bestCombo, SES.combo);
    }
    // XP
    const combo = SES ? SES.combo : 0;
    const mult = result === 1 ? (combo >= 6 ? 2 : combo >= 3 ? 1.5 : 1) : 1;
    let xp = result === 1 ? q.points * 2 : result === 0.5 ? q.points : 2;
    const parts = [];
    if (firstTry && result === 1) { xp = Math.round(xp * 1.5); parts.push("prima încercare ×1.5"); }
    xp = Math.round(xp * mult);
    if (mult > 1) parts.push(`combo ×${mult}`);
    let chest = 0;
    if (wasDue && result === 1) {
      xp += 5; parts.push("recapitulare +5"); S.totals.reviewsCleared++;
      if (Math.random() < 0.22) { chest = 10 + Math.floor(Math.random() * 6) * 10; S.totals.chests++; }
    }
    if (SES && SES.type === "challenge") { xp *= 2; parts.push("provocare ×2"); S.chal[dayKey(t)] = result === 1 ? 2 : 1; }
    award(xp);
    if (SES) { SES.xp += xp; SES.results.push({ id, r: result, xp }); }
    // daily goal + streak
    let goalHit = false;
    if (!goalBefore && d.a >= S.settings.goal) {
      goalHit = true;
      const st = S.streak;
      if (st.last !== t) {
        st.n = st.last === t - 1 ? st.n + 1 : 1;
        st.last = t;
        st.best = Math.max(st.best, st.n);
        if (st.n % 7 === 0 && st.freezes < 3) { st.freezes++; setTimeout(() => toast("🧊", `<b>Îngheț de serie câștigat!</b> ${st.n} zile la rând. Acum ai ${st.freezes}.`, 4200), 1500); }
      }
      const bonus = award(20 + 5 * Math.min(10, S.streak.n));
      if (SES) SES.xp += bonus;
      setTimeout(() => { SFX.goal(); buzz([20, 40, 20]); toast("🎯", `<b>Obiectiv zilnic îndeplinit!</b> +${bonus} XP bonus de serie · 🔥 ${S.streak.n} ${S.streak.n > 1 ? "zile" : "zi"}`, 4200); }, 900);
    }
    if (chest) { award(chest); if (SES) SES.xp += chest; }
    S.gradeHist[dayKey(t)] = +predictedGrade().toFixed(2);
    const newBadges = checkBadges();
    save();
    const levelAfter = levelOf(S.xp);
    return { xp, parts, chest, levelUp: levelAfter > levelBefore ? levelAfter : 0, newBadges, goalHit, firstTry };
  }

  function celebrate(res) {
    let delay = 0;
    if (res.chest) {
      delay += 300;
      setTimeout(() => {
        SFX.chest(); buzz([15, 30, 15, 30, 40]);
        const m = modal(`<div class="emoji">🎁</div><div class="bigt">Cufăr bonus!</div><p class="muted">Ai reținut un item de recapitulare. Reactivarea eșalonată face ca el să rămână.</p><div class="bigt num" style="color:var(--volt)">+<span id="chx">0</span> XP</div><button class="btn volt block" data-close style="margin-top:16px">Super</button>`);
        countUp($("#chx", m.el), 0, res.chest, 700);
      }, delay);
    }
    if (res.levelUp) {
      setTimeout(() => {
        SFX.level(); buzz([30, 50, 30, 50, 80]); confetti(1.2);
        const L = res.levelUp;
        modal(`<div class="emoji">🏆</div><div class="upper">Nivel nou</div><div class="bigt">Nivelul ${L}</div><p style="font-size:20px;font-weight:800;margin:6px 0;background:linear-gradient(90deg,var(--brand2),var(--volt));-webkit-background-clip:text;background-clip:text;color:transparent">${levelTitle(L)}</p><p class="muted small">${L < MAXL ? `${lvlXP(L + 1) - S.xp} XP până la nivelul ${L + 1}` : "Vârful scării."}</p><button class="btn primary block" data-close style="margin-top:12px">Continuă</button>`);
      }, delay + (res.chest ? 1800 : 300));
    }
    res.newBadges.forEach((b, i) => setTimeout(() => { buzz(30); toast(b.e, `<b>Insignă deblocată: ${b.n}</b><br><span class="muted small">${b.d}</span>`, 4000); }, 500 + i * 700));
  }

  // ------------------------------------------------------------------ sessions
  function startSession(type, queue, opts = {}) {
    if (!queue.length) { toast("🤷", "Nimic de exersat cu aceste setări."); return; }
    SES = { type, queue, idx: 0, startTs: Date.now(), results: [], combo: 0, bestCombo: 0, xp: 0, revealed: false, chosen: null,
      before: masterySnapshot(), levelBefore: levelOf(S.xp), badgesBefore: Object.keys(S.badges).length, gradeBefore: predictedGrade(), ...opts };
    location.hash = "#/q";
    render();
  }
  function endSession() {
    const s = SES;
    if (!s) return;
    if (s.type === "placement") return finishPlacement();
    let perfect = false;
    if ((s.type === "quick" || s.type === "practice" || s.type === "review") && s.results.length >= 5 && s.results.every((r) => r.r === 1)) {
      perfect = true;
      const b = award(30); s.xp += b;
    }
    if (s.type === "paper") {
      const p = PAPERS.find((x) => x.paper === s.paper);
      const earned = s.results.reduce((a, r) => a + BYID[r.id].points * r.r, 0);
      const max = s.queue.reduce((a, id) => a + BYID[id].points, 0);
      const g = Math.round((1 + 9 * earned / max) * 100) / 100;
      S.papers.push({ p: p.paper, d: dayKey(TODAY()), e: earned, m: max, g, n: s.results.length });
      s.paperGrade = g; s.paperEarned = earned; s.paperMax = max;
      const wk = weekNum(TODAY());
      if (s.boss && s.results.length === s.queue.length) {
        S.boss[wk] = Math.max(S.boss[wk] || 0, g);
        if (g >= 8.5) { const b = award(150); s.xp += b; s.bossWon = true; }
      }
    }
    s.newBadges = checkBadges({ perfect }).concat([]);
    s.perfect = perfect;
    save();
    location.hash = "#/summary";
    render();
  }

  // ------------------------------------------------------------------ router / views
  const routes = {};
  function render() {
    const h = location.hash.replace(/^#\/?/, "") || "home";
    const [name, ...args] = h.split("/");
    if (!S.onboarded && name !== "onboard" && !(name === "q" && SES && SES.type === "placement")) { location.hash = "#/onboard"; return; }
    const fn = routes[name] || routes.home;
    document.body.classList.toggle("inq", name === "q" || name === "onboard" || name === "summary");
    const app = $("#app");
    app.innerHTML = "";
    const v = document.createElement("div");
    v.className = "view";
    app.appendChild(v);
    fn(v, ...args.map(decodeURIComponent));
    renderMath(v);
    renderNav(name);
    if (name !== "q") window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", render);

  const ICONS = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
    practice: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>',
    skills: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/></svg>',
    papers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
    me: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
  };
  function renderNav(active) {
    const nav = $("#nav");
    const due = S.onboarded ? dueItems().length : 0;
    const tabs = [["home", "Acasă"], ["practice", "Exersare"], ["skills", "Abilități"], ["papers", "Lucrări"], ["me", "Eu"]];
    const map = { skill: "skills", guide: "me", mistakes: "me", settings: "me", road: "home" };
    const act = map[active] || active;
    nav.innerHTML = `<div class="nav-in">` + tabs.map(([k, l]) => `<button data-go="#/${k}" class="${act === k ? "on" : ""}" aria-label="${l}">${ICONS[k]}<span>${l}</span>${k === "home" && due ? `<span class="dot">${due > 99 ? "99+" : due}</span>` : ""}</button>`).join("") + `</div>`;
  }
  document.addEventListener("click", (e) => {
    const g = e.target.closest("[data-go]");
    if (g) { e.preventDefault(); location.hash = g.dataset.go; }
  });

  function topbar() {
    const L = levelOf(S.xp), a = lvlXP(L), b = lvlXP(Math.min(MAXL, L + 1));
    const pct = L >= MAXL ? 100 : ((S.xp - a) / (b - a)) * 100;
    const sn = streakNow();
    return `<div class="topbar"><div class="lvl-badge" title="Nivel">${L}</div><div class="xpwrap"><div class="xpline"><b>${levelTitle(L)}</b><span class="num">${L >= MAXL ? "MAX" : `${b - S.xp} XP până la nv. ${L + 1}`}</span></div><div class="xpbar"><i style="width:${pct}%"></i></div></div>` +
      `<span class="chip ${sn ? "flame" : "dim"}" title="Serie zilnică">🔥 <span class="num">${sn}</span></span>${S.streak.freezes ? `<span class="chip" title="Înghețuri de serie">🧊 ${S.streak.freezes}</span>` : ""}</div>`;
  }
  const catPill = (c) => `<span class="pill cat" style="background:${CATBY[c].color}">${esc(CATBY[c].name)}</span>`;

  // ---------------- home
  routes.home = (v) => {
    const g = predictedGrade();
    const keys = Object.keys(S.gradeHist).sort();
    const weekAgo = dayKey(TODAY() - 7);
    const old = keys.filter((k) => k <= weekAgo).pop() || keys[0];
    const delta = old ? g - S.gradeHist[old] : 0;
    const d = todayRec();
    const goal = S.settings.goal;
    const due = dueItems().length;
    const chalId = dailyChallenge();
    const chalDone = S.chal[dayKey(TODAY())];
    const boss = weeklyBoss();
    const bossDone = S.boss[weekNum(TODAY())];
    const stage = currentStage();
    const L = levelOf(S.xp);
    const near = [];
    if (L < MAXL) near.push(["⬆️", `<b>${lvlXP(L + 1) - S.xp} XP</b> până la nivelul ${L + 1} · ${levelTitle(L + 1)}`]);
    if (d.a < goal) near.push(["🎯", `<b>${goal - d.a} întrebare${goal - d.a > 1 ? "ări" : ""}</b> până la obiectivul de azi${streakNow() ? " — păstrează 🔥 " + streakNow() : ""}`]);
    const closeCats = CATS.map((c) => ({ c, s: catStats(c.id) })).filter((x) => !x.s.mastered && x.s.n >= 8).map((x) => ({ ...x, k: correctToMaster(x.c.id) })).filter((x) => x.k <= 8).sort((a, b) => a.k - b.k);
    closeCats.slice(0, 2).forEach((x) => near.push(["🏅", `<b>${x.k} corecte</b> la rând ca să stăpânești ${esc(x.c.name)}`]));
    const sn = streakNow();
    if (sn > 0 && sn % 7 !== 0) near.push(["🧊", `<b>${7 - (sn % 7)} ${7 - (sn % 7) > 1 ? "zile" : "zi"}</b> din serie ca să câștigi un îngheț`]);
    const weakest = weakestCats(3);
    v.innerHTML = topbar() + `
      <div class="hero">
        <div class="row between"><span class="upper">Nota de bac estimată</span><span class="tiny muted">țintă 10</span></div>
        <div class="row" style="align-items:flex-end;gap:10px;margin-top:6px"><div class="grade num"><span id="hg">${g.toFixed(2)}</span><small> /10</small></div>
        ${Math.abs(delta) >= 0.01 ? `<div class="delta ${delta < 0 ? "neg" : ""}" style="margin-bottom:10px">${delta > 0 ? "▲" : "▼"} ${Math.abs(delta).toFixed(2)} în această săptămână</div>` : ""}</div>
        ${(() => { const best = Math.max(0, ...Object.values(S.gradeHist)); return best > g + 0.005 ? `<div class="tiny muted">Cel mai bun scor personal ${best.toFixed(2)}: recâștig-o cu o rundă rapidă.</div>` : best ? `<div class="tiny" style="color:var(--volt)">Cel mai bun scor personal chiar acum ✦</div>` : ""; })()}
        <div class="ladder">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((k) => `<i class="${g >= k ? "on" : ""}"></i>`).join("")}</div>
        <div class="ladder-l"><span>1</span><span>5</span><span>10</span></div>
        ${(() => { const L = levers()[0]; return L && L.gain > 0.05 ? `<button class="near" style="width:100%;margin-top:12px;text-align:left" data-go="#/skill/${L.c.id}"><span class="ic">🎯</span><span class="grow">Cea mai mare pârghie: <b>${esc(L.c.name)}</b>, valorează până la <b style="color:var(--volt)">+${L.gain.toFixed(2)}</b> la nota ta</span><span>›</span></button>` : ""; })()}
        <div class="tiny muted" style="margin-top:8px">Din acuratețea ta pe fiecare categorie, ponderată după ponderea reală din punctajul examenului.</div>
      </div>
      <div class="card row">
        <div class="goalring">${ring(d.a / goal, "var(--volt)", 74, 8, `<span class="num">${d.a}/${goal}</span>`)}</div>
        <div class="grow"><b>${d.a >= goal ? "Obiectiv zilnic îndeplinit ✓" : "Obiectivul de azi"}</b><div class="small muted">${d.a >= goal ? `+${d.xp} XP azi. Mâine: ${tomorrowPreview()} recapitular${tomorrowPreview() === 1 ? "e" : "ări"}, o provocare nouă, seria → ${streakNow() + 1}.` : `${goal - d.a} rămase · ${d.xp} XP azi`}</div>
        <div class="small" style="margin-top:4px">${sn ? `🔥 <b>serie de ${sn} zile</b>` : `Începe o serie azi`}${S.streak.freezes ? ` · 🧊 ${S.streak.freezes} ${S.streak.freezes > 1 ? "înghețuri" : "îngheț"}` : ""}</div></div>
      </div>
      <button class="cta-big" id="qr"><span class="ic">⚡</span><span class="grow"><b>Rundă rapidă</b><span>10 întrebări · ~5 min · cele mai slabe subiecte${due ? ` + ${Math.min(4, due)} recapitulări` : ""}</span></span><span style="font-size:24px">›</span></button>
      <div class="grid2" style="margin-top:12px">
        <button class="tile ${due ? "hot" : "done"}" id="rv"><span class="ic">♻️</span><span class="big num">${due}</span><b>Recapitulări scadente</b><span class="small muted">${due ? "Itemele greșite revin. Cuferele bonus sunt înăuntru." : "Totul la zi. Revino mâine."}</span></button>
        <button class="tile ${chalDone ? "done" : ""}" id="ch">${chalDone ? "" : '<span class="tag">2× XP</span>'}<span class="ic">⚡</span><b>Provocarea zilei</b><span class="small muted">${chalDone ? (chalDone === 2 ? `Câștigată azi ✓ · următoarea peste ${hoursLeft()}h` : `Gata · următoarea peste ${hoursLeft()}h`) : `Un item greu la ${esc(CATBY[BYID[chalId].category].name)}`}</span></button>
        <button class="tile ${bossDone >= 8.5 ? "done" : ""}" id="bs">${bossDone >= 8.5 ? "" : '<span class="tag">+150 XP</span>'}<span class="ic">🐉</span><b>Bossul săptămânii</b><span class="small muted">${bossDone ? `Cel mai bun în această săptămână: ${bossDone.toFixed(2)}` : "Lucrare completă: " + esc(boss)} · ${bossDaysLeft()}z rămase</span></button>
        <button class="tile" data-go="#/road"><span class="ic">🧭</span><b>Traseu</b><span class="small muted">Etapa ${roadmap().indexOf(stage) + 1}: ${esc(stage.n)}</span><div class="pbar"><i style="width:${Math.round(stage.prog * 100)}%"></i></div></button>
      </div>
      ${near.length ? `<h3 class="section-t">La un pas</h3>` + near.slice(0, 4).map(([i, t]) => `<div class="near"><span class="ic">${i}</span><span>${t}</span></div>`).join("") : ""}
      <div class="row between section-t"><h3 style="margin:0">Cele mai slabe abilități</h3><button class="btn sm ghost" data-go="#/skills">Harta abilităților ›</button></div>
      <div class="skills">${weakest.map((c) => skillTile(c)).join("")}</div>
    `;
    $("#qr", v).onclick = () => startSession("quick", quickRoundQueue());
    $("#rv", v).onclick = () => due ? startSession("review", dueItems().slice(0, 20)) : toast("✅", "Nicio recapitulare scadentă. Itemele greșite revin aici mâine.");
    $("#ch", v).onclick = () => chalDone ? toast("⚡", "Provocarea de azi e gata. Una nouă se deblochează mâine.") : startSession("challenge", [chalId]);
    $("#bs", v).onclick = () => openPaper(boss, true);
  };
  function skillTile(c) {
    const s = catStats(c), C = CATBY[c];
    return `<button class="skill" data-go="#/skill/${c}">${s.mastered ? '<span class="crown">👑</span>' : ""}<div class="ring">${ring(s.mastery / 100, C.color, 78, 8, `<span class="num">${s.mastery}%</span>`)}</div><div class="nm">${esc(C.name)}</div><div class="tiny muted">${s.n ? `${Math.round(s.last20acc * 100)}% din ultimele ${s.n}` : "neînceput"}</div></button>`;
  }

  // ---------------- roadmap
  routes.road = (v) => {
    const r = roadmap();
    const cur = r.find((s) => !s.done);
    v.innerHTML = topbar() + `<h2>Traseu spre un 10</h2><p class="muted small">Planul din ghidul 10 perfect. Etapele se deblochează pe măsură ce crește stăpânirea; poți sări înainte oricând.</p><div class="road">` +
      r.map((s, i) => `<div class="stage ${s.done ? "done" : s === cur ? "cur" : ""} ${s.unlocked ? "" : "locked"}"><div class="dotx">${s.done ? "✓" : i + 1}</div><div class="card"><div class="row between"><b style="font-size:17px">${esc(s.n)}</b><span class="tiny muted">${s.done ? "gata" : s.unlocked ? (s.skipped && !s.unlockOk ? "sărită" : "deschisă") : "🔒 blocată"}</span></div><p class="small muted" style="margin:6px 0">${esc(s.d)}</p><div class="small"><b>${esc(s.label)}</b></div><div class="pbar"><i style="width:${Math.round(s.prog * 100)}%"></i></div>` +
        (s.unlocked ? `<button class="btn sm primary" style="margin-top:10px" data-go="${s.go}">${s.done ? "Revizuiește" : "Mergi"} ›</button>` : `<div class="row" style="margin-top:10px;gap:8px"><span class="tiny muted grow">${esc(s.unlockRule || "")}</span><button class="btn sm" data-skip="${s.id}">Sari înainte</button></div>`) + `</div></div>`).join("") + `</div>`;
    $$("[data-skip]", v).forEach((b) => b.onclick = () => { S.road.skip[b.dataset.skip] = true; save(); toast("⏭️", "Etapa a fost deschisă. Revino la cele anterioare când poți."); render(); });
  };

  // ---------------- practice
  let F = { cats: [], y0: 0, y1: 9999, subj: "all", order: "smart", unseen: false }; // years are clamped to the data at boot
  try { F = Object.assign(F, JSON.parse(localStorage.getItem("bacmathro.filters") || "{}")); } catch (e) { }
  const filtered = () => Q.filter((q) => (!F.cats.length || F.cats.includes(q.category)) && q.year >= F.y0 && q.year <= F.y1 && (F.subj === "all" || q.subject === F.subj) && (!F.unseen || !S.items[q.id]));
  routes.practice = (v) => {
    const pool = filtered();
    const years = []; for (let y = YMIN; y <= YMAX; y++) years.push(y);
    const mk = mistakes().length;
    const SUBJ = [["I", "6 iteme scurte · 30 p"], ["II", "2 probleme × 3 · 30 p"], ["III", "2 probleme × 3 · 30 p"]];
    v.innerHTML = topbar() + `<h2>Exersare</h2>
      <div class="upper">Pe subiect</div><div class="grid3" style="margin:6px 0 14px">${SUBJ.map(([k, d]) => { const all = Q.filter((q) => q.subject === k), seen = all.filter((q) => S.items[q.id]).length; return `<button class="tile" data-subj="${k}"><span class="big">${k}</span><b>Subiectul ${k}</b><span class="small muted">${d}</span><span class="tiny muted num">${seen}/${all.length} văzute</span></button>`; }).join("")}</div>
      <div class="card"><div class="upper">Categorii ${F.cats.length ? `<button class="btn sm ghost" id="clr" style="min-height:24px;padding:0 6px">golește</button>` : "· toate"}</div>
      <div class="catchips" style="margin-top:8px">${CATS.map((c) => `<button data-c="${c.id}" class="${F.cats.includes(c.id) ? "on" : ""}" style="${F.cats.includes(c.id) ? "color:" + c.color : ""}"><i style="background:${c.color}"></i>${esc(c.name)} <span class="muted tiny">${c.count}</span></button>`).join("")}</div>
      <div class="range2" style="margin-top:8px"><label class="fld">De la<select id="y0">${years.map((y) => `<option ${y === F.y0 ? "selected" : ""}>${y}</option>`).join("")}</select></label><label class="fld">Până la<select id="y1">${years.map((y) => `<option ${y === F.y1 ? "selected" : ""}>${y}</option>`).join("")}</select></label></div>
      <div class="upper">Subiect</div><div class="seg" id="subj" style="margin:6px 0 12px">${[["all", "Toate"], ["I", "I"], ["II", "II"], ["III", "III"]].map(([k, l]) => `<button data-v="${k}" class="${F.subj === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <div class="upper">Ordine</div><div class="seg" id="ord" style="margin:6px 0 12px">${[["smart", "Inteligentă (scadente → noi)"], ["shuffle", "Amestecat"], ["exam", "Ordinea examenului"]].map(([k, l]) => `<button data-v="${k}" class="${F.order === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <div class="switch"><span>Doar întrebările pe care nu le-am văzut</span><button class="tog ${F.unseen ? "on" : ""}" id="uns" aria-label="doar nevăzute"></button></div>
      </div>
      <div class="dock" style="position:sticky"><button class="btn primary block" id="go" ${pool.length ? "" : "disabled"}>Începe · ${Math.min(20, pool.length)} din ${pool.length} potrivite</button></div>
      <div class="grid2" style="margin-top:4px">
        <button class="tile" data-go="#/mistakes"><span class="ic">📕</span><span class="big num">${mk}</span><b>Jurnalul greșelilor</b><span class="small muted">Reia tot ce ai greșit</span></button>
        <button class="tile" data-go="#/guide"><span class="ic">📘</span><b>Ghidul 10 perfect</b><span class="small muted">Toată strategia pe o pagină</span></button>
      </div>`;
    const persist = () => { localStorage.setItem("bacmathro.filters", JSON.stringify(F)); render(); };
    $$("[data-c]", v).forEach((b) => b.onclick = () => { const c = b.dataset.c; F.cats = F.cats.includes(c) ? F.cats.filter((x) => x !== c) : [...F.cats, c]; persist(); });
    const clr = $("#clr", v); if (clr) clr.onclick = () => { F.cats = []; persist(); };
    $("#y0", v).onchange = (e) => { F.y0 = +e.target.value; if (F.y1 < F.y0) F.y1 = F.y0; persist(); };
    $("#y1", v).onchange = (e) => { F.y1 = +e.target.value; if (F.y0 > F.y1) F.y0 = F.y1; persist(); };
    $$("#subj button", v).forEach((b) => b.onclick = () => { F.subj = b.dataset.v; persist(); });
    $$("#ord button", v).forEach((b) => b.onclick = () => { F.order = b.dataset.v; persist(); });
    $("#uns", v).onclick = () => { F.unseen = !F.unseen; persist(); };
    $("#go", v).onclick = () => startSession("practice", orderPool(pool).slice(0, 20).map((q) => q.id));
    $$("[data-subj]", v).forEach((b) => b.onclick = () => startSession("practice", orderPool(Q.filter((q) => q.subject === b.dataset.subj)).slice(0, 20).map((q) => q.id)));
  };
  function orderPool(pool) {
    if (F.order === "shuffle") return shuffle(pool.slice());
    if (F.order === "exam") return pool.slice().sort((a, b) => b.year - a.year || a.paper.localeCompare(b.paper) || a.id.localeCompare(b.id, undefined, { numeric: true }));
    const t = TODAY();
    const score = (q) => { const it = S.items[q.id]; if (!it) return 1 + Math.random(); if (it.d <= t) return it.b * 0.1 + Math.random() * 0.05; return 3 + it.b + Math.random(); };
    return pool.slice().sort((a, b) => score(a) - score(b));
  }

  // ---------------- question
  routes.q = (v) => {
    if (!SES) { location.hash = "#/home"; return; }
    const s = SES, id = s.queue[s.idx], q = BYID[id];
    const pct = (s.idx / s.queue.length) * 100;
    const it = S.items[id];
    const isDue = it && it.d <= TODAY() && it.b < 6;
    const labels = { quick: "Rundă rapidă", practice: "Exersare", review: "Recapitulare", challenge: "Provocarea zilei", paper: s.paper, placement: "Plasare", mistakes: "Greșeli" };
    v.innerHTML = `<div class="qtop"><button class="x" id="quit" aria-label="Ieși">✕</button><div class="qprog"><i style="width:${pct}%"></i></div><span class="chip" style="color:var(--volt);padding:4px 8px;font-size:13px">+<span id="sxp" class="num">${s.xp}</span></span><span class="combo ${s.combo >= 3 ? "" : "off"}" id="combo">🔥${s.combo >= 3 ? "×" + (s.combo >= 6 ? 2 : 1.5) : s.combo}</span><span class="tiny muted num">${s.idx + 1}/${s.queue.length}</span></div>
      <div class="meta">${catPill(q.category)}<span class="pill">${esc(q.paper)} · ${q.item}</span><span class="pill">${q.points} p</span>${s.type === "challenge" ? '<span class="pill xp2">2× XP</span>' : ""}${isDue ? '<span class="pill">♻️ recapitulare</span>' : ""}${!it ? '<span class="pill">nou</span>' : ""}<span class="pill">${esc(labels[s.type] || "")}</span></div>
      <div class="qcard" id="qc" style="border-top:4px solid ${CATBY[q.category].color}">
        ${q.statement ? "" : `<div class="qtitle md">${MD.inline(q.title)}</div>`}
        ${q.statement ? `<div class="md stmt" lang="ro">${MD.render(q.statement)}</div>${q.asked && !q.thin ? `<details class="skillhint"><summary>Rezumat în engleză (poate sugera metoda)</summary><div class="small muted md" style="margin-top:4px">${MD.render(q.asked)}</div></details>` : ""}` : `
        ${q.thin ? "" : `<div class="md">${MD.render(q.asked)}</div>`}
        ${q.prompt ? `<div class="prompt md">${MD.inline(q.prompt)}</div>` : ""}
        ${q.thin && q.skill ? `<div class="prompt md">Cerința (rezumat): ${MD.inline(q.skill)}</div>` : ""}
        ${q.partial ? `<div class="note">Enunțul este rezumat din rezolvarea disecată; textul integral se află în PDF-ul oficial pentru ${esc(q.paper)}.</div>` : ""}`}
        ${q.skill && !q.prompt && !q.thin && s.type !== "paper" ? `<details class="skillhint"><summary>Indiciu: ce verifică</summary><div class="small muted" style="margin-top:4px">${MD.inline(q.skill)}</div></details>` : ""}
        ${q.kind === "mcq" ? `<div class="opts">${q.options.map((o) => `<button class="opt" data-l="${o.letter.toUpperCase()}"><span class="l">${o.letter.toUpperCase()}</span><span class="md grow">${MD.inline(o.text)}</span></button>`).join("")}</div>` : ""}
        <div id="rev"></div>
      </div>
      <div class="dock" id="dock"></div>`;
    $("#quit", v).onclick = () => {
      if (s.results.length && s.type !== "placement") { if (confirm("Încheiem sesiunea? Răspunsurile tale de până acum sunt salvate.")) endSession(); }
      else if (s.type === "placement") { if (confirm("Sărim peste restul testului de plasare? Poți folosi în continuare aplicația, dar estimarea notei va fi mai aproximativă.")) finishPlacement(); }
      else { SES = null; location.hash = "#/home"; }
    };
    if (q.kind === "mcq") {
      $("#dock", v).innerHTML = `<div class="hint">Apasă o opțiune</div>`;
      $$(".opt", v).forEach((b) => b.onclick = () => {
        if (s.revealed) return;
        const ok = b.dataset.l === q.correct;
        $$(".opt", v).forEach((o) => { if (o.dataset.l === q.correct) o.classList.add("right"); });
        if (!ok) b.classList.add("wrong");
        reveal(v, q);
        submit(v, ok ? 1 : 0, b);
      });
    } else if (q.kind === "typed") {
      $("#dock", v).innerHTML = `<div class="hint">Scrie răspunsul, apoi verifică. Mai multe valori? Desparte-le prin virgule.</div><form class="typed" id="tf" autocomplete="off"><input id="ta" class="tin" inputmode="text" placeholder="Răspunsul tău" autocapitalize="off" spellcheck="false"><button class="btn primary" type="submit">Verifică</button></form><button class="btn ghost block tiny" id="show" type="button" style="margin-top:6px">Nu știu, arată-mi</button>`;
      const inp = $("#ta", v); setTimeout(() => inp.focus({ preventScroll: true }), 60);
      $("#show", v).onclick = () => showGrades(v, q);
      $("#tf", v).onsubmit = (e) => {
        e.preventDefault();
        if (s.revealed || !inp.value.trim()) return;
        const squash = (x) => normAns(x).replace(/[\s,;.*()\[\]{}]+/g, ""); const ok = q.typed.some((a) => normAns(a) === normAns(inp.value) || squash(a) === squash(inp.value) || mathEq(inp.value, a)) || multiOk(q, inp.value);
        inp.blur();
        if (ok) { inp.classList.add("right"); reveal(v, q); submit(v, 1, inp); }
        else {
          inp.classList.add("wrong");
          showGrades(v, q, `Nu este o potrivire exactă cu <b>${esc(q.typed[0])}</b>. Dacă al tău înseamnă același lucru (doar forma diferă), notează-te singur.`);
        }
      };
    } else {
      $("#dock", v).innerHTML = `<div class="hint">${q.kind === "mcq-open" ? "Rezolvă (răspunsul este una dintre opțiunile A–D din lucrarea oficială), apoi verifică." : "Rezolvă mai întâi pe hârtie sau mental. Fii la fel de strict ca baremul."}</div><button class="btn primary block" id="show">Arată răspunsul <span class="kbd tiny" style="opacity:.7">spațiu</span></button>`;
      $("#show", v).onclick = () => showGrades(v, q);
    }
  };
  function reveal(v, q) {
    SES.revealed = true;
    // the title names the trick ("fast exponentiation"), so with an official statement it only shows after answering
    $("#rev", v).innerHTML = `<div class="reveal">${q.statement ? `<div class="qtitle md" style="font-size:16px">${MD.inline(q.title)}</div>` : ""}<div class="ans-box"><div class="h">Răspuns${q.correct ? ` · ${q.correct}` : ""}</div><div class="md">${MD.render(q.answer)}</div></div>` +
      (q.trap && q.trap !== "-" ? `<div class="trap-box"><div class="h">⚠️ Idee cheie / capcană</div><div class="md">${MD.render(q.trap)}</div></div>` : "") +
      (q.study ? `<div class="note">De studiat: ${esc(q.study)}</div>` : "") + `</div>`;
    renderMath($("#rev", v));
  }
  // "write three numbers that…": typed holds each valid value; accept enough distinct valid ones, comma- or space-separated
  function multiOk(q, input) {
    if (q.typed.length < 2) return false;
    const valid = new Set(q.typed.map(normAns));
    const parts = (/[,;]/.test(input) ? input.split(/[,;]+/) : input.split(/\s+/)).map(normAns).filter(Boolean);
    const m = (q.statement || "").match(/\b(dou[aă]|doi|trei|patru|cinci)\s+(numere|seturi|valori|perechi|soluții)/i);
    const need = m ? { doua: 2, două: 2, doi: 2, trei: 3, patru: 4, cinci: 5 }[m[1].toLowerCase()] : 1;
    return parts.length >= need && new Set(parts).size === parts.length && parts.every((p) => valid.has(p));
  }
  // Numeric equality for typed answers: "1/2" = "0.5", "2sqrt(3)" = "2*sqrt(3)", "x=4" = "4",
  // "3,-2" = "-2,3" (order-free), "(3,inf)" = "(3, inf)" (intervals compared by brackets and endpoints).
  function mnorm(x) {
    x = String(x).toLowerCase().replace(/\s+(și|si|and)\s+|;/g, ",") // "1 și 3", "1; 3" -> "1,3"
      .replace(/^\s*[a-z][a-z0-9_]*\s*(∈|\bin\b)\s*/, ""); // "x ∈ {1,3}" -> "{1,3}"
    const pm = x.replace(/\+-/g, "±");
    if (pm.split("±").length === 2) x = pm.replace("±", "-") + "," + pm.replace("±", "+"); // "1±sqrt(2)" -> both values
    x = x.replace(/\s+/g, "").replace(/(\d)(lei|ron)\.?$/g, "$1") // "2000 lei" -> "2000"
      .replace(/^[a-z]\((-?[\d.]+),(-?[\d.]+)\)$/, "($1,$2)"); // "M(2,1)" -> "(2,1)"
    return x.replace(/[{}]/g, "")
      .replace(/−/g, "-").replace(/[×·]/g, "*").replace(/÷/g, "/").replace(/²/g, "^2").replace(/³/g, "^3")
      .replace(/π/g, "pi").replace(/∞/g, "inf").replace(/√(\d+(?:\.\d+)?)/g, "sqrt($1)").replace(/√/g, "sqrt")
      .replace(/(sqrt|ln|log)(\d+(?:\.\d+)?)/g, "$1($2)");
  }
  function evalNum(s) {
    // safe evaluator: only digits, . + - * / ^ ( ) and the names below; anything else is NaN
    const FN = { sqrt: "Math.sqrt", ln: "Math.log", log: "Math.log10", pi: "Math.PI", e: "Math.E", inf: "Infinity" };
    if (!s || s.length > 60 || !/^[0-9a-z.+\-*/^()]+$/.test(s)) return NaN;
    const words = s.match(/[a-z]+/g) || [];
    if (words.some((w) => !Object.prototype.hasOwnProperty.call(FN, w))) return NaN;
    const js = s.replace(/(\d|\))(?=[a-z(])/g, "$1*").replace(/[a-z]+/g, (w) => FN[w]).replace(/\^/g, "**");
    try { const v = Function('"use strict"; return (' + js + ");")(); return typeof v === "number" ? v : NaN; } catch (e) { return NaN; }
  }
  function mathTerm(p) {
    p = p.replace(/^[a-z][a-z0-9_]*=/, ""); // drop "x=" / "a=" style prefixes
    return { n: evalNum(p), t: p };
  }
  function sameTerm(x, y) {
    if (!isNaN(x.n) && !isNaN(y.n)) return x.n === y.n || Math.abs(x.n - y.n) < 1e-9;
    return isNaN(x.n) && isNaN(y.n) && x.t === y.t;
  }
  function mathEq(input, accepted) {
    const a = mnorm(input), b = mnorm(accepted);
    if (!a || !b) return false;
    if (a.includes("∪") || b.includes("∪")) { // unions: same pieces in any order
      const A = a.split("∪").sort(), B = b.split("∪").sort();
      return A.length === B.length && A.every((q, i) => mathEq(q, B[i]));
    }
    const isIv = (s) => /^[(\[].*[)\]]$/.test(s) && (s.match(/,/g) || []).length === 1;
    if (isIv(a) || isIv(b)) {
      if (!(isIv(a) && isIv(b)) || a[0] !== b[0] || a[a.length - 1] !== b[b.length - 1]) return false;
      const [a1, a2] = a.slice(1, -1).split(","), [b1, b2] = b.slice(1, -1).split(",");
      return sameTerm(mathTerm(a1), mathTerm(b1)) && sameTerm(mathTerm(a2), mathTerm(b2));
    }
    const pa = a.split(",").map(mathTerm), pb = b.split(",").map(mathTerm);
    if (pa.length !== pb.length) return false;
    const used = new Array(pb.length).fill(false);
    return pa.every((x) => {
      const j = pb.findIndex((y, k) => !used[k] && sameTerm(x, y));
      if (j < 0) return false;
      used[j] = true;
      return true;
    });
  }
  function normAns(x) { return String(x).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[`"'„”]/g, "").replace(/[,;]+/g, " ").replace(/\s+/g, " ").trim(); }
  function showGrades(v, q, msg) {
    reveal(v, q);
    $("#dock", v).innerHTML = `${msg ? `<div class="hint">${msg}</div>` : ""}<div class="hint">Cum ai reușit? Fii sincer — greșelile revin la recapitulare, și așa ajungi la un 10.</div><div class="grades"><button class="btn bad" data-r="0">✗ Greșit <span class="kbd tiny" style="opacity:.6">1</span></button><button class="btn mid" data-r="0.5">½ Parțial <span class="kbd tiny" style="opacity:.6">2</span></button><button class="btn ok" data-r="1">✓ Corect <span class="kbd tiny" style="opacity:.6">3</span></button></div>`;
    $$("[data-r]", v).forEach((b) => b.onclick = () => submit(v, +b.dataset.r, b));
    setTimeout(() => $("#rev", v).scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }
  function submit(v, r, srcEl) {
    const s = SES;
    if (s.locked) return;
    s.locked = true;
    const id = s.queue[s.idx];
    const cat = BYID[id].category;
    const mBefore = catStats(cat).mastery;
    const res = grade(id, r);
    const mAfter = catStats(cat).mastery;
    const qc = $("#qc", v);
    qc.classList.add(r === 1 ? "right" : r === 0.5 ? "partly" : "wrong");
    const rect = srcEl ? srcEl.getBoundingClientRect() : null;
    floatXP(res.xp, rect ? rect.left + rect.width / 2 : undefined, rect ? rect.top : undefined);
    const sx = $("#sxp", v); if (sx) { countUp(sx, s.xp - res.xp - (res.chest || 0), s.xp, 700); sx.parentElement.classList.add("pop"); }
    if (r === 1) { (s.combo >= 3 ? SFX.combo : SFX.right)(); buzz(18); } else if (r === 0.5) { SFX.partly(); buzz(10); } else { SFX.wrong(); buzz([40, 50, 40]); }
    const cb = $("#combo", v);
    cb.className = "combo " + (s.combo >= 3 ? "pop" : "off");
    cb.textContent = "🔥" + (s.combo >= 3 ? "×" + (s.combo >= 6 ? 2 : 1.5) : s.combo);
    if (s.combo === 3 || s.combo === 6) toast("🔥", `<b>Combo ×${s.combo >= 6 ? 2 : 1.5}!</b> ${s.combo} in a row`, 1800);
    if (res.parts.length && r === 1) {
      const p = document.createElement("div"); p.className = "tiny muted"; p.style.textAlign = "center"; p.textContent = res.parts.join(" · "); $("#dock", v).prepend(p);
    }
    if (r === 1 && rect && (s.combo >= 3 || res.firstTry)) confetti(s.combo >= 6 ? 0.45 : 0.25, rect.left + rect.width / 2, rect.top);
    celebrate(res);
    maybeOfferSound();
    const next = () => { s.idx++; s.revealed = false; s.locked = false; if (s.idx >= s.queue.length) endSession(); else { render(); window.scrollTo(0, 0); } };
    const dock = $("#dock", v);
    const grades = dock.querySelector(".grades");
    if (grades) grades.remove();
    const hint = dock.querySelector(".hint"); if (hint) hint.remove();
    const C = CATBY[cat];
    const mb = document.createElement("div");
    mb.className = "mbar";
    mb.style.margin = "0 0 10px";
    mb.innerHTML = `<div class="t"><span>Stăpânire · ${esc(C.name)}</span><span class="num" style="color:${mAfter > mBefore ? "var(--ok)" : mAfter < mBefore ? "var(--bad)" : "var(--tx3)"}">${mBefore}% → ${mAfter}%${mAfter > mBefore ? " ▲" : mAfter < mBefore ? " ▼" : ""}</span></div><div class="b"><i class="gain" style="width:${Math.min(mBefore, mAfter)}%"></i><i style="width:${Math.min(mBefore, mAfter)}%;background:${C.color}"></i></div>`;
    dock.appendChild(mb);
    requestAnimationFrame(() => setTimeout(() => { const g = mb.querySelector(".gain"); if (g) g.style.width = mAfter + "%"; }, 60));
    const nb = document.createElement("button");
    nb.className = "btn " + (r === 1 ? "ok" : "primary") + " block";
    nb.id = "next";
    nb.innerHTML = (s.idx + 1 >= s.queue.length ? "Încheie" : "Continuă") + ' <span class="kbd tiny" style="opacity:.7">enter</span>';
    nb.onclick = () => { s.auto && clearTimeout(s.auto); next(); };
    dock.appendChild(nb);
    if (!q_isMcq(id) && !(BYID[id].kind === "typed" && r === 1)) {
      // self-graded: the answer was already read, so move on by itself (after any celebration modal)
      const idx = s.idx;
      const go = () => { if (SES !== s || s.idx !== idx) return; if ($(".overlay")) { s.auto = setTimeout(go, 300); return; } next(); };
      s.auto = setTimeout(go, res.levelUp || res.chest ? 1200 : 850);
    }
  }
  const q_isMcq = (id) => BYID[id].kind === "mcq";
  function maybeOfferSound() {
    if (S.settings.sound !== null || S.settings.soundOffered) return;
    if (S.totals.correct < 3) return;
    S.settings.soundOffered = true; save();
    setTimeout(() => toast("🔊", "Vrei efecte sonore pentru răspunsurile corecte și pentru nivelurile noi?", 7000, { label: "Activează", fn: () => { S.settings.sound = true; save(); SFX.right(); } }), 1200);
  }
  document.addEventListener("keydown", (e) => {
    if (!SES || !location.hash.startsWith("#/q") || e.target.matches("input,select,textarea")) return;
    if ($(".overlay")) { if (e.key === "Enter" || e.key === "Escape") { const b = $(".overlay [data-close]"); if (b) b.click(); } return; }
    if (e.key === " " && $("#show")) { e.preventDefault(); $("#show").click(); }
    else if (["1", "2", "3"].includes(e.key) && $("[data-r]")) { const b = $(`[data-r="${{ 1: "0", 2: "0.5", 3: "1" }[e.key]}"]`); b && b.click(); }
    else if (e.key === "Enter" && $("#next")) { e.preventDefault(); $("#next").click(); }
  });

  // ---------------- summary
  routes.summary = (v) => {
    const s = SES;
    if (!s) { location.hash = "#/home"; return; }
    const after = masterySnapshot();
    const n = s.results.length;
    const acc = n ? s.results.reduce((a, r) => a + r.r, 0) / n : 0;
    const touched = [...new Set(s.results.map((r) => BYID[r.id].category))];
    const gNow = predictedGrade();
    const newB = Object.entries(S.badges).filter(([, t]) => t >= s.startTs).map(([id]) => BADGES.find((b) => b.id === id));
    const isPaper = s.type === "paper";
    const title = isPaper ? (s.paperGrade >= 9.995 ? "Un 10 perfect" : s.paperGrade >= 9 ? "Lucrare excelentă" : s.paperGrade >= 7 ? "Lucrare solidă" : "Lucrare încheiată") : s.perfect ? "Rundă fără greșeli" : acc >= 0.8 ? "Rundă foarte bună" : acc >= 0.5 ? "Treabă bună" : "Una grea — așa se învață";
    v.innerHTML = `<div style="text-align:center;padding-top:20px"><div class="emoji" style="font-size:60px">${isPaper ? (s.paperGrade >= 9 ? "🏆" : "📝") : s.perfect ? "✨" : acc >= 0.8 ? "🔥" : acc >= 0.5 ? "💪" : "🧠"}</div><h1 style="margin-top:8px">${title}</h1>
      ${isPaper ? `<div class="hero" style="margin:12px 0;text-align:center"><div class="upper">${esc(s.paper)} · nota ta</div><div class="grade num" id="pg">0.00</div><div class="small muted">${fmt(s.paperEarned)} / ${s.paperMax} puncte din barem (+ 10 oficiu)</div>${s.bossWon ? '<div style="margin-top:6px;font-weight:800;color:var(--volt)">🐉 Bossul săptămânii învins · +150 XP</div>' : ""}</div>` : ""}
      <div class="stat3"><div><b class="num" style="color:var(--volt)">+<span id="sx">0</span></b><span>XP câștigat</span></div><div><b class="num">${Math.round(acc * 100)}%</b><span>acuratețe</span></div><div><b class="num">${s.bestCombo}</b><span>cel mai bun combo</span></div></div>
      ${s.perfect ? `<div class="near" style="justify-content:center">✨ Bonus de sesiune perfectă <b>+30 XP</b></div>` : ""}
      <div class="card" style="text-align:left"><div class="upper">Stăpânire</div>${touched.map((c) => { const b = s.before[c], a = after[c]; return `<div class="mbar"><div class="t"><span>${esc(CATBY[c].name)}</span><span class="num" style="color:${a > b ? "var(--ok)" : a < b ? "var(--bad)" : "var(--tx3)"}">${b}% → ${a}%${a > b ? " ▲" : a < b ? " ▼" : ""}</span></div><div class="b"><i class="gain" data-w="${a}" style="width:${Math.min(a, b)}%"></i><i style="width:${Math.min(a, b)}%;background:${CATBY[c].color}"></i></div></div>`; }).join("")}
      <div class="row between small" style="margin-top:10px"><span class="muted">Nota estimată</span><b class="num">${s.gradeBefore.toFixed(2)} → ${gNow.toFixed(2)}</b></div></div>
      ${newB.length ? `<div class="card"><div class="upper">Insigne noi</div><div class="badges" style="margin-top:8px">${newB.map((b) => `<div class="badge got"><div class="e">${b.e}</div><b>${b.n}</b><span>${b.d}</span></div>`).join("")}</div></div>` : ""}
      ${s.results.some((r) => r.r < 1) ? `<p class="small muted">${s.results.filter((r) => r.r < 1).length} item(i) au intrat în coada de recapitulare: cele greșite revin mai târziu azi, cele parțial corecte mâine.</p>` : ""}
      <div class="near" style="text-align:left"><span class="ic">📅</span><span>${todayRec().a >= S.settings.goal ? `Obiectiv îndeplinit azi${streakNow() ? ` · 🔥 ${streakNow()}` : ""}. Mâine: <b>${tomorrowPreview()} recapitulări</b> + o provocare nouă 2×.` : `<b>Încă ${S.settings.goal - todayRec().a}</b> azi ca să-ți atingi obiectivul${streakNow() ? " și să păstrezi 🔥 " + streakNow() : " și să începi o serie"}.`}</span></div>
      </div>
      <div class="dock"><div class="grades" style="grid-template-columns:1fr 1.6fr"><button class="btn" id="home">Acasă</button><button class="btn volt" id="again">${isPaper ? "Recapitulează greșelile" : "⚡ Încă o rundă"}</button></div></div>`;
    countUp($("#sx", v), 0, s.xp, 1000);
    if (isPaper) { countUp($("#pg", v), 1, s.paperGrade, 1400, 2); if (s.paperGrade >= 9) setTimeout(() => confetti(1.4), 600); }
    else if (acc >= 0.8 && n >= 5) setTimeout(() => confetti(0.7), 400);
    requestAnimationFrame(() => setTimeout(() => $$(".gain", v).forEach((i) => i.style.width = i.dataset.w + "%"), 200));
    $("#home", v).onclick = () => { SES = null; location.hash = "#/home"; };
    $("#again", v).onclick = () => {
      if (isPaper) { const m = s.results.filter((r) => r.r < 1).map((r) => r.id); SES = null; m.length ? startSession("mistakes", m) : (location.hash = "#/home"); return; }
      const t = s.type; SES = null;
      if (t === "review" && dueItems().length) startSession("review", dueItems().slice(0, 20));
      else startSession("quick", quickRoundQueue());
    };
  };
  const fmt = (x) => (Math.round(x * 10) / 10).toString();

  // ---------------- skills
  routes.skills = (v) => {
    const ms = CATS.map((c) => catStats(c.id));
    const mastered = ms.filter((m) => m.mastered).length;
    v.innerHTML = topbar() + `<h2>Harta abilităților</h2><p class="muted small">${mastered}/${CATS.length} stăpânite. Stăpânită = cel puțin 90% din ultimele 20 de răspunsuri din categoria respectivă. Categoriile mai mari valorează mai multe puncte la examen.</p>
      <div class="skills">${CATS.slice().sort((a, b) => b.weight - a.weight).map((c) => skillTile(c.id)).join("")}</div>
      <button class="btn block" style="margin-top:14px" data-go="#/road">🧭 Traseu</button>`;
  };
  routes.skill = (v, c) => {
    const C = CATBY[c]; if (!C) { location.hash = "#/skills"; return; }
    const s = catStats(c);
    const items = Q.filter((q) => q.category === c);
    const mk = items.filter((q) => S.items[q.id] && S.items[q.id].r < 1).map((q) => q.id);
    const k = correctToMaster(c);
    const share = Math.round(100 * C.weight / CATS.reduce((a, x) => a + x.weight, 0));
    v.innerHTML = topbar() + `<button class="btn sm ghost" data-go="#/skills">‹ Harta abilităților</button>
      <div class="row" style="margin:8px 0"><div class="skill" style="border:0;background:none;padding:0"><div class="ring" style="width:96px;height:96px">${ring(s.mastery / 100, C.color, 96, 10, `<span class="num" style="font-size:20px">${s.mastery}%</span>`)}</div></div>
      <div class="grow"><h2 style="margin:0">${esc(C.name)} ${s.mastered ? "👑" : ""}</h2><div class="small muted">${items.length} iteme · ~${share}% din punctajul examenului · văzute ${s.seen}</div>
      <div class="small" style="margin-top:4px">${s.mastered ? "Stăpânită. Păstreaz-o proaspătă cu recapitulări." : s.n >= 8 && k <= 20 ? `<b>${k} corecte</b> la rând ca s-o stăpânești` : `Mai răspunde la ${Math.max(0, 20 - s.n)} întrebări ca să deblochezi stăpânirea`}</div></div></div>
      <div class="grid2"><button class="btn primary" id="drill">Exersează 10</button><button class="btn" id="mk" ${mk.length ? "" : "disabled"}>Reia ${mk.length} greșite</button></div>
      <div class="card lesson" style="--c:${C.color}"><div class="row between"><div class="upper">Fișă de lecție · ce trebuie să stăpânești</div>${S.cards[c] ? '<span class="tiny" style="color:var(--ok)">✓ învățat</span>' : ""}</div><div class="md"><ul>${C.master.map((m) => `<li>${MD.inline(m)}</li>`).join("")}</ul></div>
      ${S.cards[c] ? "" : `<button class="btn okl block" id="learn">✓ Am înțeles regulile (+10 XP)</button>`}</div>`;
    $("#drill", v).onclick = () => {
      const pool = items.slice(); F.order = "smart";
      startSession("practice", orderPool(pool).slice(0, 10).map((q) => q.id));
    };
    $("#mk", v).onclick = () => startSession("mistakes", mk);
    const l = $("#learn", v);
    if (l) l.onclick = () => {
      const before = levelOf(S.xp);
      S.cards[c] = Date.now(); award(10); const nb = checkBadges(); save();
      floatXP(10); SFX.right(); buzz(15);
      celebrate({ levelUp: levelOf(S.xp) > before ? levelOf(S.xp) : 0, newBadges: nb, chest: 0 });
      render();
    };
  };

  // ---------------- papers
  function openPaper(name, boss = false) {
    const p = PAPERS.find((x) => x.paper === name);
    const m = modal(`<div class="emoji">${boss ? "🐉" : "📝"}</div><div class="bigt">${esc(p.paper)}</div><p class="muted small">${p.items.length} iteme · ${p.points} puncte din barem · ${p.layoutOld ? "format vechi 30/30/30" : "format actual"}.<br>Parcurge-o în ordinea examenului. Notează fiecare item strict; scorul tău devine nota de bacalaureat.${boss ? "<br><b>Bossul săptămânii:</b> scor ≥ 8.5 pentru +150 XP." : ""}</p>${roadmap()[2].unlocked ? "" : '<p class="small" style="color:var(--mid)">Sfat de traseu: lucrările complete merg cel mai bine după exersările pe categorii. Poți începe și acum.</p>'}<div class="grid2" style="margin-top:14px"><button class="btn" data-close>Nu acum</button><button class="btn primary" id="st">Începe</button></div>`);
    $("#st", m.el).onclick = () => { m.close(); startSession("paper", p.items.slice(), { paper: p.paper, boss }); };
  }
  routes.papers = (v) => {
    const best = {};
    S.papers.forEach((p) => best[p.p] = Math.max(best[p.p] || 0, p.g));
    const st = roadmap()[2];
    const groups = {};
    PAPERS.forEach((p) => (groups[p.year] ||= []).push(p));
    const years = Object.keys(groups).sort((a, b) => b - a);
    v.innerHTML = topbar() + `<h2>Lucrări complete</h2><p class="muted small">Cele mai noi primele, ordinea recomandată de ghid. Modelul 2027 este formatul pe care îl vei susține.</p>
      ${st.unlocked ? "" : `<div class="card flat small">🔒 Etapa 3 din traseu. ${esc(st.unlockRule)} — poți deschide oricând orice lucrare.</div>`}
      ${S.papers.length ? `<div class="card"><div class="upper">Istoric</div><div class="list" style="margin-top:8px">${S.papers.slice(-5).reverse().map((h) => `<div class="li"><div class="grow"><b>${esc(h.p)}</b><span class="tiny muted">${h.d} · ${fmt(h.e)}/${h.m} p</span></div><span class="grade-pill num ${h.g >= 9.995 ? "g10" : ""}">${h.g.toFixed(2)}</span></div>`).join("")}</div></div>` : ""}
      ${years.map((y) => `<h3 class="section-t">${y}</h3><div class="list">${groups[y].map((p) => `<button class="li" data-p="${esc(p.paper)}"><div class="grow"><b>${esc(p.paper)}${p.paper === weeklyBoss() ? " 🐉" : ""}</b><span class="tiny muted">${p.items.length} iteme · ${p.points} p${p.layoutOld ? " · format vechi" : ""}</span></div>${best[p.paper] ? `<span class="grade-pill num ${best[p.paper] >= 9.995 ? "g10" : ""}">${best[p.paper].toFixed(2)}</span>` : '<span class="muted">›</span>'}</button>`).join("")}</div>`).join("")}`;
    $$("[data-p]", v).forEach((b) => b.onclick = () => openPaper(b.dataset.p, b.dataset.p === weeklyBoss()));
  };

  // ---------------- me
  function heatmap() {
    const t = TODAY();
    const start = t - 7 * 17 - ((t + 3) % 7); // align columns to Mondays
    let h = "";
    for (let d = start; d <= t; d++) {
      const r = S.days[dayKey(d)];
      const a = r ? r.a : 0;
      const lv = S.streak.frozen.includes(d) ? "fz" : a === 0 ? "" : a < S.settings.goal / 2 ? "l1" : a < S.settings.goal ? "l2" : a < S.settings.goal * 2 ? "l3" : "l4";
      h += `<i class="${lv} ${d === t ? "today" : ""}" title="${dayKey(d)}: ${a} răspunsuri"></i>`;
    }
    return `<div class="heat">${h}</div>`;
  }
  routes.me = (v) => {
    const T = S.totals;
    const L = levelOf(S.xp);
    v.innerHTML = topbar() + `<h2>Tu</h2>
      <div class="grid2"><div class="card"><div class="upper">Nivel</div><div style="font-family:var(--display);font-size:28px;font-weight:850">${L}</div><div class="small muted">${levelTitle(L)} · ${S.xp} XP</div></div>
      <div class="card"><div class="upper">Răspunse</div><div style="font-family:var(--display);font-size:28px;font-weight:850" class="num">${T.answered}</div><div class="small muted">${Object.keys(S.items).length}/${Q.length} iteme văzute · ${T.answered ? Math.round(100 * T.correct / T.answered) : 0}% corecte</div></div></div>
      <div class="card"><div class="row between"><div class="upper">Calendarul seriei</div><span class="small">🔥 ${streakNow()} acum · cel mai bun ${S.streak.best} · 🧊 ${S.streak.freezes}</span></div><div style="margin-top:10px">${heatmap()}</div><div class="tiny muted" style="margin-top:6px">O zi contează când îți atingi obiectivul zilnic. Fiecare serie de 7 zile aduce un 🧊 îngheț (maximum 3), care acoperă automat o zi ratată.</div></div>
      <div class="card"><div class="row between"><div class="upper">Insigne</div><span class="small muted">${Object.keys(S.badges).length}/${BADGES.length}</span></div><div class="badges" style="margin-top:10px">${BADGES.map((b) => `<div class="badge ${S.badges[b.id] ? "got" : ""}"><div class="e">${b.e}</div><b>${b.n}</b><span>${b.d}</span></div>`).join("")}</div></div>
      <div class="list"><button class="li" data-go="#/mistakes"><span>📕</span><div class="grow"><b>Jurnalul greșelilor</b><span class="tiny muted">${mistakes().length} iteme cu capcanele lor</span></div>›</button>
      <button class="li" data-go="#/road"><span>🧭</span><div class="grow"><b>Traseu</b></div>›</button>
      <button class="li" data-go="#/guide"><span>📘</span><div class="grow"><b>Ghidul 10 perfect</b></div>›</button>
      <button class="li" data-go="#/settings"><span>⚙️</span><div class="grow"><b>Setări și date</b><span class="tiny muted">Obiectiv zilnic, sunet, export / import, resetare</span></div>›</button></div>
      <p class="tiny muted" style="text-align:center;margin-top:20px">bac-math-trainer-ro v${APP_VERSION} · ${Q.length} iteme din ${PAPERS.length} lucrări</p>`;
  };
  routes.mistakes = (v) => {
    const m = mistakes();
    v.innerHTML = topbar() + `<button class="btn sm ghost" data-go="#/me">‹ Înapoi</button><h2>Jurnalul greșelilor</h2>` +
      (m.length ? `<button class="btn primary block" id="retry">Reia aceste ${Math.min(20, m.length)}${m.length > 20 ? ` (din ${m.length})` : ""}</button><div class="list" style="margin-top:12px">${m.map((id) => { const q = BYID[id], it = S.items[id]; return `<div class="card" style="margin:0"><div class="meta" style="margin:0 0 6px">${catPill(q.category)}<span class="pill">${esc(q.paper)} · ${q.item}</span><span class="pill">${it.r === 0.5 ? "parțial" : "greșit"}</span></div><b>${esc(q.title)}</b>${q.trap && q.trap !== "-" ? `<div class="trap-box md small">${MD.render(q.trap)}</div>` : ""}</div>`; }).join("")}</div>`
        : `<div class="empty"><div class="e">🧹</div><p>Nicio greșeală înregistrată. Itemele greșite sau parțial corecte apar aici, cu capcanele lor.</p></div>`);
    const r = $("#retry", v); if (r) r.onclick = () => startSession("mistakes", m.slice(0, 20));
  };
  routes.guide = (v) => {
    v.innerHTML = topbar() + `<button class="btn sm ghost" data-go="#/me">‹ Înapoi</button><div class="card md">${MD.render(GUIDE.replace(/^# .*\n/, "## Ghidul 10 perfect\n"))}</div>`;
  };
  routes.settings = (v) => {
    v.innerHTML = topbar() + `<button class="btn sm ghost" data-go="#/me">‹ Înapoi</button><h2>Setări</h2>
      <div class="card"><div class="upper">Obiectiv zilnic (întrebări)</div><div class="seg" style="margin-top:8px" id="goal">${[10, 20, 30, 50].map((g) => `<button data-v="${g}" class="${S.settings.goal === g ? "on" : ""}">${g}</button>`).join("")}</div>
      <div class="switch" style="margin-top:8px"><span>Efecte sonore</span><button class="tog ${S.settings.sound ? "on" : ""}" id="snd" aria-label="sunet"></button></div>
      <div class="switch"><span>Vibrații (telefoane)</span><button class="tog ${S.settings.haptics ? "on" : ""}" id="hap" aria-label="vibrații"></button></div></div>
      <div class="card"><div class="upper">Datele tale</div><p class="small muted">Progresul este salvat doar în acest browser. Exportă-l ca să-l muți pe alt dispozitiv sau ca rezervă.</p>
      <div class="grid2"><button class="btn" id="exp">⬇️ Exportă</button><label class="btn" style="cursor:pointer">⬆️ Importă<input type="file" id="imp" accept="application/json,.json" hidden></label></div>
      <button class="btn bad block" id="rst" style="margin-top:10px">Resetează tot progresul</button></div>
      <div class="card small muted">Instalare: deschide această pagină pe telefon, apoi <b>Partajează → Adaugă pe ecranul principal</b> (iPhone) sau <b>⋮ → Instalează aplicația</b> (Android). Funcționează offline după prima încărcare.</div>`;
    $$("#goal button", v).forEach((b) => b.onclick = () => { S.settings.goal = +b.dataset.v; save(); render(); });
    $("#snd", v).onclick = () => { S.settings.sound = !S.settings.sound; S.settings.soundOffered = true; save(); if (S.settings.sound) SFX.right(); render(); };
    $("#hap", v).onclick = () => { S.settings.haptics = !S.settings.haptics; save(); buzz(20); render(); };
    $("#exp", v).onclick = exportData;
    $("#imp", v).onchange = (e) => importData(e.target.files[0]);
    $("#rst", v).onclick = () => {
      if (!confirm("Resetezi TOT progresul (XP, serie, stăpânire, istoric)? Exportă-l înainte dacă vrei o copie de rezervă.")) return;
      if (!confirm("Sigur resetezi? Nu se poate anula.")) return;
      localStorage.removeItem(KEY); S = fresh(); SES = null; location.hash = "#/onboard"; render();
    };
  };
  function exportData() {
    const blob = new Blob([JSON.stringify({ app: "bac-math-trainer", exported: new Date().toISOString(), progress: S }, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `bac-math-progres-${dayKey(TODAY())}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    toast("💾", "Progres exportat.");
  }
  function importData(file) {
    if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const o = JSON.parse(rd.result);
        const p = o.progress || o;
        if (typeof p.xp !== "number" || typeof p.items !== "object") throw new Error("not a progress file");
        S = migrate(p); save(); toast("✅", "Progres importat."); location.hash = "#/home"; render();
      } catch (e) { toast("⚠️", "Fișierul nu este un export valid al aplicației."); }
    };
    rd.readAsText(file);
  }
  window.__importText = (txt) => { const o = JSON.parse(txt); S = migrate(o.progress || o); save(); render(); };

  // ---------------- onboarding & placement
  // one item from each of these, spread over the main topics (ids from data/categories.json)
  const PLACE_CATS = ["functions", "derivatives", "study", "integrals", "limits", "matrices", "vectors", "complex", "exp-log", "combinatorics"];
  function placementQueue() {
    const used = new Set();
    return PLACE_CATS.map((c) => {
      let cand = Q.filter((q) => q.category === c && !q.thin && q.year >= 2019 && !used.has(q.id) && q.points <= 6);
      if (!cand.length) cand = Q.filter((q) => q.category === c && !used.has(q.id));
      const pick = cand[Math.floor(Math.random() * cand.length)];
      used.add(pick.id);
      return pick.id;
    });
  }
  let onbStep = 0;
  routes.onboard = (v) => {
    if (onbStep === 0) {
      v.innerHTML = `<div class="onb"><img class="logo" src="icons/icon.svg" alt=""><h1>Antrenează-te pentru un <em>10</em>.</h1><p class="muted" style="font-size:18px;margin:0">Bac Matematică, M_mate-info. Fiecare item din <b>${PAPERS.length} lucrări oficiale</b> (${YMIN}–${YMAX}), ${Q.length.toLocaleString("en")} întrebări, cu capcanele baremului.</p>
        <div class="stat3" style="margin:0"><div><b class="num">${PAPERS.length}</b><span>lucrări oficiale</span></div><div><b class="num">${Q.length.toLocaleString("en")}</b><span>iteme disecate</span></div><div><b class="num">${CATS.length}</b><span>abilități de stăpânit</span></div></div>
        <div class="near"><span class="ic">⚡</span><span>Runde scurte, XP, serii — și o <b>notă de bac estimată</b>, care crește doar când chiar devii mai bun.</span></div>
        <button class="btn primary block" id="n1" style="min-height:58px;font-size:18px">Hai să începem</button><button class="btn ghost small" id="imp0">Am un fișier de progres</button><input type="file" id="impf" accept=".json" hidden></div>`;
      $("#n1", v).onclick = () => { onbStep = 1; render(); };
      $("#imp0", v).onclick = () => $("#impf", v).click();
      $("#impf", v).onchange = (e) => importData(e.target.files[0]);
    } else if (onbStep === 1) {
      const opts = [[10, "Relaxat", "~5 min/zi"], [20, "Regulat", "~10 min/zi"], [30, "Serios", "~15 min/zi"], [50, "Mod maxim", "~25 min/zi"]];
      v.innerHTML = `<div class="onb"><div class="upper">Pasul 1 din 2</div><h1>Obiectiv zilnic</h1><p class="muted" style="margin:0">Întrebări pe zi. Atingerea lui păstrează seria. Îl poți schimba oricând.</p>
        <div class="goalpick">${opts.map(([g, n, t]) => `<button data-g="${g}" class="${S.settings.goal === g ? "on" : ""}"><b>${n} · ${g}</b><span>${t}</span></button>`).join("")}</div>
        <button class="btn primary block" id="n2" style="min-height:58px;font-size:18px">Urmează: test de plasare cu 10 întrebări</button><p class="small muted" style="text-align:center;margin:0">Testul de plasare stabilește harta abilităților și nota ta estimată.</p></div>`;
      $$("[data-g]", v).forEach((b) => b.onclick = () => { S.settings.goal = +b.dataset.g; $$("[data-g]", v).forEach((x) => x.classList.toggle("on", x === b)); });
      $("#n2", v).onclick = () => { save(); onbStep = 2; startSession("placement", placementQueue()); };
    } else {
      onbStep = 0; render();
    }
  };
  function finishPlacement() {
    const s = SES;
    const byCat = {};
    s.results.forEach((r) => { const c = BYID[r.id].category; (byCat[c] ||= []).push(r.r); });
    for (const c in byCat) S.prior[c] = byCat[c].reduce((a, b) => a + b, 0) / byCat[c].length;
    S.cat = {}; // placement answers are the prior, not part of the 20-answer window
    for (const c in byCat) S.cat[c] = [];
    const all = s.results.map((r) => r.r);
    const avg = all.length ? all.reduce((a, b) => a + b, 0) / all.length : 0.35;
    CATS.forEach((c) => { if (S.prior[c.id] === undefined) S.prior[c.id] = Math.round(avg * 0.85 * 100) / 100; });
    S.onboarded = true; S.placed = true;
    const g = predictedGrade();
    S.gradeHist[dayKey(TODAY())] = +g.toFixed(2);
    checkBadges(); save();
    SES = null;
    location.hash = "#/home";
    render();
    const m = modal(`<div class="upper">Punctul tău de plecare</div><div class="bigt" style="font-size:20px;margin-top:6px">Nota de bac estimată</div><div class="grade num" style="font-family:var(--display);font-weight:850;font-size:72px;line-height:1" id="pgx">1.00</div><p class="muted small">${all.filter((x) => x === 1).length}/${all.length} itemuri de plasare corecte. Cifra crește pe măsură ce acuratețea din fiecare categorie crește — ponderată după punctajul fiecărei categorii la examen.</p><p class="small">Urmează: o rundă rapidă pe cele mai slabe subiecte.</p><button class="btn volt block" id="firstqr">⚡ Începe prima rundă rapidă</button><button class="btn ghost block small" data-close style="margin-top:6px">Mai întâi mă uit pe aici</button>`);
    $("#firstqr", m.el).onclick = () => { m.close(); startSession("quick", quickRoundQueue()); };
    countUp($("#pgx", m.el), 1, g, 1300, 2);
    setTimeout(() => confetti(0.8), 900);
  }

  // ------------------------------------------------------------------ boot
  async function boot() {
    load();
    try {
      const [qs, cs] = await Promise.all([fetch("data/questions.json", { cache: "no-cache" }).then((r) => r.json()), fetch("data/categories.json", { cache: "no-cache" }).then((r) => r.json())]);
      Q = qs.items; PAPERS = qs.papers; CATS = cs.categories; GUIDE = cs.guide;
      Q.forEach((q) => BYID[q.id] = q);
      CATS.forEach((c) => CATBY[c.id] = c);
      SUBJ_I_CATS = [...new Set(Q.filter((q) => q.subject === "I").map((q) => q.category))];
      YMIN = Math.min(...Q.map((q) => q.year)); YMAX = Math.max(...Q.map((q) => q.year));
      if (!(F.y0 >= YMIN && F.y0 <= YMAX)) F.y0 = YMIN;
      if (!(F.y1 >= F.y0 && F.y1 <= YMAX)) F.y1 = YMAX;
    } catch (e) {
      $("#app").innerHTML = `<div class="empty"><div class="e">📡</div><p>Nu am putut încărca datele cu întrebări. Verifică conexiunea și reîncarcă pagina.</p></div>`;
      return;
    }
    S.startTs = Date.now();
    checkStreakOnLoad();
    render();
    if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => { });
  }

  window.BIT = { start: (t, q, o) => startSession(t, q, o), get S() { return S; }, get SES() { return SES; }, predictedGrade, catStats, levelOf, lvlXP, roadmap, dueItems, save, render, Q: () => Q, BYID: () => BYID };
  boot();
})();
