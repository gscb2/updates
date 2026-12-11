// Every hub page loads this first, in <head>. Without a live hub sign-in in this browser tab it sends you to
// the sign-in page (/signin/), which brings you back to the same address, #part included, once you're in.
// Pages call hubSignIn() when the hub script says the sign-in ran out or the account isn't a member,
// and hubSignOut() from their Sign out button. The token stays in sessionStorage as "hubToken".
(function () {
  var here = function () { return location.pathname + location.search + location.hash; };
  var go = function (extra) {
    try { sessionStorage.removeItem("hubToken"); } catch (e) {}
    document.documentElement.style.visibility = "hidden";
    location.replace("/signin/?next=" + encodeURIComponent(here()) + (extra || ""));
  };
  var exp = function (t) {
    try { var p = t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"); while (p.length % 4) p += "="; return JSON.parse(atob(p)).exp * 1000; }
    catch (e) { return 0; }
  };
  window.hubSignIn = function (why) { go(why ? "&why=" + encodeURIComponent(why) : ""); };
  window.hubSignOut = function () {
    try { sessionStorage.clear(); } catch (e) {}
    location.replace("/signin/?out=1&next=" + encodeURIComponent(here()));
  };
  var t = "";
  try { t = sessionStorage.getItem("hubToken") || ""; } catch (e) {}
  if (!t || exp(t) < Date.now() + 60000) go("");
})();
