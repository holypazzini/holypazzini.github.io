/* Keep the storage key in sync with STORAGE_KEY in logic.js. */
(function () {
  try {
    var raw = localStorage.getItem("wahoo.v1");
    if (!raw) return;
    var data = JSON.parse(raw);
    var theme = data && data.theme;
    if (theme === "light" || theme === "dark" || theme === "system") {
      document.documentElement.dataset.theme = theme;
    }
  } catch (err) {
    /* Paint with the system theme if storage is unreadable. */
  }
})();
