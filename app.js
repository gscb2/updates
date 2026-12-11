{
const CFG = window.HUB_UPDATES || {};
// The same code runs two pages: the feed at the site root, and the updates page at /updates/ where updates are added and edited.
const MODE = window.HUB_MODE === "feed" ? "feed" : "updates";
const FEED_URL = location.origin + "/";
const UPDATES_URL = location.origin + "/updates/";
const $ = id => document.getElementById(id);
// Shared bar linking the three hub pages. The calendar page has the same bar, in the same order.
(() => {
  const w = document.querySelector("main.wrap"); if (!w || document.querySelector(".hubnav")) return;
  const n = document.createElement("nav"); n.className = "hubnav"; n.setAttribute("aria-label", "Hub pages");
  n.innerHTML = [["Feed", "/", "feed"], ["Updates", "/updates/", "updates"], ["Calendar", "/calendar/", "calendar"]]
    .map(([t, h, k]) => `<a href="${h}"${k === MODE ? ' aria-current="page"' : ""}>${t}</a>`).join("");
  w.prepend(n);
})();
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const pad = n => String(n).padStart(2, "0");
const MON = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const MONS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const todayIST = () => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).map(x=>[x.type,x.value])); return `${p.year}-${p.month}-${p.day}`; };
const nfmt = n => n == null || n === "" ? "" : Number(n).toLocaleString("en-IN");
const sz = b => b >= 1048576 ? (b/1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b/1024)) + " KB";
const ERR = {
  signin: "Your sign-in has run out. Please sign in again.",
  not_member: "That Google account isn't on the hub member list yet.",
  not_set_up: "The page isn't switched on yet. A hub lead needs to finish its setup.",
  fields: "Please fill in the project, date, type and headline.",
  numbers: "People reached and volunteer hours need to be plain numbers.",
  links: "Each link should start with https:// (one per line).",
  too_big: "That file is over 10 MB.",
  too_many: "An update can have up to 5 files.",
  bad_file: "That file couldn't be read.",
  not_yours: "Only the person who added this update, or a hub lead, can change it.",
  gone: "That update or file isn't there any more. Refresh the page.",
  server: "Something went wrong on the hub's side. Please try again in a minute.",
  network: "Couldn't reach the hub. Check your connection and try again.",
  empty_comment: "Write something before you post.",
  empty_announcement: "Write the announcement before you post it.",
  leads_only: "Only hub leads can post announcements.",
};
// Hub announcements show on the feed only. They have no project or numbers, so they never count in the totals.
const isAnn = u => u.kind === "announcement";

let token = sessionStorage.getItem("hubToken") || "";
let ME = null, ALL = [], openId = null, VIEW = MODE === "feed" ? "feed" : "month", FOCUS = null;
const linkId = () => (location.hash.match(/^#u=([\w-]{1,20})$/) || [])[1] || null;
// Share links open on the feed. An old link to /updates/#u=... is sent there too.
if (MODE === "updates" && linkId()) location.replace(FEED_URL + location.hash);
FOCUS = MODE === "feed" ? linkId() : null;
// On the updates page, #add opens the form and #edit=ID opens that update, as the feed's buttons ask.
const ASK = MODE === "updates" ? ((location.hash.match(/^#(add|edit=[\w-]{1,20})$/) || [])[1] || null) : null;
if (ASK) history.replaceState(null, "", location.pathname);
const sel = { p: new Set(), t: new Set() };
// The feed shows this many posts at first and adds as many again with each press of Show more.
const PAGE = Number(sessionStorage.getItem("hubPage")) || 20;   // hubPage in session storage sets a smaller page, for testing
let shown = PAGE;

async function api(action, data = {}) {
  let res;
  try {
    res = await fetch(CFG.apiUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ ...data, action, token }) });
  } catch (e) { return { ok: false, error: "network" }; }
  let out;
  try { out = await res.json(); } catch (e) { return { ok: false, error: "server" }; }
  if (!out.ok && (out.error === "signin" || out.error === "not_member")) signedOut(out);
  return out;
}

// ---------- sign-in
// What the page last got from the hub, kept for this browser tab only, so moving between the feed
// and the updates page shows everything at once while a fresh copy loads quietly behind it.
const CACHE = "hubCache";
function saveCache() {
  try { sessionStorage.setItem(CACHE, JSON.stringify({ t: token.slice(-24), me: ME, updates: ALL })); } catch (e) { /* too big for the tab's storage: skip */ }
}
function readCache() {
  try { const c = JSON.parse(sessionStorage.getItem(CACHE) || "null"); return c && c.t === token.slice(-24) && c.me ? c : null; } catch (e) { return null; }
}

function signedOut(r) {
  token = ""; sessionStorage.removeItem("hubToken"); sessionStorage.removeItem(CACHE); ME = null;
  $("app").hidden = true; $("gate").hidden = false; closeLayer();
  if (r && r.error === "not_member") {
    $("gatemsg").textContent = `${r.email || "That account"} isn't on the hub member list yet.`;
    $("gatesmall").textContent = "Ask a hub lead to add this email, then sign in again. Or sign in with another Google account.";
  } else if (r && r.error === "signin") {
    $("gatemsg").textContent = ERR.signin;
    $("gatesmall").textContent = "";
    try { google.accounts.id.prompt(); } catch (e) {}
  }
}

async function onCredential(resp) {
  token = resp.credential; sessionStorage.setItem("hubToken", token);
  await start();
}

// The name in Google's sign-in, read on this page only to greet you while the hub checks the list.
function tokenName() {
  try {
    const p = JSON.parse(decodeURIComponent(escape(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")))));
    return p.name || p.email || "";
  } catch (e) { return ""; }
}

async function start() {
  // Show the page straight away; the hub's check and the updates arrive in one call.
  const guess = tokenName();
  $("gate").hidden = true; $("app").hidden = false;
  const cached = readCache();
  if (cached) {
    ME = cached.me; ALL = cached.updates || [];
    $("whoami").textContent = ME.name || ME.email;
    render(); afterStart();
  } else {
    $("whoami").textContent = guess || "Signing in...";
    $("list").innerHTML = '<p class="empty">Checking the member list and loading updates...</p>';
  }
  let r = await api("start");
  if (!r.ok && r.error === "bad_request") {            // older script version without "start"
    const me = await api("me");
    r = me.ok ? Object.assign(me, { updates: (await api("list")).updates || [] }) : me;
  }
  if (!r.ok) {
    if (cached && (r.error === "network" || r.error === "server")) return;   // keep showing the saved copy
    if (r.error !== "signin" && r.error !== "not_member") {
      $("app").hidden = true; $("gate").hidden = false;
      $("gatesmall").textContent = ERR[r.error] || ERR.server;
    }
    return;
  }
  const updates = r.updates || [];
  delete r.updates;
  const same = cached && JSON.stringify(cached.updates) === JSON.stringify(updates) && JSON.stringify(cached.me) === JSON.stringify(r);
  ME = r; ALL = updates; saveCache();
  $("whoami").textContent = r.name || r.email;
  if (cached) { if (!same) quietRender(); addAnnBtn(); return; }
  render(); afterStart();
}

function addAnnBtn() {
  if (MODE === "feed" && ME && ME.role === "Lead" && !$("annbtn")) {
    const b = document.createElement("button"); b.className = "btn"; b.id = "annbtn"; b.textContent = "+ Announcement";
    b.onclick = () => openAnn(null); $("addbtn").after(b);
  }
}

// Runs once the page has something to show: opens a form the link asked for, and points to a just-added post.
function afterStart() {
  addAnnBtn();
  if (ASK === "add") openForm(null);
  else if (ASK && ASK.startsWith("edit=")) { const u = ALL.find(x => x.id === ASK.slice(5)); if (u && u.canEdit) openForm(u); }
  const fresh = MODE === "feed" && sessionStorage.getItem("hubNew");
  if (fresh) {
    sessionStorage.removeItem("hubNew");
    const el = $("p-" + fresh);
    if (el) { el.classList.add("focus"); el.scrollIntoView({ behavior: "smooth", block: "center" }); setTimeout(() => el.classList.remove("focus"), 4000); }
  }
}

// Gets the latest updates without clearing the page, then redraws only if something changed.
async function load() {
  const r = await api("list");
  if (!r.ok) { if (!ALL.length) $("list").innerHTML = `<p class="empty">${esc(ERR[r.error] || ERR.server)}</p>`; return; }
  const changed = JSON.stringify(r.updates) !== JSON.stringify(ALL);
  ALL = r.updates; saveCache();
  if (changed) quietRender();
}

// Redraws the list but keeps half-written comments and the scroll position.
function quietRender() {
  const drafts = {};
  document.querySelectorAll("[data-cform] textarea").forEach(t => { if (t.value) drafts[t.closest("[data-cform]").dataset.cform] = t.value; });
  const y = window.scrollY;
  render();
  Object.entries(drafts).forEach(([id, v]) => { const t = document.querySelector(`[data-cform="${CSS.escape(id)}"] textarea`); if (t) t.value = v; });
  window.scrollTo(0, y);
}

function initGoogle() {
  if (!CFG.clientId || !CFG.apiUrl) { $("gatemsg").textContent = ERR.not_set_up; return; }
  if (!window.google || !google.accounts) { setTimeout(initGoogle, 200); return; }
  google.accounts.id.initialize({ client_id: CFG.clientId, callback: onCredential, auto_select: true, cancel_on_tap_outside: true, use_fedcm_for_prompt: true });
  google.accounts.id.renderButton($("gbtn"), { theme: "outline", size: "large", text: "signin_with", shape: "rectangular" });
  if (token) start(); else google.accounts.id.prompt();
}
$("signout").onclick = () => { try { google.accounts.id.disableAutoSelect(); } catch (e) {} signedOut(); $("gatemsg").textContent = "You're signed out."; $("gatesmall").textContent = ""; };

// ---------- list
const matches = u => {
  if (sel.p.size && !sel.p.has(u.project)) return false;
  if (sel.t.size && !sel.t.has(u.type)) return false;
  const q = $("q").value.trim().toLowerCase();
  if (q && ![u.headline, u.text, u.project, u.name, u.type].join(" ").toLowerCase().includes(q)) return false;
  return true;
};

function renderFilters() {
  const ups = ALL.filter(u => !isAnn(u));
  const count = (k, v) => ups.filter(u => u[k] === v).length;
  const chip = (set, v, k) => `<button class="fchip" data-set="${set}" data-v="${esc(v)}" aria-pressed="${sel[set].has(v)}">${esc(v)}<small>${count(k, v)}</small></button>`;
  const projects = [...new Set(ups.map(u => u.project))].sort();
  const types = [...new Set(ups.map(u => u.type))].sort();
  $("fpanel").innerHTML = `<h4>Project</h4><div class="chips">${projects.map(p => chip("p", p, "project")).join("") || "None yet"}</div>
    <h4>Type</h4><div class="chips">${types.map(t => chip("t", t, "type")).join("") || "None yet"}</div>`;
  const n = sel.p.size + sel.t.size; $("fcount").textContent = n ? `(${n})` : "";
}

function render() {
  renderFilters();
  $("vfeed").setAttribute("aria-pressed", MODE === "feed"); $("vmonth").setAttribute("aria-pressed", MODE === "updates");
  const focused = FOCUS && ALL.find(u => u.id === FOCUS);
  $("focusbar").innerHTML = FOCUS ? `<div class="focusbar"><span>${focused ? "Showing one shared update." : "That shared update isn't here any more."}</span><button class="linkbtn" id="showall">Show all updates</button></div>` : "";
  if (FOCUS) $("showall").onclick = () => { FOCUS = null; shown = PAGE; history.replaceState(null, "", location.pathname); render(); };
  const list = FOCUS ? (focused ? [focused] : []) : ALL.filter(u => (MODE === "feed" || !isAnn(u)) && matches(u));
  const ups = list.filter(u => !isAnn(u));
  const sum = k => ups.reduce((a, u) => a + (Number(u[k]) || 0), 0);
  $("stats").innerHTML = [[ups.length, ups.length === 1 ? "Update" : "Updates"], [new Set(ups.map(u => u.project)).size, "Projects"],
    [nfmt(sum("reached")), "People reached"], [nfmt(sum("hours")), "Volunteer hours"]].map(([b, s]) => `<div><b>${esc(b)}</b><span>${s}</span></div>`).join("");
  if (!list.length) { $("list").innerHTML = FOCUS ? "" : `<p class="empty">${ALL.some(u => !isAnn(u)) ? "No updates match. Try clearing the filters." : "No updates yet. Be the first: press + Add an update."}</p>`; return; }
  if (MODE === "feed") {
    const feed = list.slice().sort((a, b) => (b.submitted || b.date).localeCompare(a.submitted || a.date));
    const n = FOCUS ? feed.length : Math.min(shown, feed.length);
    $("list").innerHTML = feed.slice(0, n).map(post).join("") + moreBtn(feed.length - n);
    if ($("more")) $("more").onclick = () => {
      const from = shown; shown += PAGE;
      const add = feed.slice(from, shown), box = document.createElement("div");
      box.innerHTML = add.map(post).join("");
      const btn = $("more"), added = [...box.children];
      added.forEach(el => { btn.before(el); watchPics(el); });
      if (feed.length > shown) btn.textContent = moreText(feed.length - shown); else btn.remove();
    };
    watchPics();
    if (FOCUS) $("p-" + FOCUS)?.scrollIntoView({ block: "start" });
    return;
  }
  let html = "", month = "";
  for (const u of list) {
    const m = u.date.slice(0, 7);
    if (m !== month) { month = m; html += `<div class="monh">${MON[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}</div>`; }
    html += card(u);
  }
  $("list").innerHTML = html;
  if (openId) loadThumbs(openId);
}

const moreText = left => `Show more (${left} older post${left === 1 ? "" : "s"})`;
const moreBtn = left => left > 0 ? `<button class="more" id="more">${moreText(left)}</button>` : "";

function card(u) {
  const open = u.id === openId;
  const d = u.date.split("-");
  const tags = [`<span class="tag t-proj">${esc(u.project)}</span>`, `<span class="tag t-type">${esc(u.type)}</span>`];
  if (u.reached) tags.push(`<span class="tag t-num">${nfmt(u.reached)} reached</span>`);
  if (u.hours) tags.push(`<span class="tag t-num">${nfmt(u.hours)} hrs</span>`);
  if (u.files.length) tags.push(`<span class="tag t-file">${u.files.length} file${u.files.length > 1 ? "s" : ""}</span>`);
  let body = "";
  if (open) {
    const links = u.links.map(l => /^https?:\/\//i.test(l) ? `<li><a href="${esc(l)}" target="_blank" rel="noopener noreferrer">${esc(l)}</a></li>` : "").join("");
    const files = u.files.map(f => /^image\//.test(f.mime)
      ? `<button class="thumb img" data-file="${esc(f.id)}" data-up="${esc(u.id)}" title="${esc(f.name)}"><span>${esc(f.name)}</span></button>`
      : `<button class="fileb" data-file="${esc(f.id)}" data-up="${esc(u.id)}">${esc(f.name)} <small>${sz(f.size)}</small></button>`).join("");
    body = `<div class="ubody">
      ${u.canEdit ? `<div class="ownrow">${menu(u)}</div>` : ""}
      ${u.text ? `<p class="txt">${esc(u.text)}</p>` : ""}
      ${links ? `<h3>Links</h3><ul>${links}</ul>` : ""}
      ${files ? `<h3>Photos and files</h3><div class="thumbs">${files}</div>` : ""}
      ${social(u)}
    </div>`;
  }
  return `<article class="up${open ? " open" : ""}" id="u-${esc(u.id)}">
    <div class="uph" data-toggle="${esc(u.id)}">
      <div class="ud">${Number(d[2])} ${MONS[Number(d[1]) - 1]}</div>
      <div><button class="ut" aria-expanded="${open}">${esc(u.headline)}</button><div class="tags">${tags.join("")}</div></div>
      <div class="um">Added by ${esc(u.name)}${u.edited ? " · edited" : ""}</div>
    </div>${body}</article>`;
}

// ---------- feed
const when = iso => {
  if (!iso) return "";
  const d = new Date(iso), s = (Date.now() - d) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} day${s < 172800 ? "" : "s"} ago`;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
};
const dayText = ymd => { const d = ymd.split("-"); return `${Number(d[2])} ${MONS[Number(d[1]) - 1]} ${d[0]}`; };
const names = list => list.length <= 3 ? list.join(list.length === 2 ? " and " : ", ").replace(/, ([^,]*)$/, " and $1") : `${list.slice(0, 2).join(", ")} and ${list.length - 2} others`;

// Edit and Remove sit in a small menu in the post's top corner, away from Like, Comment and Copy link.
function menu(u) {
  if (!u.canEdit) return "";
  return `<span class="pmenu"><button class="dots" data-menu="${esc(u.id)}" aria-haspopup="true" aria-expanded="false" aria-label="More options for this post" title="More options">⋯</button>
    <span class="mlist" hidden><button data-edit="${esc(u.id)}">Edit</button><button class="danger" data-del="${esc(u.id)}">Remove...</button></span></span>`;
}
function closeMenus(except) {
  document.querySelectorAll(".pmenu .mlist").forEach(m => { if (m !== except) { m.hidden = true; m.previousElementSibling?.setAttribute("aria-expanded", "false"); } });
}
document.addEventListener("click", e => { if (!e.target.closest(".pmenu")) closeMenus(); });

function social(u) {
  const likes = u.likes || [], cm = u.comments || [];
  return `<div class="pbar">
      <button class="likeb" data-like="${esc(u.id)}" aria-pressed="${!!u.liked}">${u.liked ? "♥ Liked" : "♡ Like"}${likes.length ? ` · ${likes.length}` : ""}</button>
      <span>${cm.length ? `${cm.length} comment${cm.length > 1 ? "s" : ""}` : "No comments yet"}</span>
      <button class="linkbtn" data-copy="${esc(u.id)}">Copy link</button>
    </div>
    ${likes.length ? `<p class="likers">Liked by ${esc(names(likes))}</p>` : ""}
    ${cm.length ? `<ul class="cmts">${cm.map(c => `<li><span class="cm"><span><b>${esc(c.name)}</b> · ${esc(when(c.at))}</span>${c.canDelete ? `<button class="linkbtn danger cdel" data-delc="${esc(c.id)}">Delete</button>` : ""}</span><p>${esc(c.text)}</p></li>`).join("")}</ul>` : ""}
    <form class="cform" data-cform="${esc(u.id)}"><textarea name="c" maxlength="1000" placeholder="Write a comment" aria-label="Write a comment"></textarea><button>Post</button></form>`;
}

function annPost(u) {
  return `<article class="post ann${u.id === FOCUS ? " focus" : ""}" id="p-${esc(u.id)}">
    <div class="phead"><span><b>${esc(u.name)}</b> · ${esc(when(u.submitted))}${u.edited ? " · edited" : ""}</span><span class="pright"><span class="tag t-ann">Hub announcement</span>${menu(u)}</span></div>
    <p class="txt">${esc(u.text)}</p>
    ${social(u)}
  </article>`;
}

function post(u) {
  if (isAnn(u)) return annPost(u);
  const imgs = u.files.filter(f => /^image\//.test(f.mime)), other = u.files.filter(f => !/^image\//.test(f.mime));
  const tags = [`<span class="tag t-proj">${esc(u.project)}</span>`, `<span class="tag t-type">${esc(u.type)}</span>`];
  if (u.reached) tags.push(`<span class="tag t-num">${nfmt(u.reached)} reached</span>`);
  if (u.hours) tags.push(`<span class="tag t-num">${nfmt(u.hours)} hrs</span>`);
  const links = u.links.map(l => /^https?:\/\//i.test(l) ? `<li><a href="${esc(l)}" target="_blank" rel="noopener noreferrer">${esc(l)}</a></li>` : "").join("");
  return `<article class="post${u.id === FOCUS ? " focus" : ""}" id="p-${esc(u.id)}">
    <div class="phead"><span><b>${esc(u.name)}</b> · ${esc(when(u.submitted))}${u.edited ? " · edited" : ""}</span><span class="pright"><span>Happened ${esc(dayText(u.date))}</span>${menu(u)}</span></div>
    <h2>${esc(u.headline)}</h2>
    <div class="tags">${tags.join("")}</div>
    ${u.text ? `<p class="txt">${esc(u.text)}</p>` : ""}
    ${imgs.length ? `<div class="pics${imgs.length === 1 ? " one" : ""}">${imgs.map(f => `<button class="pic" data-file="${esc(f.id)}" data-pic="1" title="${esc(f.name)}" aria-label="Open photo ${esc(f.name)}"></button>`).join("")}</div>` : ""}
    ${other.length ? `<div class="pfiles">${other.map(f => `<button class="fileb" data-file="${esc(f.id)}">${esc(f.name)} <small>${sz(f.size)}</small></button>`).join("")}</div>` : ""}
    ${links ? `<ul class="plinks">${links}</ul>` : ""}
    ${social(u)}
  </article>`;
}

// Photos load only as they scroll into view, three at a time, so a long feed stays quick.
const picQueue = []; let picBusy = 0;
const picObs = "IntersectionObserver" in window ? new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return; picObs.unobserve(e.target); picQueue.push(e.target); pumpPics();
}), { rootMargin: "400px" }) : null;
async function pumpPics() {
  while (picBusy < 3 && picQueue.length) {
    const el = picQueue.shift(); picBusy++;
    getFile(el.dataset.file).then(f => { if (f) el.style.backgroundImage = `url("${f.url}")`; }).finally(() => { picBusy--; pumpPics(); });
  }
}
function watchPics(root = document) {
  root.querySelectorAll(".pic[data-file]").forEach(el => {
    const hit = FILES.get(el.dataset.file);
    if (picObs) picObs.observe(el); else { picQueue.push(el); pumpPics(); }
    if (hit) hit.then(f => { if (f) el.style.backgroundImage = `url("${f.url}")`; });
  });
}

function redraw(id) {
  saveCache();
  const u = ALL.find(x => x.id === id); if (!u) return;
  const el = $("p-" + id);
  if (el) {
    const draft = el.querySelector(".cform textarea")?.value || "";
    el.outerHTML = post(u);
    const n = $("p-" + id); n.querySelector(".cform textarea").value = draft; watchPics(n);
  } else if (openId === id) render();
}
function toast(t) {
  const d = document.createElement("div"); d.className = "toast"; d.textContent = t; document.body.appendChild(d);
  setTimeout(() => d.remove(), 2200);
}

// file cache so each photo downloads once per visit
const FILES = new Map();
async function getFile(id) {
  if (FILES.has(id)) return FILES.get(id);
  const p = api("file", { fileId: id }).then(r => {
    if (!r.ok) { FILES.delete(id); return null; }
    const bin = atob(r.data); const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return { name: r.name, url: URL.createObjectURL(new Blob([arr], { type: r.mime })) };
  });
  FILES.set(id, p); return p;
}
function loadThumbs(upId) {
  document.querySelectorAll(`#u-${CSS.escape(upId)} .thumb.img`).forEach(async el => {
    const f = await getFile(el.dataset.file);
    if (f) el.style.backgroundImage = `url("${f.url}")`;
  });
}

$("list").addEventListener("click", async e => {
  const t = e.target.closest("[data-menu],[data-toggle],[data-file],[data-edit],[data-del],[data-like],[data-copy],[data-delc]");
  if (!t) return;
  if (t.dataset.menu) {
    const m = t.nextElementSibling, open = m.hidden;
    closeMenus(m); m.hidden = !open; t.setAttribute("aria-expanded", String(open));
    if (open) m.querySelector("button")?.focus();
    return;
  }
  closeMenus();
  if (t.dataset.like) {
    const u = ALL.find(x => x.id === t.dataset.like); if (!u) return;
    t.disabled = true;
    const r = await api("like", { id: u.id });
    if (!r.ok) { t.disabled = false; alert(ERR[r.error] || ERR.server); return; }
    Object.assign(u, { likes: r.likes, liked: r.liked, comments: r.comments }); redraw(u.id); return;
  }
  if (t.dataset.copy) {
    const url = FEED_URL + "#u=" + t.dataset.copy;
    try { await navigator.clipboard.writeText(url); toast("Link copied. It opens for hub members after they sign in."); }
    catch (err) { prompt("Copy this link. It opens for hub members after they sign in.", url); }
    return;
  }
  if (t.dataset.delc) {
    if (!confirm("Delete this comment? This can't be undone.")) return;
    const r = await api("delComment", { commentId: t.dataset.delc });
    if (!r.ok) { alert(ERR[r.error] || ERR.server); return; }
    const u = ALL.find(x => x.id === r.id); if (u) { Object.assign(u, { likes: r.likes, liked: r.liked, comments: r.comments }); redraw(u.id); }
    return;
  }
  if (t.dataset.toggle) { openId = openId === t.dataset.toggle ? null : t.dataset.toggle; render(); return; }
  if (t.dataset.edit) {
    const eu = ALL.find(u => u.id === t.dataset.edit);
    if (eu && isAnn(eu)) { openAnn(eu); return; }
    openForm(eu); return;
  }
  if (t.dataset.del) {
    const u = ALL.find(x => x.id === t.dataset.del);
    if (!u || !confirm(`Remove ${isAnn(u) ? "this announcement" : `"${u.headline}"`}${u.files.length ? " and its files" : ""}? This can't be undone from the page.`)) return;
    const r = await api("remove", { id: u.id });
    if (!r.ok) { alert(ERR[r.error] || ERR.server); return; }
    ALL = ALL.filter(x => x.id !== u.id); saveCache(); openId = null; if (FOCUS === u.id) FOCUS = null; quietRender(); return;
  }
  if (t.dataset.file) {
    const isImg = t.classList.contains("img") || !!t.dataset.pic;
    const old = t.innerHTML; t.disabled = true;
    if (!isImg) t.textContent = "Opening...";
    const f = await getFile(t.dataset.file);
    t.disabled = false; t.innerHTML = old;
    if (!f) { alert(ERR.gone); return; }
    if (isImg) showImage(f);
    else { const a = document.createElement("a"); a.href = f.url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); }
  }
});

function showImage(f) {
  $("layer").innerHTML = `<div class="viewer" role="dialog" aria-label="${esc(f.name)}"><img src="${f.url}" alt="${esc(f.name)}"><div class="vbar"><a href="${f.url}" download="${esc(f.name)}">Download</a><button id="vclose">Close</button></div></div>`;
  $("vclose").onclick = closeLayer; $("vclose").focus();
}
function closeLayer() { $("layer").innerHTML = ""; }
document.addEventListener("keydown", e => { if (e.key === "Escape") { closeLayer(); closeMenus(); } });

$("list").addEventListener("submit", async e => {
  const f = e.target.closest("[data-cform]"); if (!f) return;
  e.preventDefault();
  const ta = f.querySelector("textarea"), text = ta.value.trim();
  if (!text) { ta.focus(); return; }
  const b = f.querySelector("button"); b.disabled = true; b.textContent = "Posting...";
  const r = await api("comment", { id: f.dataset.cform, text });
  if (!r.ok) { b.disabled = false; b.textContent = "Post"; alert(ERR[r.error] || ERR.server); return; }
  ta.value = "";
  const u = ALL.find(x => x.id === r.id); if (u) { Object.assign(u, { likes: r.likes, liked: r.liked, comments: r.comments }); redraw(u.id); }
});
$("list").addEventListener("keydown", e => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && e.target.closest(".cform")) e.target.closest("form").requestSubmit();
});
$("vfeed").onclick = () => { if (MODE === "feed") render(); else location.href = FEED_URL; };
$("vmonth").onclick = () => { if (MODE === "updates") render(); else location.href = UPDATES_URL; };
window.addEventListener("hashchange", () => { FOCUS = linkId(); if (ME) render(); });

$("fbtn").onclick = () => { const p = $("fpanel"); p.hidden = !p.hidden; $("fbtn").setAttribute("aria-expanded", !p.hidden); };
$("fpanel").addEventListener("click", e => {
  const c = e.target.closest(".fchip"); if (!c) return;
  const s = sel[c.dataset.set]; s.has(c.dataset.v) ? s.delete(c.dataset.v) : s.add(c.dataset.v); shown = PAGE; render();
});
$("q").addEventListener("input", () => { shown = PAGE; render(); });

// ---------- add and edit
let picked = [];   // { file, name, type, size } after shrinking

async function shrink(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1.5 * 1048576) return file;
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, "image/jpeg", 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.(png|webp|jpe?g)$/i, "") + ".jpg", { type: "image/jpeg" });
  } catch (e) { return file; }
}

function openForm(u) {
  const edit = !!u;
  const max = ME.maxFiles || 5, maxB = ME.maxFileBytes || 10485760;
  const room = max - (edit ? u.files.length : 0);
  picked = [];
  const types = (ME.types || []).map(t => `<option${u && u.type === t ? " selected" : ""}>${esc(t)}</option>`).join("");
  const projects = [...new Set([...(ME.projects || []), ...ALL.map(x => x.project)])].sort().map(p => `<option value="${esc(p)}">`).join("");
  const have = edit && u.files.length ? `<ul class="flist">${u.files.map(f => `<li><span>${esc(f.name)}</span><button type="button" class="linkbtn danger" data-rmfile="${esc(f.id)}">Remove</button></li>`).join("")}</ul>` : "";
  $("layer").innerHTML = `<div class="scrim" id="scrim"></div>
  <div class="modal" role="dialog" aria-modal="true" aria-labelledby="mt">
    <div class="mhead"><span id="mt">${edit ? "Edit update" : "Add an update"}</span><button id="mx" aria-label="Close">×</button></div>
    <form class="mf" id="mf" novalidate>
      <label for="f-head">Headline</label>
      <input id="f-head" name="headline" maxlength="140" required placeholder="e.g. Ran our first civic walk in Malleshwaram" value="${esc(u?.headline)}">
      <div class="two">
        <div><label for="f-proj">Project</label><input id="f-proj" name="project" list="plist" maxlength="100" required placeholder="Project or hub-wide" value="${esc(u?.project)}"><datalist id="plist">${projects}<option value="Hub-wide"></datalist></div>
        <div><label for="f-type">Type</label><select id="f-type" name="type" required><option value="">Choose one</option>${types}</select></div>
      </div>
      <div class="two">
        <div><label for="f-date">Date it happened</label><input id="f-date" name="date" type="date" required value="${esc(u?.date || todayIST())}"></div>
        <div><label for="f-name">Your name</label><input id="f-name" name="name" maxlength="80" value="${esc(u ? u.name : ME.name)}"></div>
      </div>
      <label for="f-text">What happened <small>(what you did, who it was for, what changed)</small></label>
      <textarea id="f-text" name="text" maxlength="5000">${esc(u?.text)}</textarea>
      <div class="two">
        <div><label for="f-reach">People reached <small>(optional)</small></label><input id="f-reach" name="reached" type="number" min="0" step="1" inputmode="numeric" value="${esc(u?.reached ?? "")}"></div>
        <div><label for="f-hours">Volunteer hours <small>(optional)</small></label><input id="f-hours" name="hours" type="number" min="0" step="0.5" inputmode="decimal" value="${esc(u?.hours ?? "")}"></div>
      </div>
      <label for="f-links">Links <small>(Sheets, Drive folders, posts, news; one per line)</small></label>
      <textarea id="f-links" class="links" name="links" placeholder="https://">${esc((u?.links || []).join("\n"))}</textarea>
      <label>Photos and files <small>(up to ${max} per update, ${sz(maxB)} each)</small></label>
      ${have}
      <div class="drop" id="drop" ${room <= 0 ? "hidden" : ""}><input type="file" id="f-files" multiple>
        <button type="button" class="linkbtn" id="pick">Choose files</button> or drop them here. Photos are made smaller before they upload.</div>
      <ul class="flist" id="picked"></ul>
      <button class="go" id="go">${edit ? "Save changes" : "Add update"}</button>
      <p class="msg" id="msg" aria-live="polite"></p>
    </form>
  </div>`;
  const msg = (t, k) => { $("msg").textContent = t; $("msg").className = "msg" + (k ? " " + k : ""); };
  const close = () => { closeLayer(); if (ASK) location.href = FEED_URL; };
  $("mx").onclick = close; $("scrim").onclick = close;
  $("f-head").focus();
  let left = room;
  const showPicked = () => {
    $("picked").innerHTML = picked.map((p, i) => `<li><span>${esc(p.name)} · ${sz(p.size)}</span><button type="button" class="linkbtn" data-unpick="${i}">Take off</button></li>`).join("");
    $("drop").hidden = picked.length >= left;
  };
  const addFiles = async list => {
    msg("");
    for (const f of list) {
      if (picked.length >= left) { msg(`An update can have up to ${max} files.`, "bad"); break; }
      const s = await shrink(f);
      if (s.size > maxB) { msg(`${f.name} is over ${sz(maxB)}. For big files, put them in a Drive folder and paste its link.`, "bad"); continue; }
      picked.push({ file: s, name: s.name, type: s.type || "application/octet-stream", size: s.size });
    }
    showPicked();
  };
  $("pick").onclick = () => $("f-files").click();
  $("f-files").onchange = e => { addFiles([...e.target.files]); e.target.value = ""; };
  const drop = $("drop");
  drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("over"); addFiles([...e.dataTransfer.files]); });
  $("mf").addEventListener("click", async e => {
    const un = e.target.closest("[data-unpick]");
    if (un) { picked.splice(Number(un.dataset.unpick), 1); showPicked(); return; }
    const rm = e.target.closest("[data-rmfile]");
    if (rm && confirm("Remove this file from the update?")) {
      const r = await api("removeFile", { id: u.id, fileId: rm.dataset.rmfile });
      if (!r.ok) { msg(ERR[r.error] || ERR.server, "bad"); return; }
      u.files = u.files.filter(f => f.id !== rm.dataset.rmfile); rm.closest("li").remove(); left++; $("drop").hidden = picked.length >= left; render();
    }
  });
  $("mf").onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const fields = Object.fromEntries(["headline","project","type","date","name","text","reached","hours","links"].map(k => [k, String(fd.get(k) || "").trim()]));
    if (!fields.headline || !fields.project || !fields.type || !fields.date) { msg(ERR.fields, "bad"); return; }
    const bad = fields.links.split(/\s+/).filter(Boolean).find(l => !/^https?:\/\/\S+$/i.test(l));
    if (bad) { msg(ERR.links, "bad"); return; }
    $("go").disabled = true; msg(edit ? "Saving..." : "Adding your update...");
    const r = await api(edit ? "edit" : "add", { id: u?.id, fields });
    if (!r.ok) { $("go").disabled = false; msg(ERR[r.error] || ERR.server, "bad"); return; }
    const id = r.id; let failed = [];
    for (let i = 0; i < picked.length; i++) {
      const p = picked[i];
      msg(`Uploading ${picked.length > 1 ? `${i + 1} of ${picked.length}: ` : ""}${p.name}...`);
      const data = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1] || ""); fr.onerror = () => res(""); fr.readAsDataURL(p.file); });
      const up = await api("upload", { id, name: p.name, mime: p.type, data });
      if (!up.ok) failed.push(`${p.name} (${ERR[up.error] || ERR.server})`);
    }
    if (failed.length) alert(`Your update is saved, but these didn't upload: ${failed.join("; ")}. You can add them again from Edit.`);
    msg("Saved. Updating the page...", "good");
    await load();
    if (ASK) { sessionStorage.setItem("hubNew", id); location.href = FEED_URL; return; }
    openId = id; FOCUS = null; quietRender();
    closeLayer();
    const el = document.getElementById("p-" + id) || document.getElementById("u-" + id);
    if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.add("focus"); setTimeout(() => el.classList.remove("focus"), 4000); }
  };
}
// ---------- hub announcements (leads post them from the feed)
function openAnn(u) {
  $("layer").innerHTML = `<div class="scrim" id="scrim"></div>
  <div class="modal" role="dialog" aria-modal="true" aria-labelledby="mt">
    <div class="mhead"><span id="mt">${u ? "Edit announcement" : "Post a hub announcement"}</span><button id="mx" aria-label="Close">×</button></div>
    <form class="mf" id="af" novalidate>
      <p class="hint">Announcements show on the feed for every member. They aren't project updates, so they don't count in the impact report.</p>
      <label for="a-name">Posted by</label>
      <input id="a-name" name="name" maxlength="80" value="${esc(u ? u.name : ME.name)}">
      <label for="a-text">Announcement</label>
      <textarea id="a-text" name="text" class="tall" maxlength="5000">${esc(u?.text)}</textarea>
      <button class="go" id="go">${u ? "Save changes" : "Post announcement"}</button>
      <p class="msg" id="msg" aria-live="polite"></p>
    </form>
  </div>`;
  const msg = (t, k) => { $("msg").textContent = t; $("msg").className = "msg" + (k ? " " + k : ""); };
  $("mx").onclick = closeLayer; $("scrim").onclick = closeLayer;
  $("a-text").focus();
  $("af").onsubmit = async e => {
    e.preventDefault();
    const text = $("a-text").value.trim(), name = $("a-name").value.trim();
    if (!text) { msg(ERR.empty_announcement, "bad"); return; }
    $("go").disabled = true; msg(u ? "Saving..." : "Posting...");
    const r = await api("announce", { id: u?.id, text, name });
    if (!r.ok) { $("go").disabled = false; msg(ERR[r.error] || ERR.server, "bad"); return; }
    await load(); closeLayer();
    const el = $("p-" + r.id);
    if (el) { el.classList.add("focus"); el.scrollIntoView({ behavior: "smooth", block: "center" }); setTimeout(() => el.classList.remove("focus"), 4000); }
  };
}
$("addbtn").onclick = () => { if (ME) openForm(null); };

initGoogle();
}
