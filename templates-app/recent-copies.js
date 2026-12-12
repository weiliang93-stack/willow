// Last few copied notes, kept in RAM only.
// Entries older than 2 hours drop out. This file does not touch
// browser storage or the network.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.RecentCopies = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const MAX = 5;
  const TTL = 2 * 60 * 60 * 1000;

  function formatSgtTime(date) {
    const d = date instanceof Date && !isNaN(date.getTime()) ? date : new Date();
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Singapore",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(d);
    const get = function (type) {
      const part = parts.find(function (p) { return p.type === type; });
      return part ? part.value : "00";
    };
    return get("hour") + ":" + get("minute");
  }

  function createStore(opts) {
    const nowFn = opts && typeof opts.now === "function" ? opts.now : function () { return Date.now(); };
    let items = [];
    let seq = 1;

    function stamp(now) {
      return typeof now === "number" ? now : nowFn();
    }

    function prune(now) {
      const t = stamp(now);
      items = items.filter(function (item) { return t - item.at <= TTL; });
    }

    function snapshot(now) {
      prune(now);
      return items.map(function (item) {
        return {
          id: item.id,
          at: item.at,
          title: item.title,
          text: item.text,
          time: formatSgtTime(new Date(item.at)),
        };
      });
    }

    function add(entry, now) {
      const t = stamp(now);
      prune(t);
      const text = String(entry && entry.text != null ? entry.text : "").replace(/\s+$/g, "");
      if (!String(text).trim()) return snapshot(t);
      const title = String(entry && entry.title != null ? entry.title : "").trim().slice(0, 80) || "Note";
      items.unshift({ id: "c" + seq, at: t, title: title, text: text });
      seq += 1;
      if (items.length > MAX) items.length = MAX;
      return snapshot(t);
    }

    function clear() {
      items = [];
      return [];
    }

    return {
      add: add,
      list: snapshot,
      clear: clear,
      MAX: MAX,
      TTL: TTL,
    };
  }

  return {
    MAX: MAX,
    TTL: TTL,
    formatSgtTime: formatSgtTime,
    createStore: createStore,
  };
});
