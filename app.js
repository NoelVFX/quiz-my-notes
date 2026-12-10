import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";

// Public (anon) key: safe in the browser. Row Level Security decides what it can do.
const SUPABASE_URL = "https://yveyazqpavmtjmovyehd.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl2ZXlhenFwYXZtdGptb3Z5ZWhkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY5MDQyMjYsImV4cCI6MjExMjQ4MDIyNn0.4k9nI31VO8bonFeBykcNNa6kIzfErjI-8TXfUV9KMA4";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const app = document.getElementById("app");
const LETTERS = ["A", "B", "C", "D"];

// Confidence bets: a right answer earns the bet, a wrong one loses it.
const BETS = [
  { value: 1, label: "Guessing" },
  { value: 2, label: "Fairly sure" },
  { value: 3, label: "Certain" },
];
const pointsFor = (right, bet) => (right ? bet : -bet);
const MINUS = "−";
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `${MINUS}${-n}` : "0");
const plain = (n) => (n < 0 ? `${MINUS}${-n}` : String(n));

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const icon = (name, weight = "ph") => `<i class="${weight} ph-${name}" aria-hidden="true"></i>`;
const formatSize = (bytes) =>
  bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

// One keyboard handler at a time, owned by the current view.
let onKey = null;
document.addEventListener("keydown", (e) => {
  if (onKey && !e.metaKey && !e.ctrlKey && !e.altKey) onKey(e);
});

// ---------- Routing ----------
// Live views hold a Realtime channel and timers; leaving the view tears them down.
let leaveView = null;
function route() {
  onKey = null;
  if (leaveView) { leaveView(); leaveView = null; }
  const h = location.hash;
  let m;
  if ((m = h.match(/^#\/q\/([0-9a-f-]{36})$/))) showQuiz(m[1]);
  else if ((m = h.match(/^#\/host\/([0-9a-f-]{36})$/))) showHost(m[1]);
  else if (/^#\/host\/?$/.test(h)) showHostPicker();
  else if ((m = h.match(/^#\/play\/([0-9a-f-]{36})$/))) showPlayer(m[1]);
  else if ((m = h.match(/^#\/join(?:\/([A-Za-z]{0,4}))?$/))) showJoin(m[1] || "");
  else showHome();
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);

const loadingView = () =>
  `<div class="making" aria-busy="true"><div class="skeleton"><div></div><div></div><div></div><div></div><div></div></div></div>`;
function messageView(title, text, actions = "") {
  app.innerHTML = `
    <div class="making">
      <h1>${esc(title)}</h1>
      <p class="sub">${esc(text)}</p>
      ${actions ? `<div class="actions">${actions}</div>` : ""}
    </div>`;
}

// ---------- Shared pieces ----------
function sourceBlock(q, { sweep = false } = {}) {
  return `
    <div class="source">
      <div class="source-head">${icon("book-open-text")}<span>Page ${esc(q.page)} of your notes</span></div>
      <blockquote>“<span class="hl${sweep ? " sweep" : ""}">${esc(q.source_quote)}</span>”</blockquote>
    </div>`;
}

function verdictRow(right, bet) {
  return `
    <div class="verdict ${right ? "good" : "bad"}">
      ${icon(right ? "check-circle" : "x-circle", "ph-fill")}
      <span>${right ? "Correct" : "Not quite"}, you bet ${bet}×</span>
      <span class="delta tnum">${signed(pointsFor(right, bet))}</span>
    </div>`;
}

// ---------- Home ----------
function showHome(errorMessage = "") {
  app.innerHTML = `
    <section class="hero">
      <div>
        <h1>Turn your notes into a <mark>quiz</mark>.</h1>
        <p class="lede">Upload a PDF of your notes. Bet on how sure you are, and see the exact line behind every answer.</p>

        <form class="panel" id="upload-form" novalidate>
          <div id="file-slot"></div>
          <div class="form-foot">
            <div class="count-field">
              <div class="count-head">
                <label for="count">Questions</label>
                <output id="count-out" for="count" class="tnum">8</output>
              </div>
              <input type="range" class="range" id="count" name="count" min="1" max="10" step="1" value="8">
              <div class="count-scale" aria-hidden="true"><span>1</span><span>10</span></div>
            </div>
            <button class="btn" id="go" type="submit" disabled>Make my quiz ${icon("arrow-right", "ph-bold")}</button>
          </div>
          ${errorMessage ? `<div class="alert" role="alert">${icon("warning-circle")}<span>${esc(errorMessage)}</span></div>` : ""}
        </form>

        <div class="live-cta">
          <span class="label">Playing with a group?</span>
          <a class="btn secondary" href="#/host">${icon("presentation-chart", "ph-bold")} Host a live game</a>
          <a class="btn secondary" href="#/join">${icon("users-three", "ph-bold")} Join a game</a>
        </div>
      </div>

      <div>
        <div class="preview" aria-label="Example of an answered question">
          <div class="qcard">
            <div class="qmeta"><span class="tnum">Question 3 of 8</span><span class="tnum">7 pts</span></div>
            <p class="question">Which molecule joins acetyl-CoA to start the citric acid cycle?</p>
            <div class="options">
              <div class="option dim"><span class="key">A</span><span>Pyruvate</span><span></span></div>
              <div class="option correct"><span class="key">B</span><span>Oxaloacetate</span><i class="state ph-fill ph-check-circle" aria-hidden="true"></i></div>
              <div class="option dim"><span class="key">C</span><span>Glucose</span><span></span></div>
            </div>
            <div class="reveal">
              ${verdictRow(true, 3)}
              ${sourceBlock({ page: 4, source_quote: "Acetyl-CoA combines with oxaloacetate to form citrate, the first step of the cycle." }, { sweep: true })}
            </div>
          </div>
        </div>
        <p class="preview-caption">Right answers win your bet. Wrong ones lose it.</p>
      </div>
    </section>

    <section class="section narrow">
      <h2>Try someone else's quiz</h2>
      <p class="sub">No upload needed.</p>
      <ul class="recent" id="recent"><li class="empty">Loading quizzes…</li></ul>
    </section>
  `;

  const form = document.getElementById("upload-form");
  const slot = document.getElementById("file-slot");
  const go = document.getElementById("go");
  let chosen = null;

  const renderEmpty = (hint = "") => {
    slot.innerHTML = `
      <label class="dropzone" id="dropzone">
        <input type="file" id="file" accept="application/pdf" aria-label="Choose a PDF of your notes">
        <span class="icon-tile">${icon("file-pdf")}</span>
        <strong>${hint ? esc(hint) : "Drop your PDF here"}</strong>
        <small>or tap to browse · up to 25 MB</small>
      </label>`;
    const dz = document.getElementById("dropzone");
    const input = document.getElementById("file");
    input.addEventListener("change", () => choose(input.files[0]));
    ["dragenter", "dragover"].forEach((t) => dz.addEventListener(t, (e) => { e.preventDefault(); dz.classList.add("drag"); }));
    ["dragleave", "drop"].forEach((t) => dz.addEventListener(t, (e) => { e.preventDefault(); dz.classList.remove("drag"); }));
    dz.addEventListener("drop", (e) => choose(e.dataTransfer.files[0]));
  };

  const renderChosen = (file) => {
    slot.innerHTML = `
      <div class="file-chip">
        <span class="icon-tile">${icon("file-pdf", "ph-fill")}</span>
        <div class="meta"><div class="name">${esc(file.name)}</div><div class="size">${formatSize(file.size)}</div></div>
        <button type="button" class="icon-btn" id="clear" aria-label="Remove file">${icon("x", "ph-bold")}</button>
      </div>`;
    document.getElementById("clear").addEventListener("click", () => { chosen = null; go.disabled = true; renderEmpty(); });
  };

  const choose = (file) => {
    if (!file) return;
    if (file.type !== "application/pdf") return renderEmpty("That isn't a PDF. Choose a .pdf file.");
    if (file.size > 25 * 1024 * 1024) return renderEmpty("That file is over 25 MB. Try a smaller one.");
    chosen = file;
    go.disabled = false;
    renderChosen(file);
    go.focus();
  };

  // Question count slider: show the number and fill the track up to the thumb.
  const range = document.getElementById("count");
  const out = document.getElementById("count-out");
  const syncRange = () => {
    out.textContent = range.value;
    range.style.setProperty("--fill", `${((range.value - range.min) / (range.max - range.min)) * 100}%`);
  };
  range.addEventListener("input", syncRange);
  syncRange();

  renderEmpty();
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (chosen) makeQuiz(chosen, Number(range.value));
  });

  loadRecent();
}

async function loadRecent() {
  const { data, error } = await supabase
    .from("quizzes")
    .select("id, title, questions, created_at")
    .order("created_at", { ascending: false })
    .limit(6);
  const list = document.getElementById("recent");
  if (!list) return;
  if (error || !data?.length) {
    list.innerHTML = `<li class="empty">No quizzes yet. Upload notes to make the first one.</li>`;
    return;
  }
  list.innerHTML = data
    .map((q, i) => `
      <li style="--i:${i}"><a href="#/q/${q.id}">
        <span class="title">${esc(q.title)}</span>
        <span class="meta tnum">${q.questions.length} questions</span>${icon("caret-right", "ph-bold")}
      </a></li>`)
    .join("");
}

// ---------- Upload + generate ----------
async function makeQuiz(file, count) {
  const steps = ["Uploading your notes", "Reading every page", "Writing questions", "Finding each answer's source"];
  app.innerHTML = `
    <div class="making">
      <h1>Making your quiz</h1>
      <p class="sub">Usually about 30 seconds.</p>
      <ol class="steps" id="steps">${steps.map((s) => `<li>${icon("circle")}<span>${s}</span></li>`).join("")}</ol>
      <div class="skeleton" aria-hidden="true"><div></div><div></div><div></div><div></div><div></div></div>
    </div>`;
  const items = [...document.querySelectorAll("#steps li")];
  const setStep = (n) =>
    items.forEach((li, i) => {
      li.className = i < n ? "done" : i === n ? "active" : "";
      li.querySelector("i").className =
        i < n ? "ph-fill ph-check-circle" : i === n ? "ph-bold ph-circle-notch spin" : "ph ph-circle";
    });
  let step = 0;
  setStep(0);
  let timer = null;

  try {
    const path = `uploads/${crypto.randomUUID()}.pdf`;
    const { error: upErr } = await supabase.storage.from("notes").upload(path, file, { contentType: "application/pdf" });
    if (upErr) throw new Error("The upload failed. Check the file and try again.");
    setStep((step = 1));
    timer = setInterval(() => { if (step < steps.length - 1) setStep(++step); }, 8000);

    const { data, error } = await supabase.functions.invoke("generate-quiz", { body: { path, count } });
    if (error) {
      let message = "Something went wrong making your quiz. Try again.";
      try { message = (await error.context.json()).error || message; } catch {}
      throw new Error(message);
    }
    location.hash = `#/q/${data.id}`;
  } catch (err) {
    showHome(err.message);
  } finally {
    clearInterval(timer);
  }
}

// ---------- Quiz ----------
async function showQuiz(id) {
  app.innerHTML = `<div class="making" aria-busy="true"><div class="skeleton"><div></div><div></div><div></div><div></div><div></div></div></div>`;
  const { data: quiz, error } = await supabase.from("quizzes").select("id, title, questions").eq("id", id).single();
  if (error || !quiz) {
    app.innerHTML = `
      <div class="making">
        <h1>Quiz not found</h1>
        <p class="sub">That link doesn't match a quiz. It may have been mistyped.</p>
        <div class="actions"><a class="btn" href="#/">Make a new quiz</a></div>
      </div>`;
    return;
  }
  startQuiz(quiz);
}

function startQuiz(quiz) {
  app.innerHTML = `
    <div class="quiz-wrap narrow">
      <div class="quiz-head">
        <h1>${esc(quiz.title)}</h1>
        <button class="ghost-link" id="host-live" type="button">${icon("users-three")}<span>Host live</span></button>
      </div>
      <div class="quiz-meta tnum"><span id="count"></span><span id="points"></span></div>
      <div class="progress" aria-hidden="true"><span id="bar"></span></div>
      <div id="stage"></div>
    </div>`;
  document.getElementById("host-live").addEventListener("click", (e) => hostLive(quiz.id, e.currentTarget));
  renderQuestion(quiz, { index: 0, correct: 0, points: 0, answers: [] });
  window.scrollTo(0, 0);
}

function updateHead(state, total) {
  document.getElementById("count").textContent = `${state.index + 1} / ${total}`;
  document.getElementById("points").textContent = `${plain(state.points)} pts`;
}

function renderQuestion(quiz, state, { instant = false } = {}) {
  const q = quiz.questions[state.index];
  const total = quiz.questions.length;
  updateHead(state, total);
  document.getElementById("bar").style.transform = `scaleX(${state.index / total})`;

  const stage = document.getElementById("stage");
  stage.innerHTML = `
    <div class="qcard${instant ? "" : " swap"}">
      <p class="question">${esc(q.question)}</p>
      <div class="options" role="group" aria-label="Answers">
        ${q.options.map((opt, i) => `
          <button class="option" data-i="${i}" aria-pressed="false"><span class="key">${LETTERS[i]}</span><span>${esc(opt)}</span><span class="slot"></span></button>`).join("")}
      </div>
      <div class="bet" id="bet">
        <div class="bet-head">
          <p class="bet-label" id="bet-label">Pick an answer, then bet on it</p>
          <span class="hint">Press <kbd>1</kbd><kbd>2</kbd><kbd>3</kbd></span>
        </div>
        <div class="bet-buttons" role="group" aria-labelledby="bet-label">
          ${BETS.map((b) => `
            <button class="bet-btn" data-bet="${b.value}" disabled>
              <span class="mult">${b.value}×</span><span class="desc">${b.label}</span>
            </button>`).join("")}
        </div>
      </div>
      <div id="feedback"></div>
    </div>`;

  const optionBtns = [...stage.querySelectorAll(".option")];
  const betBtns = [...stage.querySelectorAll(".bet-btn")];
  const label = document.getElementById("bet-label");
  let selected = null;
  let locked = false;

  const select = (i, { viaKey = false } = {}) => {
    if (locked || i < 0 || i >= q.options.length) return;
    const first = selected === null;
    selected = i;
    optionBtns.forEach((b, j) => {
      b.classList.toggle("selected", j === i);
      b.setAttribute("aria-pressed", String(j === i));
    });
    betBtns.forEach((b) => (b.disabled = false));
    label.textContent = "How sure are you?";
    if (first && !viaKey) document.getElementById("bet").scrollIntoView({ block: "nearest", behavior: "smooth" });
  };

  const lockIn = (bet, { viaKey = false } = {}) => {
    if (locked || selected === null) return;
    locked = true;
    const right = selected === q.answer_index;
    if (right) state.correct++;
    state.points += pointsFor(right, bet);
    state.answers.push({ picked: selected, bet, right });

    optionBtns.forEach((b, i) => {
      b.disabled = true;
      b.classList.remove("selected");
      if (i === q.answer_index) {
        b.classList.add("correct");
        b.querySelector(".slot").outerHTML = `<i class="state ph-fill ph-check-circle" aria-label="Correct answer"></i>`;
      } else if (i === selected) {
        b.classList.add("wrong");
        b.querySelector(".slot").outerHTML = `<i class="state ph-fill ph-x-circle" aria-label="Your answer"></i>`;
      } else {
        b.classList.add("dim");
      }
    });
    betBtns.forEach((b) => {
      b.disabled = true;
      b.classList.toggle("chosen", Number(b.dataset.bet) === bet);
    });
    label.textContent = `You bet ${bet}×`;
    updateHead(state, total);
    document.getElementById("bar").style.transform = `scaleX(${(state.index + 1) / total})`;

    const last = state.index === total - 1;
    document.getElementById("feedback").innerHTML = `
      <div class="reveal${viaKey ? " instant" : ""}">
        ${verdictRow(right, bet)}
        <p class="explanation">${esc(q.explanation)}</p>
        ${sourceBlock(q, { sweep: true })}
        <div class="next-row">
          <span class="hint">Press <kbd>Enter</kbd></span>
          <button class="btn" id="next">${last ? "See results" : "Next question"} ${icon("arrow-right", "ph-bold")}</button>
        </div>
      </div>`;
    const next = document.getElementById("next");
    const advance = ({ viaKey: key = false } = {}) => {
      if (last) showResults(quiz, state);
      else { state.index++; renderQuestion(quiz, state, { instant: key }); }
    };
    next.addEventListener("click", () => advance());
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: "nearest", behavior: viaKey ? "auto" : "smooth" });
    onKey = (e) => {
      if (e.key === "Enter" && document.activeElement !== next) { e.preventDefault(); advance({ viaKey: true }); }
    };
  };

  optionBtns.forEach((btn) => btn.addEventListener("click", () => select(Number(btn.dataset.i))));
  betBtns.forEach((btn) => btn.addEventListener("click", () => lockIn(Number(btn.dataset.bet))));
  onKey = (e) => {
    const letter = ["a", "b", "c", "d"].indexOf(e.key.toLowerCase());
    if (letter >= 0) return select(letter, { viaKey: true });
    const bet = ["1", "2", "3"].indexOf(e.key);
    if (bet >= 0) lockIn(bet + 1, { viaKey: true });
  };
}

// ---------- Results ----------
async function showResults(quiz, state) {
  onKey = null;
  const total = quiz.questions.length;
  const pct = Math.round((state.correct / total) * 100);
  // Misses you were most sure about come first: those are the ones to review.
  const missed = quiz.questions
    .map((q, i) => ({ q, a: state.answers[i] }))
    .filter((m) => !m.a.right)
    .sort((x, y) => y.a.bet - x.a.bet);
  const pages = [...new Set(missed.map((m) => m.q.page))].sort((a, b) => a - b);
  const message =
    pct === 100 ? "Every answer right. You know these notes." :
    pct >= 70 ? "Solid. A few spots worth another look." :
    pct >= 40 ? "Getting there. Start with the pages below." :
    "Worth another read. Start with the pages below.";

  const byBet = [...BETS].reverse().map((b) => {
    const placed = state.answers.filter((a) => a.bet === b.value);
    return { ...b, n: placed.length, right: placed.filter((a) => a.right).length };
  });
  const sureMisses = state.answers.filter((a) => a.bet === 3 && !a.right).length;
  const luckyGuesses = state.answers.filter((a) => a.bet === 1 && a.right).length;
  const insight =
    sureMisses > 0
      ? `You were certain about ${sureMisses === 1 ? "one answer" : `${sureMisses} answers`} that turned out wrong. Review ${sureMisses === 1 ? "it" : "them"} first.`
      : luckyGuesses > 1
        ? `${luckyGuesses} of your guesses were right. Make sure you know why.`
        : "Your confidence matched what you actually knew.";

  app.innerHTML = `
    <div class="results narrow">
      <div class="quiz-head"><h1>${esc(quiz.title)}</h1></div>
      <div class="score-card swap">
        <div class="score-big tnum">${plain(state.points)}</div>
        <p class="score-sub tnum">points out of ${total * 3}, with ${state.correct} of ${total} correct</p>
        <p class="message">${message}</p>

        <div class="calib">
          <h3>How sure you were</h3>
          <div class="calib-grid">
            ${byBet.map((b) => `
              <div class="calib-cell">
                <span class="mult">${b.value}×</span>
                <span class="lbl">${b.label}</span>
                <span class="val tnum">${b.n ? `${b.right} of ${b.n} right` : "Not used"}</span>
              </div>`).join("")}
          </div>
          <p class="calib-note">${insight}</p>
        </div>

        ${pages.length ? `
          <div class="pages-block">
            <h3>Go back to</h3>
            <div class="chips">${pages.map((p) => `<span class="chip tnum">Page ${esc(p)}</span>`).join("")}</div>
          </div>` : ""}
      </div>

      ${missed.length ? `
        <section class="section" style="margin-top:36px">
          <h2>What you missed</h2>
          <div class="missed">
            ${missed.map(({ q, a }) => `
              <div class="missed-item">
                <span class="tag tnum">You bet ${a.bet}×, ${signed(-a.bet)}</span>
                <p class="q">${esc(q.question)}</p>
                <p class="a">${icon("check-circle", "ph-fill")}<span>${esc(q.options[q.answer_index])}</span></p>
                ${sourceBlock(q)}
              </div>`).join("")}
          </div>
        </section>` : ""}

      <div class="actions">
        <button class="btn" id="retake">${icon("arrow-counter-clockwise", "ph-bold")} Retake</button>
        <button class="btn secondary" id="host-live">${icon("users-three", "ph-bold")} <span>Host live</span></button>
        <button class="btn secondary" id="share">${icon("link", "ph-bold")} <span>Copy link</span></button>
        <a class="btn secondary" href="#/">${icon("plus", "ph-bold")} New notes</a>
      </div>
      <p class="stats tnum" id="stats"></p>
    </div>`;

  window.scrollTo(0, 0);
  document.getElementById("retake").addEventListener("click", () => startQuiz(quiz));
  document.getElementById("host-live").addEventListener("click", (e) => hostLive(quiz.id, e.currentTarget));
  document.getElementById("share").addEventListener("click", async (e) => {
    const label = e.currentTarget.querySelector("span");
    try { await navigator.clipboard.writeText(location.href); label.textContent = "Link copied"; }
    catch { label.textContent = "Copy the address bar"; }
  });

  await supabase.from("attempts").insert({
    quiz_id: quiz.id,
    score: state.correct,
    total,
    points: state.points,
    answers: state.answers,
  });
  const { data: attempts } = await supabase.from("attempts").select("score, total, points").eq("quiz_id", quiz.id);
  const statsEl = document.getElementById("stats");
  if (attempts?.length && statsEl) {
    const avgPct = Math.round((attempts.reduce((s, a) => s + a.score / a.total, 0) / attempts.length) * 100);
    const avgPoints = Math.round(attempts.reduce((s, a) => s + a.points, 0) / attempts.length);
    statsEl.textContent =
      `${attempts.length} ${attempts.length === 1 ? "person has" : "people have"} taken this quiz. ` +
      `Average ${plain(avgPoints)} points and ${avgPct}% correct.`;
  }
}

// ---------- Live games ----------
// One screen hosts (a laptop or projector) and players join on their phones with a 4-letter code.
// Supabase Realtime pushes room, player and answer changes to everyone. Every write goes through a
// database function that checks a secret token, and answers are scored on the server.
const QUESTION_SECONDS = 30;
// Where people vote for this project at Supabase Builder Day.
const VOTE_URL = "https://supabase.com/builderday/city/toronto#ranking";
const hostKey = (roomId) => `qmn-host-${roomId}`;
const playerKey = (roomId) => `qmn-player-${roomId}`;
const joinLink = (code) => `${location.origin}${location.pathname}#/join/${code}`;
const siteLabel = () => `${location.host}${location.pathname}`.replace(/index\.html$/, "").replace(/\/$/, "");
const ordinal = (n) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
const byScore = (a, b) =>
  b.points - a.points || b.correct - a.correct || Date.parse(a.created_at) - Date.parse(b.created_at);
const PHASE_RANK = { lobby: 0, question: 1, reveal: 2, done: 3 };
const roomProgress = (r) => (r.status === "done" ? Infinity : r.current_index * 4 + PHASE_RANK[r.status]);

// Database clock minus this device's clock, so every countdown agrees.
let clockOffset = null;
async function syncClock() {
  const sent = Date.now();
  const { data } = await supabase.rpc("server_time");
  if (data) clockOffset = Date.parse(data) - (sent + Date.now()) / 2;
}
function secondsLeft(room, shownAt) {
  const elapsed =
    clockOffset !== null && room.question_started_at
      ? Date.now() + clockOffset - Date.parse(room.question_started_at)
      : Date.now() - shownAt;
  return Math.max(0, Math.min(QUESTION_SECONDS, Math.ceil(QUESTION_SECONDS - elapsed / 1000)));
}
const clock = (s) => `0:${String(s).padStart(2, "0")}`;

async function hostLive(quizId, button) {
  button.disabled = true;
  const { data, error } = await supabase.rpc("create_room", { p_quiz_id: quizId });
  if (error || !data) {
    button.disabled = false;
    const label = button.querySelector("[data-label]") || button.querySelector("span");
    if (label) label.textContent = "Try again";
    return;
  }
  localStorage.setItem(hostKey(data.room_id), data.host_token);
  location.hash = `#/host/${data.room_id}`;
}

// Pick which quiz goes on the big screen.
async function showHostPicker() {
  const here = location.hash;
  app.innerHTML = `
    <div class="picker narrow">
      <h1>Host a live game</h1>
      <p class="sub">Pick a quiz to put on the big screen. Everyone joins on their phone with a code.</p>
      <ul class="recent" id="host-list"><li class="empty">Loading quizzes…</li></ul>
      <p class="picker-foot">Want one from your own notes? <a href="#/">Upload them first</a>, then press Host live on the quiz.</p>
    </div>`;
  const { data } = await supabase
    .from("quizzes")
    .select("id, title, questions, created_at")
    .order("created_at", { ascending: false })
    .limit(20);
  if (location.hash !== here) return;
  const list = document.getElementById("host-list");
  if (!data?.length) {
    list.innerHTML = `<li class="empty">No quizzes yet. <a href="#/">Upload notes</a> to make the first one.</li>`;
    return;
  }
  list.innerHTML = data
    .map((q, i) => `
      <li style="--i:${i}">
        <button class="host-row" type="button" data-id="${q.id}">
          <span class="title">${esc(q.title)}</span>
          <span class="meta tnum">${q.questions.length} questions</span>
          <span class="host-tag">${icon("broadcast", "ph-bold")}<span data-label>Host</span></span>
        </button>
      </li>`)
    .join("");
  list.querySelectorAll(".host-row").forEach((b) => b.addEventListener("click", () => hostLive(b.dataset.id, b)));
}

// Keeps a room in sync. Realtime pushes changes as they happen; a slow poll catches anything missed.
// The room only ever moves forward, so a late poll can't flip the screen back a step.
function watchRoom(roomId, { answersBy, onChange }) {
  const state = { room: null, players: [], answers: [] };
  let events = 0;
  const setRoom = (row) => {
    if (!state.room || roomProgress(row) >= roomProgress(state.room)) state.room = row;
  };
  const refresh = async () => {
    const seen = events;
    const [room, players, answers] = await Promise.all([
      supabase.from("rooms").select("*").eq("id", roomId).maybeSingle(),
      supabase.from("room_players").select("*").eq("room_id", roomId),
      supabase.from("room_answers").select("*").eq(answersBy[0], answersBy[1]),
    ]);
    if (room.error || !room.data) return;
    setRoom(room.data);
    if (seen === events) {
      if (players.data) state.players = players.data;
      if (answers.data) state.answers = answers.data;
    }
    onChange(state);
  };
  const changed = (apply) => (payload) => {
    events++;
    apply(payload);
    if (state.room) onChange(state);
  };
  const channel = supabase
    .channel(`room:${roomId}:${crypto.randomUUID()}`)
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "rooms", filter: `id=eq.${roomId}` },
      changed(({ new: row }) => setRoom(row)))
    .on("postgres_changes", { event: "*", schema: "public", table: "room_players", filter: `room_id=eq.${roomId}` },
      changed(({ eventType, new: row, old }) => {
        const id = eventType === "DELETE" ? old?.id : row.id;
        state.players = state.players.filter((p) => p.id !== id);
        if (eventType !== "DELETE") state.players.push(row);
      }))
    .on("postgres_changes",
      { event: "INSERT", schema: "public", table: "room_answers", filter: `${answersBy[0]}=eq.${answersBy[1]}` },
      changed(({ new: row }) => {
        state.answers = state.answers.filter((a) => !(a.player_id === row.player_id && a.question_index === row.question_index));
        state.answers.push(row);
      }))
    .subscribe((status) => { if (status === "SUBSCRIBED") refresh(); });
  const poll = setInterval(refresh, 5000);
  return { state, refresh, stop: () => { clearInterval(poll); supabase.removeChannel(channel); } };
}

async function drawQr(text, id = "qr") {
  const el = document.getElementById(id);
  try {
    const { default: QRCode } = await import("https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm");
    const svg = await QRCode.toString(text, {
      type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#141414", light: "#ffffff" },
    });
    if (el?.isConnected) el.innerHTML = svg;
  } catch {
    el?.closest(".qr-wrap, .vote-card")?.remove();
  }
}

// ---------- Live: host screen ----------
async function showHost(roomId) {
  const here = location.hash;
  app.innerHTML = loadingView();
  const token = localStorage.getItem(hostKey(roomId));
  const { data: room } = await supabase.from("rooms").select("code, quiz_id").eq("id", roomId).maybeSingle();
  if (location.hash !== here) return;
  if (!room) return messageView("Game not found", "That link doesn't match a live game.", `<a class="btn" href="#/">Make a quiz</a>`);
  if (!token) {
    return messageView(
      "This game is hosted on another screen",
      "You can still play. Join with the code on the host's screen.",
      `<a class="btn" href="#/join/${room.code}">Join as a player ${icon("arrow-right", "ph-bold")}</a>`,
    );
  }
  const { data: quiz } = await supabase.from("quizzes").select("id, title, questions").eq("id", room.quiz_id).single();
  if (location.hash !== here || !quiz) return;
  syncClock();

  const total = quiz.questions.length;
  let phase = "";
  let tick = null;
  let shownAt = 0;
  let revealSent = false;
  let autoReveal = null;
  let drawnSig = "";
  const live = watchRoom(roomId, { answersBy: ["room_id", roomId], onChange: render });
  leaveView = () => { live.stop(); clearInterval(tick); clearTimeout(autoReveal); };

  const act = async (action) => {
    const { error } = await supabase.rpc("host_action", { p_room_id: roomId, p_token: token, p_action: action });
    if (!error) live.refresh();
  };
  const reveal = () => {
    if (revealSent) return;
    revealSent = true;
    act("reveal");
  };
  // Enter presses whichever button moves the game on, so a presenter can drive it from the keyboard.
  const primaryOnEnter = (id) => {
    onKey = (e) => {
      const btn = document.getElementById(id);
      if (e.key === "Enter" && btn && !btn.disabled && document.activeElement !== btn) { e.preventDefault(); btn.click(); }
    };
  };
  const sigOf = (s) => `${s.answers.length}|${s.players.map((p) => `${p.id}:${p.points}`).sort().join(",")}`;

  function render(s) {
    const key = `${s.room.status}:${s.room.current_index}`;
    if (key !== phase) {
      phase = key;
      clearInterval(tick);
      clearTimeout(autoReveal);
      autoReveal = null;
      revealSent = false;
      shownAt = Date.now();
      onKey = null;
      if (s.room.status === "lobby") lobbyView();
      else if (s.room.status === "question") questionView();
      else if (s.room.status === "reveal") revealView();
      else doneView();
      drawnSig = sigOf(s);
      window.scrollTo(0, 0);
    }
    updateParts(s);
  }

  function updateParts(s) {
    if (s.room.status === "lobby") {
      const list = document.getElementById("players");
      const shown = new Set([...list.querySelectorAll("li[data-id]")].map((li) => li.dataset.id));
      const joined = [...s.players].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
      if (joined.length) list.querySelector(".empty")?.remove();
      joined
        .filter((p) => !shown.has(p.id))
        .forEach((p) => list.insertAdjacentHTML("beforeend", `<li data-id="${p.id}">${esc(p.name)}</li>`));
      document.getElementById("player-count").textContent = s.players.length;
      document.getElementById("start").disabled = s.players.length === 0;
    } else if (s.room.status === "question") {
      const n = s.answers.filter((a) => a.question_index === s.room.current_index).length;
      document.getElementById("answered").innerHTML =
        `<strong>${n}</strong> of ${s.players.length} locked in`;
      // Everyone has locked in: reveal after a beat instead of waiting out the clock.
      if (s.players.length && n >= s.players.length && !autoReveal) autoReveal = setTimeout(reveal, 700);
    } else if (sigOf(s) !== drawnSig) {
      // A late answer or score landed after the reveal: redraw with the full picture.
      drawnSig = sigOf(s);
      if (s.room.status === "reveal") revealView({ calm: true });
      else doneView();
    }
  }

  function lobbyView() {
    app.innerHTML = `
      <div class="live host">
        <div class="live-head">
          <h1>${esc(quiz.title)}</h1>
          <span class="badge"><span class="dot" aria-hidden="true"></span>Live game</span>
        </div>
        <div class="lobby">
          <div class="join-card swap">
            <p class="join-at">Join at <strong>${esc(siteLabel())}</strong> with code</p>
            <div class="code" aria-label="Game code ${esc(room.code.split("").join(" "))}"><mark>${esc(room.code)}</mark></div>
            <div class="qr-wrap">
              <div class="qr" id="qr" aria-hidden="true"></div>
              <p class="join-hint">Or scan to join on your phone</p>
            </div>
          </div>
          <div class="players-card">
            <div class="players-head"><h2>Players</h2><span class="tnum" id="player-count">0</span></div>
            <ul class="player-chips" id="players"><li class="empty">Waiting for players to join…</li></ul>
            <button class="btn full" id="start" disabled>Start game ${icon("arrow-right", "ph-bold")}</button>
            <p class="fine tnum">${total} questions, ${QUESTION_SECONDS} seconds each</p>
          </div>
        </div>
      </div>`;
    drawQr(joinLink(room.code));
    document.getElementById("start").addEventListener("click", (e) => { e.currentTarget.disabled = true; act("start"); });
    primaryOnEnter("start");
  }

  function questionView() {
    const i = live.state.room.current_index;
    const q = quiz.questions[i];
    app.innerHTML = `
      <div class="live host">
        <div class="live-bar">
          <span class="tnum">Question ${i + 1} of ${total}</span>
          <span class="timer tnum" id="timer" aria-live="off"></span>
        </div>
        <div class="progress" aria-hidden="true"><span style="transform:scaleX(${i / total})"></span></div>
        <div class="swap">
          <p class="host-question">${esc(q.question)}</p>
          <div class="host-options">
            ${q.options.map((o, j) => `
              <div class="option"><span class="key">${LETTERS[j]}</span><span>${esc(o)}</span><span></span></div>`).join("")}
          </div>
        </div>
        <div class="host-foot">
          <p class="answered tnum" id="answered"></p>
          <button class="btn" id="reveal">Reveal answer ${icon("eye", "ph-bold")}</button>
        </div>
      </div>`;
    document.getElementById("reveal").addEventListener("click", reveal);
    primaryOnEnter("reveal");
    const timerEl = document.getElementById("timer");
    let last = null;
    const update = () => {
      const left = secondsLeft(live.state.room, shownAt);
      if (left !== last) {
        last = left;
        timerEl.textContent = clock(left);
        timerEl.classList.toggle("low", left <= 5);
      }
      if (left === 0) reveal();
    };
    tick = setInterval(update, 250);
    update();
  }

  function revealView({ calm = false } = {}) {
    const s = live.state;
    const i = s.room.current_index;
    const q = quiz.questions[i];
    const here = s.answers.filter((a) => a.question_index === i);
    const counts = q.options.map((_, j) => here.filter((a) => a.picked === j).length);
    const most = Math.max(1, ...counts);
    const right = here.filter((a) => a.is_right).length;
    const sureMisses = here.filter((a) => !a.is_right && a.bet === 3).length;
    const deltaFor = (id) => here.find((a) => a.player_id === id)?.points ?? 0;
    const ranked = [...s.players].sort(byScore);
    const last = i === total - 1;
    const roomLine = !here.length
      ? "Nobody answered this one."
      : `${right} of ${here.length} got it right.${sureMisses ? ` ${sureMisses} bet 3× and missed.` : ""}`;

    app.innerHTML = `
      <div class="live host${calm ? " calm" : ""}">
        <div class="live-bar">
          <span class="tnum">Question ${i + 1} of ${total}</span>
          <span class="badge">${icon("check-circle", "ph-fill")}Answer</span>
        </div>
        <div class="progress" aria-hidden="true"><span style="transform:scaleX(${(i + 1) / total})"></span></div>
        <div class="reveal-grid">
          <div>
            <p class="host-question">${esc(q.question)}</p>
            <div class="host-options">
              ${q.options.map((o, j) => `
                <div class="option tally${j === q.answer_index ? " correct" : ""}">
                  <span class="bar" style="--w:${counts[j] / most}" aria-hidden="true"></span>
                  <span class="key">${LETTERS[j]}</span><span>${esc(o)}</span>
                  <span class="votes tnum" aria-label="${counts[j]} picked this">${counts[j]}</span>
                </div>`).join("")}
            </div>
            <p class="room-line tnum">${roomLine}</p>
            ${sourceBlock(q, { sweep: !calm })}
          </div>
          <aside class="board">
            <h2>Leaderboard</h2>
            ${boardList(ranked.slice(0, 5), { deltaFor })}
            ${ranked.length > 5 ? `<p class="fine tnum">and ${ranked.length - 5} more</p>` : ""}
            <button class="btn full" id="next">${last ? "Final scores" : "Next question"} ${icon("arrow-right", "ph-bold")}</button>
          </aside>
        </div>
      </div>`;
    document.getElementById("next").addEventListener("click", (e) => { e.currentTarget.disabled = true; act("next"); });
    primaryOnEnter("next");
  }

  function doneView() {
    const s = live.state;
    const ranked = [...s.players].sort(byScore);
    // What the room missed: the questions the fewest people got right, ties broken by confident misses.
    const perQuestion = quiz.questions.map((q, i) => {
      const here = s.answers.filter((a) => a.question_index === i);
      return {
        q,
        n: here.length,
        right: here.filter((a) => a.is_right).length,
        sureMisses: here.filter((a) => !a.is_right && a.bet === 3).length,
      };
    });
    const missed = perQuestion
      .filter((x) => x.n > 0 && x.right < x.n)
      .sort((a, b) => a.right / a.n - b.right / b.n || b.sureMisses - a.sureMisses)
      .slice(0, 3);

    app.innerHTML = `
      <div class="live host">
        <div class="live-head">
          <h1>${esc(quiz.title)}</h1>
          <span class="badge">Final scores</span>
        </div>
        <div class="final-grid">
          <section class="board final swap">
            ${ranked.length ? boardList(ranked, { showCorrect: total }) : `<p class="fine">Nobody joined this game.</p>`}
            <div class="vote-card">
              <div class="vote-qr" id="vote-qr"></div>
              <div>
                <p class="vote-title">Liked this game?</p>
                <p class="vote-sub">Scan to vote for Quiz My Notes at Supabase Builder Day.</p>
              </div>
            </div>
          </section>
          <section class="room-missed">
            <h2>What the room missed</h2>
            ${missed.length ? `
              <div class="missed">
                ${missed.map((x) => `
                  <div class="missed-item">
                    <span class="tag tnum">${Math.round((x.right / x.n) * 100)}% of the room got this right${x.sureMisses ? `, ${x.sureMisses} bet 3× and missed` : ""}</span>
                    <p class="q">${esc(x.q.question)}</p>
                    <p class="a">${icon("check-circle", "ph-fill")}<span>${esc(x.q.options[x.q.answer_index])}</span></p>
                    ${sourceBlock(x.q)}
                  </div>`).join("")}
              </div>` : `<p class="sub">The room got every question right. Nothing to review.</p>`}
          </section>
        </div>
        <div class="actions">
          <button class="btn" id="again">${icon("arrow-counter-clockwise", "ph-bold")} <span>Host again</span></button>
          <a class="btn secondary" href="#/">${icon("plus", "ph-bold")} New notes</a>
        </div>
      </div>`;
    document.getElementById("again").addEventListener("click", (e) => hostLive(quiz.id, e.currentTarget));
    drawQr(VOTE_URL, "vote-qr");
  }

  await live.refresh();
}

function boardList(players, { deltaFor = null, showCorrect = 0 } = {}) {
  return `
    <ol class="board-list">
      ${players.map((p, r) => {
        const d = deltaFor ? deltaFor(p.id) : null;
        return `
          <li>
            <span class="rank tnum">${r + 1}</span>
            <span class="name">${esc(p.name)}${showCorrect ? `<small class="tnum">${p.correct} of ${showCorrect} right</small>` : ""}</span>
            ${d === null ? "<span></span>" : `<span class="d tnum ${d > 0 ? "good" : d < 0 ? "bad" : "zero"}">${signed(d)}</span>`}
            <span class="pts tnum">${plain(p.points)}</span>
          </li>`;
      }).join("")}
    </ol>`;
}

// ---------- Live: joining ----------
function showJoin(prefill) {
  app.innerHTML = `
    <div class="join">
      <h1>Join a game</h1>
      <p class="sub">Enter the code on the host's screen.</p>
      <form class="panel join-form" id="join-form" novalidate>
        <label class="field">
          <span>Game code</span>
          <input class="input code-input" id="code" value="${esc(prefill.toUpperCase())}" maxlength="4"
            autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="next" required>
        </label>
        <label class="field">
          <span>Your name</span>
          <input class="input" id="name" maxlength="20" autocomplete="nickname" enterkeyhint="go" required>
        </label>
        <button class="btn full" id="join-btn" type="submit">Join ${icon("arrow-right", "ph-bold")}</button>
        <div id="join-error"></div>
      </form>
    </div>`;
  const form = document.getElementById("join-form");
  const codeEl = document.getElementById("code");
  const nameEl = document.getElementById("name");
  const errorEl = document.getElementById("join-error");
  const btn = document.getElementById("join-btn");
  nameEl.value = localStorage.getItem("qmn-name") || "";
  (prefill.length === 4 ? nameEl : codeEl).focus();
  codeEl.addEventListener("input", () => { codeEl.value = codeEl.value.toUpperCase().replace(/[^A-Z]/g, ""); });

  const fail = (msg) => {
    errorEl.innerHTML = `<div class="alert" role="alert">${icon("warning-circle")}<span>${esc(msg)}</span></div>`;
    btn.disabled = false;
  };
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = codeEl.value.trim();
    const name = nameEl.value.trim();
    if (code.length !== 4) return fail("Game codes are 4 letters.");
    if (!name) return fail("Enter a name so the host can see you.");
    btn.disabled = true;
    errorEl.innerHTML = "";
    const { data, error } = await supabase.rpc("join_room", { p_code: code, p_name: name });
    if (error) {
      const m = error.message || "";
      return fail(
        m.includes("room_not_found") ? "No game has that code. Check the host's screen." :
        m.includes("room_finished") ? "That game has already finished." :
        m.includes("name_taken") ? "Someone in this game already has that name. Try another." :
        m.includes("bad_name") ? "Names can be up to 20 characters." :
        "Couldn't join. Check your connection and try again.",
      );
    }
    localStorage.setItem("qmn-name", name);
    // Per tab, so a refresh keeps you in the game and two tabs can be two players.
    sessionStorage.setItem(playerKey(data.room_id), JSON.stringify({ id: data.player_id, token: data.player_token, name }));
    location.hash = `#/play/${data.room_id}`;
  });
}

// ---------- Live: player screen ----------
async function showPlayer(roomId) {
  const here = location.hash;
  let me = null;
  try { me = JSON.parse(sessionStorage.getItem(playerKey(roomId))); } catch {}
  app.innerHTML = loadingView();
  const { data: room } = await supabase.from("rooms").select("code, quiz_id").eq("id", roomId).maybeSingle();
  if (location.hash !== here) return;
  if (!room) return messageView("Game not found", "That link doesn't match a live game.", `<a class="btn" href="#/join">Join a game</a>`);
  if (!me) return location.replace(`#/join/${room.code}`);
  const { data: quiz } = await supabase.from("quizzes").select("id, title, questions").eq("id", room.quiz_id).single();
  if (location.hash !== here || !quiz) return;
  syncClock();

  const total = quiz.questions.length;
  let phase = "";
  let tick = null;
  let shownAt = 0;
  let drawnSig = "";
  const live = watchRoom(roomId, { answersBy: ["player_id", me.id], onChange: render });
  leaveView = () => { live.stop(); clearInterval(tick); };

  const myAnswer = (i) => live.state.answers.find((a) => a.question_index === i);
  const standing = () => {
    const ranked = [...live.state.players].sort(byScore);
    const r = ranked.findIndex((p) => p.id === me.id);
    return { rank: r + 1, of: ranked.length, mine: ranked[r] || { points: 0, correct: 0 } };
  };
  const shell = (body) => `
    <div class="live player narrow">
      <div class="me-bar">
        <span class="me-name">${icon("user-circle", "ph-fill")}<span>${esc(me.name)}</span></span>
        <span class="tnum" id="my-points"></span>
      </div>
      ${body}
    </div>`;

  function render(s) {
    const key = `${s.room.status}:${s.room.current_index}`;
    if (key !== phase) {
      phase = key;
      clearInterval(tick);
      shownAt = Date.now();
      onKey = null;
      if (s.room.status === "lobby") lobbyView();
      else if (s.room.status === "question") questionView();
      else if (s.room.status === "reveal") revealView();
      else doneView();
      drawnSig = `${s.answers.length}`;
      window.scrollTo(0, 0);
    } else if ((s.room.status === "reveal" || s.room.status === "done") && `${s.answers.length}` !== drawnSig) {
      drawnSig = `${s.answers.length}`;
      if (s.room.status === "reveal") revealView({ calm: true });
      else doneView();
    }
    const { rank, of, mine } = standing();
    // While a question is open, leave its points out: a jump in your score would give the answer away.
    const pending = s.room.status === "question" ? (myAnswer(s.room.current_index)?.points ?? 0) : 0;
    const pts = document.getElementById("my-points");
    if (pts) pts.textContent = `${plain(mine.points - pending)} pts`;
    const standingEl = document.getElementById("standing");
    if (standingEl && rank) standingEl.textContent = `You're ${ordinal(rank)} of ${of} with ${plain(mine.points)} points.`;
    const lobbyCount = document.getElementById("lobby-count");
    if (lobbyCount) lobbyCount.textContent = `${of} ${of === 1 ? "player has" : "players have"} joined`;
  }

  function lobbyView() {
    app.innerHTML = shell(`
      <div class="wait-card swap">
        <span class="icon-tile">${icon("check", "ph-bold")}</span>
        <h1>You're in</h1>
        <p class="sub">Watch the host's screen. The game starts soon.</p>
        <p class="fine tnum" id="lobby-count"></p>
      </div>`);
  }

  function questionView() {
    const i = live.state.room.current_index;
    const q = quiz.questions[i];
    app.innerHTML = shell(`
      <div class="live-bar">
        <span class="tnum">Question ${i + 1} of ${total}</span>
        <span class="timer tnum" id="timer" aria-live="off"></span>
      </div>
      <div class="qcard swap">
        <p class="question">${esc(q.question)}</p>
        <div class="options" role="group" aria-label="Answers">
          ${q.options.map((o, j) => `
            <button class="option" data-i="${j}" aria-pressed="false"><span class="key">${LETTERS[j]}</span><span>${esc(o)}</span><span></span></button>`).join("")}
        </div>
        <div class="bet">
          <div class="bet-head"><p class="bet-label" id="bet-label">Pick an answer, then bet on it</p></div>
          <div class="bet-buttons" role="group" aria-labelledby="bet-label">
            ${BETS.map((b) => `
              <button class="bet-btn" data-bet="${b.value}" disabled><span class="mult">${b.value}×</span><span class="desc">${b.label}</span></button>`).join("")}
          </div>
        </div>
        <div id="status" role="status"></div>
      </div>`);

    const options = [...app.querySelectorAll(".option")];
    const bets = [...app.querySelectorAll(".bet-btn")];
    const label = document.getElementById("bet-label");
    const status = document.getElementById("status");
    let selected = null;
    let closed = false;

    const freeze = () => {
      closed = true;
      options.forEach((b) => (b.disabled = true));
      bets.forEach((b) => (b.disabled = true));
    };
    const showLocked = (picked, bet) => {
      freeze();
      options.forEach((b, j) => {
        b.classList.toggle("selected", j === picked);
        b.classList.toggle("dim", j !== picked);
      });
      bets.forEach((b) => b.classList.toggle("chosen", Number(b.dataset.bet) === bet));
      label.textContent = `You bet ${bet}×`;
      status.innerHTML = `<div class="locked">${icon("lock-simple", "ph-fill")}<span>Locked in. The answer shows on the host's screen.</span></div>`;
    };
    const timeUp = () => {
      freeze();
      status.innerHTML = `<div class="locked">${icon("timer", "ph-fill")}<span>Time's up for this one. Watch the host's screen.</span></div>`;
    };
    const select = (j) => {
      if (closed) return;
      selected = j;
      options.forEach((b, k) => {
        b.classList.toggle("selected", k === j);
        b.setAttribute("aria-pressed", String(k === j));
      });
      bets.forEach((b) => (b.disabled = false));
      label.textContent = "How sure are you?";
    };
    const lockIn = async (bet) => {
      if (closed || selected === null) return;
      freeze();
      const picked = selected;
      const { error } = await supabase.rpc("submit_answer", {
        p_player_id: me.id, p_token: me.token, p_question_index: i, p_picked: picked, p_bet: bet,
      });
      if (!error) {
        // Keep it locally too, so the reveal is right even before Realtime echoes it back.
        const right = picked === q.answer_index;
        live.state.answers = live.state.answers.filter((a) => a.question_index !== i);
        live.state.answers.push({ player_id: me.id, question_index: i, picked, bet, is_right: right, points: pointsFor(right, bet) });
        showLocked(picked, bet);
      } else if ((error.message || "").includes("question_closed")) {
        timeUp();
      } else {
        closed = false;
        options.forEach((b) => (b.disabled = false));
        bets.forEach((b) => (b.disabled = false));
        status.innerHTML = `<div class="alert" role="alert">${icon("warning-circle")}<span>Your answer didn't send. Tap your bet again.</span></div>`;
      }
    };

    options.forEach((b) => b.addEventListener("click", () => select(Number(b.dataset.i))));
    bets.forEach((b) => b.addEventListener("click", () => lockIn(Number(b.dataset.bet))));
    onKey = (e) => {
      const letter = ["a", "b", "c", "d"].indexOf(e.key.toLowerCase());
      if (letter >= 0 && letter < q.options.length) return select(letter);
      const bet = ["1", "2", "3"].indexOf(e.key);
      if (bet >= 0) lockIn(bet + 1);
    };

    const mine = myAnswer(i);
    if (mine) showLocked(mine.picked, mine.bet);

    const timerEl = document.getElementById("timer");
    let last = null;
    const update = () => {
      const left = secondsLeft(live.state.room, shownAt);
      if (left !== last) {
        last = left;
        timerEl.textContent = clock(left);
        timerEl.classList.toggle("low", left <= 5);
      }
      if (left === 0 && !closed) timeUp();
    };
    tick = setInterval(update, 250);
    update();
  }

  function revealView({ calm = false } = {}) {
    const i = live.state.room.current_index;
    const q = quiz.questions[i];
    const mine = myAnswer(i);
    app.innerHTML = shell(`
      <div class="live-bar">
        <span class="tnum">Question ${i + 1} of ${total}</span>
        <span class="badge">${icon("check-circle", "ph-fill")}Answer</span>
      </div>
      <div class="qcard${calm ? "" : " swap"}">
        <p class="question">${esc(q.question)}</p>
        <div class="options">
          ${q.options.map((o, j) => {
            const isAnswer = j === q.answer_index;
            const isMine = mine && j === mine.picked;
            const cls = isAnswer ? "correct" : isMine ? "wrong" : "dim";
            const mark = isAnswer
              ? `<i class="state ph-fill ph-check-circle" aria-label="Correct answer"></i>`
              : isMine ? `<i class="state ph-fill ph-x-circle" aria-label="Your answer"></i>` : "<span></span>";
            return `<div class="option ${cls}"><span class="key">${LETTERS[j]}</span><span>${esc(o)}</span>${mark}</div>`;
          }).join("")}
        </div>
        <div class="reveal${calm ? " instant" : ""}">
          ${mine ? verdictRow(mine.is_right, mine.bet) : `
            <div class="verdict none">${icon("timer", "ph-fill")}<span>No answer this time</span><span class="delta tnum">0</span></div>`}
          <p class="explanation">${esc(q.explanation)}</p>
          ${sourceBlock(q, { sweep: !calm })}
        </div>
      </div>
      <p class="standing tnum" id="standing"></p>`);
  }

  function doneView() {
    const { rank, of, mine } = standing();
    const answers = live.state.answers;
    const missed = quiz.questions
      .map((q, i) => ({ q, a: answers.find((x) => x.question_index === i) }))
      .filter((m) => !m.a || !m.a.is_right)
      .sort((x, y) => (y.a?.bet ?? 0) - (x.a?.bet ?? 0));
    app.innerHTML = shell(`
      <div class="score-card swap">
        <p class="score-sub">You finished</p>
        <div class="score-big tnum">${rank ? ordinal(rank) : "–"}</div>
        <p class="score-sub tnum">of ${of} ${of === 1 ? "player" : "players"}, with ${plain(mine.points)} points and ${mine.correct} of ${total} right</p>
      </div>
      <a class="btn vote-btn" href="${VOTE_URL}" target="_blank" rel="noopener">${icon("heart", "ph-fill")} Liked it? Vote for Quiz My Notes</a>
      ${missed.length ? `
        <section class="section" style="margin-top:32px">
          <h2>What you missed</h2>
          <div class="missed">
            ${missed.map(({ q, a }) => `
              <div class="missed-item">
                <span class="tag tnum">${a ? `You bet ${a.bet}×, ${signed(a.points)}` : "No answer"}</span>
                <p class="q">${esc(q.question)}</p>
                <p class="a">${icon("check-circle", "ph-fill")}<span>${esc(q.options[q.answer_index])}</span></p>
                ${sourceBlock(q)}
              </div>`).join("")}
          </div>
        </section>` : ""}
      <div class="actions">
        <a class="btn" href="#/join">${icon("users-three", "ph-bold")} Join another game</a>
        <a class="btn secondary" href="#/">${icon("plus", "ph-bold")} Make your own quiz</a>
      </div>`);
  }

  await live.refresh();
}

route();
