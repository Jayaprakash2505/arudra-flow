"use strict";
const APP_VERSION = "2.0";

// ======================= CORE (pure calculations) =======================
const LENGTH_TO_M = { inch: 0.0254, mm: 0.001, cm: 0.01, m: 1 };
const FLOW_TO_M3S = {
  m3h: 1 / 3600,
  Lmin: 0.001 / 60,
  Ls: 0.001,
  m3s: 1,
  gpm: 0.003785411784 / 60
};
const FLOW_LABEL = { m3h: "m³/hr", Lmin: "L/min", Ls: "L/s", m3s: "m³/s", gpm: "US gal/min" };
const M_TO_FT = 1 / 0.3048;

// Nothing is rounded here. Rounding happens only in fmt() for display.
function calcVelocity(dM, qM3s, pi) {
  const area = pi * dM * dM / 4;
  return { dM, area, q: qM3s, v: qM3s / area };
}
function calcDiameter(qM3s, v, pi) {
  const area = qM3s / v;
  return { dM: Math.sqrt(4 * area / pi), area, q: qM3s, v };
}
function calcFlow(dM, v, pi) {
  const area = pi * dM * dM / 4;
  return { dM, area, q: v * area, v };
}
function fmt(x, dec) {
  if (!Number.isFinite(x)) return "–";
  const a = Math.abs(x);
  if (a === 0 || a >= 1) return x.toFixed(dec);
  const extra = Math.max(0, -Math.floor(Math.log10(a)) - 1); // keep useful digits for small numbers
  return x.toFixed(Math.min(dec + extra, 12));
}
function statusFor(v, lim) {
  if (v <= lim) return { cls: "ok", text: "Within guideline (≤ " + lim + " m/s)" };
  if (v <= lim * 1.5) return { cls: "warn", text: "Above guideline of " + lim + " m/s – consider a larger pipe" };
  return { cls: "bad", text: "Too high vs " + lim + " m/s – use a bigger pipe or lower flow" };
}

// ======================= UI =======================
const $ = id => document.getElementById(id);
const store = {
  get(k, fb) { try { const v = localStorage.getItem(k); return v === null ? fb : JSON.parse(v); } catch (e) { return fb; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage may be blocked */ } }
};
const HINTS = {
  velocity: "Find the fluid velocity inside a pipe from its diameter and the pump flow.",
  size: "Find the pipe inside diameter needed to carry a flow at a target velocity.",
  flow: "Find the flow a pipe carries at a given velocity."
};
const NEEDS = { velocity: ["diameter", "flow"], size: ["flow", "velocity"], flow: ["diameter", "velocity"] };
const PERSIST = ["diameterUnit", "flowUnit", "guideline", "customLimit", "decimals"];

let mode = store.get("mode", "velocity");
let current = null; // last successful result

function readNum(id) {
  const raw = $(id).value.trim();
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : NaN;
}
function getLimit() {
  if ($("guideline").value === "custom") {
    const c = Number($("customLimit").value);
    return c > 0 ? c : 3;
  }
  return Number($("guideline").value);
}
function showToast(text) {
  const t = $("toast");
  t.textContent = text; t.hidden = false;
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => { t.hidden = true; }, 1800);
}

function compute() {
  const pi = $("pi314").checked ? 3.14 : Math.PI;
  const dec = parseInt($("decimals").value, 10);
  const lim = getLimit();
  const ids = NEEDS[mode];
  const val = {};
  let missing = false;
  for (const id of ids) {
    const n = readNum(id);
    if (n === null) { missing = true; continue; }
    if (!(n > 0)) return { error: "Values must be numbers greater than zero." };
    val[id] = n;
  }
  if (missing) return null;

  const dM = val.diameter !== undefined ? val.diameter * LENGTH_TO_M[$("diameterUnit").value] : null;
  const qIn = val.flow !== undefined ? val.flow * FLOW_TO_M3S[$("flowUnit").value] : null;
  const piTxt = pi === 3.14 ? "3.14" : "3.141592653589793 (exact)";
  const dLine = val.diameter !== undefined ? val.diameter + " " + $("diameterUnit").value : "";
  const fLine = val.flow !== undefined ? val.flow + " " + FLOW_LABEL[$("flowUnit").value] : "";
  let r, out;

  if (mode === "velocity") {
    r = calcVelocity(dM, qIn, pi);
    out = {
      label: "Velocity",
      main: fmt(r.v, dec) + " m/s",
      rows: [["Velocity", fmt(r.v * M_TO_FT, dec) + " ft/s"], ["Flow area", fmt(r.area, dec) + " m²"]],
      inputs: "Pipe ID: " + dLine + " | Flow: " + fLine,
      steps: "π = " + piTxt + "\nd = " + dLine + " = " + r.dM + " m\nA = π d² / 4 = " + r.area + " m²\nQ = " + fLine + " = " + r.q + " m³/s\nv = Q / A = " + r.v + " m/s",
      note: ""
    };
  } else if (mode === "size") {
    r = calcDiameter(qIn, val.velocity, pi);
    out = {
      label: "Required pipe inside diameter",
      main: fmt(r.dM * 1000, dec) + " mm",
      rows: [["Inch", fmt(r.dM / 0.0254, dec) + " in"], ["Metre", fmt(r.dM, dec) + " m"], ["Flow area", fmt(r.area, dec) + " m²"]],
      inputs: "Flow: " + fLine + " | Target velocity: " + val.velocity + " m/s",
      steps: "π = " + piTxt + "\nQ = " + fLine + " = " + r.q + " m³/s\nv = " + r.v + " m/s\nA = Q / v = " + r.area + " m²\nd = √(4A / π) = " + r.dM + " m",
      note: "Choose a standard pipe whose actual inside diameter is equal to or larger than this value."
    };
  } else {
    r = calcFlow(dM, val.velocity, pi);
    const rows = Object.keys(FLOW_TO_M3S).filter(k => k !== "m3h").map(k => [FLOW_LABEL[k], fmt(r.q / FLOW_TO_M3S[k], dec)]);
    out = {
      label: "Flow rate",
      main: fmt(r.q / FLOW_TO_M3S.m3h, dec) + " m³/hr",
      rows,
      inputs: "Pipe ID: " + dLine + " | Velocity: " + val.velocity + " m/s",
      steps: "π = " + piTxt + "\nd = " + dLine + " = " + r.dM + " m\nA = π d² / 4 = " + r.area + " m²\nv = " + r.v + " m/s\nQ = A × v = " + r.q + " m³/s = " + (r.q / FLOW_TO_M3S.m3h) + " m³/hr",
      note: ""
    };
  }
  out.status = statusFor(r.v, lim);
  out.text = "Arudra Flow & Velocity Calculator\n" + out.inputs + "\n" + out.label + ": " + out.main;
  return out;
}

function update() {
  const res = compute();
  const msg = $("msg"), card = $("resultCard");
  current = null;
  if (res === null) { msg.hidden = true; card.hidden = true; return; }
  if (res.error) { msg.textContent = res.error; msg.hidden = false; card.hidden = true; return; }
  msg.hidden = true;
  current = res;
  $("resLabel").textContent = res.label;
  $("resMain").textContent = res.main;
  const st = $("status");
  st.className = "status " + res.status.cls;
  st.textContent = res.status.text;
  const dl = $("resRows");
  dl.replaceChildren();
  for (const [k, v] of res.rows) {
    const row = document.createElement("div");
    const dt = document.createElement("dt"); dt.textContent = k;
    const dd = document.createElement("dd"); dd.textContent = v;
    row.append(dt, dd); dl.append(row);
  }
  $("steps").textContent = res.steps;
  $("resNote").textContent = res.note;
  $("resNote").hidden = !res.note;
  card.hidden = false;
}

function setMode(m) {
  mode = m;
  store.set("mode", m);
  document.querySelectorAll(".tab").forEach(t => t.setAttribute("aria-selected", String(t.dataset.mode === m)));
  document.querySelectorAll("[data-modes]").forEach(f => { f.hidden = !f.dataset.modes.split(" ").includes(m); });
  $("modeHint").textContent = HINTS[m];
  update();
}

// ---- history ----
function renderHistory() {
  const list = store.get("history", []);
  const ul = $("history");
  ul.replaceChildren();
  for (const h of list) {
    const li = document.createElement("li");
    const when = document.createElement("span"); when.className = "when"; when.textContent = h.when;
    li.append(when, document.createTextNode(h.text.split("\n").slice(1).join("\n")));
    ul.append(li);
  }
  $("historyEmpty").hidden = list.length > 0;
  $("clearHistory").hidden = list.length === 0;
}
function saveCurrent() {
  if (!current) return;
  const list = store.get("history", []);
  list.unshift({ when: new Date().toLocaleString(), text: current.text });
  store.set("history", list.slice(0, 20));
  renderHistory();
  showToast("Saved");
}
async function copyCurrent() {
  if (!current) return;
  try {
    await navigator.clipboard.writeText(current.text);
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = current.text; document.body.append(ta); ta.select();
    try { document.execCommand("copy"); } catch (e2) { /* ignore */ }
    ta.remove();
  }
  showToast("Copied");
}

function applyWorking() {
  document.querySelector(".working").hidden = !$("showWorking").checked;
}

// ---- wiring ----
function init() {
  $("ver").textContent = APP_VERSION;
  for (const id of PERSIST) {
    const saved = store.get("f_" + id, null);
    if (saved !== null) $(id).value = saved;
  }
  $("pi314").checked = store.get("f_pi314", false);
  $("showWorking").checked = store.get("f_showWorking", false); // hidden by default
  applyWorking();
  $("customRow").hidden = $("guideline").value !== "custom";

  document.querySelectorAll(".tab").forEach(t => t.addEventListener("click", () => setMode(t.dataset.mode)));
  document.querySelectorAll("input, select").forEach(el => el.addEventListener("input", () => {
    if (PERSIST.includes(el.id)) store.set("f_" + el.id, el.value);
    if (el.id === "pi314") store.set("f_pi314", el.checked);
    if (el.id === "showWorking") { store.set("f_showWorking", el.checked); applyWorking(); }
    if (el.id === "guideline") $("customRow").hidden = el.value !== "custom";
    update();
  }));
  document.querySelectorAll(".chip").forEach(c => c.addEventListener("click", () => {
    $("velocity").value = c.dataset.v; update();
  }));
  $("resetBtn").addEventListener("click", () => {
    ["diameter", "flow", "velocity"].forEach(id => { $(id).value = ""; });
    update();
  });
  $("copyBtn").addEventListener("click", copyCurrent);
  $("saveBtn").addEventListener("click", saveCurrent);
  $("clearHistory").addEventListener("click", () => { store.set("history", []); renderHistory(); });
  if (navigator.share) {
    $("shareBtn").hidden = false;
    $("shareBtn").addEventListener("click", () => {
      if (current) navigator.share({ text: current.text }).catch(() => {});
    });
  }

  let deferred = null;
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferred = e; $("installBtn").hidden = false; });
  $("installBtn").addEventListener("click", async () => {
    if (!deferred) return;
    deferred.prompt();
    await deferred.userChoice;
    deferred = null; $("installBtn").hidden = true;
  });
  window.addEventListener("appinstalled", () => { $("installBtn").hidden = true; });

  renderHistory();
  setMode(mode);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}
if (typeof document !== "undefined" && document.getElementById("calcRoot") === null && typeof window !== "undefined") init();
