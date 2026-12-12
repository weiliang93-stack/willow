// Shares willow_templates_theme_v1 between the clinic shell and the
// templates iframe. light and dark pin the palette; anything else follows
// the system. Print styling stays in each document's own print CSS.
(function () {
  var KEY = "willow_templates_theme_v1";

  function apply(value) {
    var theme = value === "light" || value === "dark" ? value : "";
    if (theme) document.documentElement.setAttribute("data-theme", theme);
    else document.documentElement.removeAttribute("data-theme");
  }

  function read() {
    try { return localStorage.getItem(KEY) || "system"; }
    catch (err) { return "system"; }
  }

  apply(read());

  window.addEventListener("storage", function (event) {
    if (event.key === KEY) apply(event.newValue || "system");
  });

  window.addEventListener("message", function (event) {
    if (event.origin !== window.location.origin) return;
    var data = event.data;
    if (!data || data.type !== "theme") return;
    if (data.source !== "willow-templates" && data.source !== "willow-clinic") return;
    apply(data.theme);
  });
})();
