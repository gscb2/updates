{
// The hub's Resources page: links grouped by project or theme. Members who sign in see them. Hub leads add, edit and delete
// them anywhere; a project lead (the "Leads projects" column of the member sheet) does so in their own projects only.
// Sign-in works as on the home page and is shared with it in the same browser tab.
const CFG = window.HUB_UPDATES || {};
const $ = id => document.getElementById(id);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const ERR = {
  signin: "Your sign-in has run out. Please sign in again.",
  not_member: "That Google account isn't on the hub member list yet.",
  not_set_up: "The page isn't switched on yet. A hub lead needs to finish its setup.",
  leads_only_res: "Only hub leads and project leads can add or change links.",
  not_your_project: "You can add and change links only in the projects you lead.",
  res_fields: "Please fill in the group, the title and the link.",
  res_link: "The link should start with https:// and have no spaces.",
  gone: "That link isn't there any more. Refresh the page.",
  server: "Something went wrong on the hub's side. Please try again in a minute.",
  network: "Couldn't reach the hub. Check your connection and try again.",
  bad_request: "The hub's script needs updating before this page works. Ask a hub lead.",
};

(() => {   // the same bar as the home and calendar pages
  const m = document.querySelector("main.wrap"); if (!m || document.querySelector(".hubnav")) return;
  const n = document.createElement("nav"); n.className = "hubnav"; n.setAttribute("aria-label", "Hub pages");
  n.innerHTML = '<div class="wrap">' + [["Home", "/", ""], ["Resources", "/resources/", "1"], ["Calendar", "/calendar/", ""]]
    .map(([t, h, k]) => `<a href="${h}"${k ? ' aria-current="page"' : ""}>${t}</a>`).join("") + "</div>";
  m.before(n);
})();

let token = sessionStorage.getItem("hubToken") || "";
let ME = null, ITEMS = [];
const CACHE = "hubResCache";
const saveCache = () => { try { sessionStorage.setItem(CACHE, JSON.stringify({ t: token.slice(-24), me: ME, items: ITEMS })); } catch (e) {} };
const readCache = () => { try { const c = JSON.parse(sessionStorage.getItem(CACHE) || "null"); return c && c.t === token.slice(-24) && c.me ? c : null; } catch (e) { return null; } };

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

function signedOut(r) {
  token = ""; ME = null;
  ["hubToken", CACHE, "hubCache"].forEach(k => sessionStorage.removeItem(k));
  $("app").hidden = true; $("gate").hidden = false; closeLayer();
  if (r && r.error === "not_member") {
    $("gatemsg").textContent = `${r.email || "That account"} isn't on the hub member list yet.`;
    $("gatesmall").textContent = "Ask a hub lead to add this email, then sign in again. Or sign in with another Google account.";
  } else if (r && r.error === "signin") {
    $("gatemsg").textContent = ERR.signin; $("gatesmall").textContent = "";
    try { google.accounts.id.prompt(); } catch (e) {}
  }
}

async function start() {
  $("gate").hidden = true; $("app").hidden = false;
  const cached = readCache();
  if (cached) { ME = cached.me; ITEMS = cached.items || []; render(); }
  else $("list").innerHTML = '<p class="empty">Checking the member list and loading links...</p>';
  const r = await api("resources");
  if (!r.ok) {
    if (cached && (r.error === "network" || r.error === "server")) return;
    if (r.error !== "signin" && r.error !== "not_member") { $("list").innerHTML = `<p class="empty">${esc(ERR[r.error] || ERR.server)}</p>`; }
    return;
  }
  const same = cached && JSON.stringify(cached.items) === JSON.stringify(r.items) && JSON.stringify(cached.me.myGroups) === JSON.stringify(r.myGroups) && cached.me.canEdit === r.canEdit;
  ITEMS = r.items || []; delete r.items; ME = r; saveCache();
  if (!same) render();
}

async function reload() {
  const r = await api("resources");
  if (r.ok) { ITEMS = r.items || []; delete r.items; ME = r; saveCache(); render(); }
}

// Same matching as the hub script: case, spaces and punctuation don't matter, and "&" is "and".
const projKey = s => String(s || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
const canEditItem = x => !!ME.canEdit && (!ME.myGroups || ME.myGroups.some(g => projKey(g) === projKey(x.group)));

const host = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };

function render() {
  $("whoami").textContent = ME.name || ME.email;
  $("addbtn").hidden = !ME.canEdit;
  const q = $("q").value.trim().toLowerCase();
  const shown = ITEMS.filter(x => !q || [x.group, x.title, x.note, x.url].join(" ").toLowerCase().includes(q));
  if (!ITEMS.length) {
    $("list").innerHTML = `<p class="empty">No links yet.${ME.canEdit ? " Press + Add a link to add the first one." : " Hub leads and project leads add them here."}</p>`;
    return;
  }
  if (!shown.length) { $("list").innerHTML = '<p class="empty">No links match your search.</p>'; return; }
  const groups = {};
  shown.forEach(x => (groups[x.group] = groups[x.group] || []).push(x));
  $("list").innerHTML = Object.keys(groups).sort((a, b) => a.localeCompare(b)).map(g => `
    <section class="rgroup"><h2>${esc(g)}</h2><ul class="rlist">${groups[g].sort((a, b) => a.title.localeCompare(b.title)).map(x => `
      <li><div class="rmain"><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a> <span class="rhost">${esc(host(x.url))}</span>
        ${x.note ? `<p class="rnote">${esc(x.note)}</p>` : ""}</div>
        ${canEditItem(x) ? `<span class="pmenu"><button class="dots" data-menu aria-label="Options for ${esc(x.title)}">⋯</button><span class="mlist" hidden><button data-edit="${esc(x.id)}">Edit</button><button class="danger" data-del="${esc(x.id)}">Delete...</button></span></span>` : ""}
      </li>`).join("")}</ul></section>`).join("");
}

function closeLayer() { $("layer").innerHTML = ""; }
const closeMenus = () => document.querySelectorAll(".mlist").forEach(m => { m.hidden = true; });

function openForm(x) {
  const groups = Array.from(new Set(ITEMS.map(i => i.group))).sort();
  $("layer").innerHTML = `<div class="scrim" id="scrim"></div>
  <div class="modal" role="dialog" aria-modal="true" aria-labelledby="mt">
    <div class="mhead"><span id="mt">${x ? "Edit link" : "Add a link"}</span><button id="mx" aria-label="Close">×</button></div>
    <form class="mf" id="rf" novalidate>
      <label for="r-group">Project or theme</label>
      ${ME.myGroups ? `<select id="r-group">${ME.myGroups.map(g => `<option${x && projKey(g) === projKey(x.group) ? " selected" : ""}>${esc(g)}</option>`).join("")}</select>`
        : `<input id="r-group" list="r-groups" maxlength="80" value="${esc(x ? x.group : "")}" placeholder="For example: GBA project, or Onboarding">
      <datalist id="r-groups">${groups.map(g => `<option value="${esc(g)}">`).join("")}</datalist>`}
      <label for="r-title">Title</label>
      <input id="r-title" maxlength="150" value="${esc(x ? x.title : "")}">
      <label for="r-url">Link</label>
      <input id="r-url" type="url" maxlength="1000" value="${esc(x ? x.url : "")}" placeholder="https://">
      <label for="r-note">Note <small>(optional)</small></label>
      <textarea id="r-note" maxlength="500">${esc(x ? x.note : "")}</textarea>
      <button class="go" type="submit" id="rsave">Save link</button>
      <p class="msg" id="msg" aria-live="polite"></p>
    </form>
  </div>`;
  $("mx").onclick = closeLayer; $("scrim").onclick = closeLayer;
  $("r-group").focus();
  $("rf").onsubmit = async e => {
    e.preventDefault();
    const d = { group: $("r-group").value.trim(), title: $("r-title").value.trim(), url: $("r-url").value.trim(), note: $("r-note").value.trim() };
    const m = (t, k) => { $("msg").textContent = t; $("msg").className = "msg" + (k ? " " + k : ""); };
    if (!d.group || !d.title || !d.url) { m(ERR.res_fields, "bad"); return; }
    if (!/^https?:\/\/\S+$/i.test(d.url)) { m(ERR.res_link, "bad"); return; }
    $("rsave").disabled = true; m("Saving...");
    const r = await api("resource", x ? { ...d, id: x.id } : d);
    if (!r.ok) { $("rsave").disabled = false; m(ERR[r.error] || ERR.server, "bad"); return; }
    if (ME.myGroups) d.group = ME.myGroups.find(g => projKey(g) === projKey(d.group)) || d.group;
    if (x) Object.assign(x, d); else ITEMS.push({ id: r.id, ...d, by: ME.name, updated: new Date().toISOString() });
    saveCache(); render(); closeLayer(); reload();
  };
}

document.addEventListener("click", async e => {
  const t = e.target.closest("button"); 
  if (!t || !t.closest("#list")) { if (!e.target.closest(".pmenu")) closeMenus(); return; }
  if (t.hasAttribute("data-menu")) { const l = t.nextElementSibling, open = l.hidden; closeMenus(); l.hidden = !open; return; }
  if (t.dataset.edit) { closeMenus(); const x = ITEMS.find(i => i.id === t.dataset.edit); if (x && canEditItem(x)) openForm(x); return; }
  if (t.dataset.del) {
    closeMenus(); const x = ITEMS.find(i => i.id === t.dataset.del); if (!x) return;
    if (!confirm(`Delete the link "${x.title}"? This can't be undone.`)) return;
    const r = await api("delResource", { id: x.id });
    if (!r.ok && r.error !== "gone") { alert(ERR[r.error] || ERR.server); return; }
    ITEMS = ITEMS.filter(i => i.id !== x.id); saveCache(); render();
  }
});
document.addEventListener("keydown", e => { if (e.key === "Escape") { closeLayer(); closeMenus(); } });
$("q").addEventListener("input", () => { if (ME) render(); });
$("addbtn").onclick = () => { if (ME && ME.canEdit) openForm(null); };
$("signout").onclick = () => { try { google.accounts.id.disableAutoSelect(); } catch (e) {} signedOut(); $("gatemsg").textContent = "You're signed out."; $("gatesmall").textContent = ""; };

function initGoogle() {
  if (!CFG.clientId || !CFG.apiUrl) { $("gatemsg").textContent = ERR.not_set_up; return; }
  if (!window.google || !google.accounts) { setTimeout(initGoogle, 200); return; }
  google.accounts.id.initialize({ client_id: CFG.clientId, callback: async resp => { token = resp.credential; sessionStorage.setItem("hubToken", token); await start(); },
    auto_select: true, cancel_on_tap_outside: true, use_fedcm_for_prompt: true });
  google.accounts.id.renderButton($("gbtn"), { theme: "outline", size: "large", text: "signin_with", shape: "rectangular" });
  if (token) start(); else google.accounts.id.prompt();
}
initGoogle();
}
