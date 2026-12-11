{
// The hub's one sign-in page, used by every hub page (Home, Resources, Calendar). Pages send you here with
// ?next=<the address you opened>; after Google sign-in the token is kept in this tab's sessionStorage as
// "hubToken" and you go straight back. The hub's scripts check the member list on every request.
const CFG = window.HUB_UPDATES || {};
const $ = id => document.getElementById(id);
const q = new URLSearchParams(location.search);
// Only an address on this site: one leading slash, no "//" and no backslash.
const raw = q.get("next") || "/";
const next = /^\/(?!\/)/.test(raw) && !/[\\\s]/.test(raw) ? raw : "/";
const why = q.get("why"), out = q.get("out") === "1";

function say(msg, small) { $("gatemsg").textContent = msg; $("gatesmall").textContent = small || ""; }

if (out) say("You're signed out.", "Sign in again to open the hub pages.");
else if (why === "not_member") {
  let email = "";
  try { email = sessionStorage.getItem("hubWhy") || ""; sessionStorage.removeItem("hubWhy"); } catch (e) {}
  say(`${email || "That account"} isn't on the hub member list yet.`,
    "Ask a hub lead to add this email, then sign in again. Or sign in with another Google account.");
} else if (why === "signin") say("Your sign-in ran out. Please sign in again.");

// Already signed in in this tab (for example /signin/ opened by hand): go straight on.
try {
  const t = sessionStorage.getItem("hubToken") || "";
  const p = t && JSON.parse(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(t.split(".")[1].length / 4) * 4, "=")));
  if (!out && !why && p && p.exp * 1000 > Date.now() + 60000) location.replace(next);
} catch (e) {}

function initGoogle() {
  if (!CFG.clientId) { say("Sign-in isn't switched on yet. A hub lead needs to finish its setup."); return; }
  if (!window.google || !google.accounts) { setTimeout(initGoogle, 200); return; }
  google.accounts.id.initialize({
    client_id: CFG.clientId, auto_select: !out && why !== "not_member", cancel_on_tap_outside: true, use_fedcm_for_prompt: true,
    callback: resp => {
      try { sessionStorage.setItem("hubToken", resp.credential); } catch (e) {}
      say("Signing you in...");
      location.replace(next);
    },
  });
  if (out || why === "not_member") { try { google.accounts.id.disableAutoSelect(); } catch (e) {} }
  google.accounts.id.renderButton($("gbtn"), { theme: "outline", size: "large", text: "signin_with", shape: "rectangular" });
  if (!out && why !== "not_member") google.accounts.id.prompt();
}
initGoogle();
}
