/* SceneSeen partner widget. Usage:
   <div data-sceneseen-episode="EPISODE_ID" data-height="480" data-lang="en"></div>
   <script src="https://YOUR-SCENESEEN-HOST/widget.js" async></script>
   Then call SceneSeen.setTime(seconds) as your player advances. */
(function () {
  var script = document.currentScript;
  var origin = script && script.src ? new URL(script.src).origin : location.origin;
  var frames = [];
  function mount(root) {
    (root || document).querySelectorAll("[data-sceneseen-episode]").forEach(function (el) {
      if (el.getAttribute("data-sceneseen-mounted")) return;
      var id = el.getAttribute("data-sceneseen-episode");
      if (!id) return;
      var f = document.createElement("iframe");
      var q = new URLSearchParams();
      if (el.getAttribute("data-lang")) q.set("lang", el.getAttribute("data-lang"));
      f.src = origin + "/embed/episode/" + encodeURIComponent(id) + (q.toString() ? "?" + q : "");
      f.title = "SceneSeen: products in this episode";
      f.loading = "lazy";
      f.style.cssText = "width:100%;border:0;border-radius:10px;background:#12142b;height:" + (parseInt(el.getAttribute("data-height"), 10) || 480) + "px";
      el.setAttribute("data-sceneseen-mounted", "1");
      el.appendChild(f);
      frames.push(f);
    });
  }
  function setTime(t) {
    if (typeof t !== "number" || !isFinite(t)) return;
    frames.forEach(function (f) { if (f.contentWindow) f.contentWindow.postMessage({ type: "sceneseen:time", t: t }, origin); });
  }
  window.SceneSeen = { setTime: setTime, mount: mount };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { mount(); }); else mount();
})();
