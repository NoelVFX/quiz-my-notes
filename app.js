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
function route() {
  onKey = null;
  const match = location.hash.match(/^#\/q\/([0-9a-f-]{36})$/);
  if (match) showQuiz(match[1]);
  else showHome();
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);
route();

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
        <span class="count tnum"><span id="count"></span> · <span id="points"></span></span>
      </div>
      <div class="progress" aria-hidden="true"><span id="bar"></span></div>
      <div id="stage"></div>
    </div>`;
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
        <button class="btn secondary" id="share">${icon("link", "ph-bold")} <span>Copy link</span></button>
        <a class="btn secondary" href="#/">${icon("plus", "ph-bold")} New notes</a>
      </div>
      <p class="stats tnum" id="stats"></p>
    </div>`;

  window.scrollTo(0, 0);
  document.getElementById("retake").addEventListener("click", () => startQuiz(quiz));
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
