// Sidenotes: turns Markdown footnotes into margin notes on wide screens and
// tap-to-expand inline notes on narrow ones. Notes stack without overlapping.
//
// The footnote list at the bottom of the page stays as it is, so all notes
// can still be read in one place. Without JavaScript nothing else changes.
(function () {
  "use strict";

  // Keep in step with the max-width: 1260px query in style.css: a 694px page
  // frame plus a 240px note, its gap and ear on each side, and a scrollbar.
  var WIDE = window.matchMedia("(min-width: 1261px)");
  var GAP = 12; // between the page frame and a note
  var STACK_GAP = 8; // between two stacked notes
  var SPILL = 32; // how far below its reference a note may be pushed on the right

  // Footnotes whose content does not fit in a 240px margin box stay at the
  // bottom of the page, reached by the ordinary link.
  var TOO_BIG = "pre, table, iframe, video, .mermaid, .highlight";
  var MAX_CHARS = 900;

  var main = document.querySelector("main");
  if (!main) return;

  var notes = []; // { note, anchor }

  function footnoteFor(ref) {
    var id = decodeURIComponent((ref.getAttribute("href") || "").slice(1));
    return id ? document.getElementById(id) : null;
  }

  function buildFootnoteSidenotes() {
    var refs = main.querySelectorAll("a.footnote-ref");

    refs.forEach(function (ref) {
      var li = footnoteFor(ref);
      if (!li) return;
      if (li.querySelector(TOO_BIG) || li.textContent.length > MAX_CHARS) return;

      var sup = ref.closest("sup") || ref;
      var note = document.createElement("span");
      note.className = "sidenote";
      note.setAttribute("role", "note");
      note.id = "sn-" + (sup.id || li.id).replace(/[^\w-]/g, "-");

      var num = document.createElement("span");
      num.className = "sidenote-number";
      num.textContent = ref.textContent.trim();
      note.appendChild(num);

      var body = document.createElement("span");
      body.className = "sidenote-body";
      Array.prototype.forEach.call(li.childNodes, function (child) {
        body.appendChild(child.cloneNode(true));
      });
      body.querySelectorAll(".footnote-backref").forEach(function (a) {
        var p = a.parentNode;
        a.remove();
        if (p !== body && p.tagName === "P" && !p.textContent.trim() && !p.children.length) p.remove();
      });
      shortenBareUrls(body);
      body.querySelectorAll("[id]").forEach(function (el) {
        el.removeAttribute("id");
      });
      note.appendChild(body);

      sup.insertAdjacentElement("afterend", note);
      ref.setAttribute("aria-controls", note.id);
      ref.setAttribute("aria-expanded", "false");

      notes.push({ note: note, anchor: sup });
      linkHover(ref, note);

      ref.addEventListener("click", function (e) {
        if (WIDE.matches) return; // the note is already visible in the margin
        e.preventDefault();
        var open = note.classList.toggle("is-open");
        ref.setAttribute("aria-expanded", open ? "true" : "false");
      });
    });
  }

  // A link whose text is its own URL wraps over many lines in a 240px note.
  // Show just the domain; the link and its hover title keep the full address.
  // The footnote list at the bottom still shows the full URL.
  function shortenBareUrls(root) {
    root.querySelectorAll("a[href]").forEach(function (a) {
      var text = a.textContent.trim();
      if (!/^https?:\/\//i.test(text)) return;
      var url;
      try { url = new URL(text); } catch (e) { return; }
      var host = url.hostname.replace(/^www\./, "");
      var rest = url.pathname.length > 1 || url.search || url.hash;
      a.textContent = host + (rest ? "/…" : "");
      if (!a.title) a.title = text;
    });
  }

  function linkHover(a, b) {
    function on() { a.classList.add("is-active"); b.classList.add("is-active"); }
    function off() { a.classList.remove("is-active"); b.classList.remove("is-active"); }
    [a, b].forEach(function (el) {
      el.addEventListener("mouseenter", on);
      el.addEventListener("mouseleave", off);
    });
  }

  function layout() {
    main.style.paddingBottom = "";
    if (!WIDE.matches) {
      notes.forEach(function (n) {
        n.note.classList.remove("sidenote-left");
        n.note.style.top = "";
        n.note.style.left = "";
      });
      return;
    }

    // Notes go in the right margin. When the right side is crowded, so that a
    // note would sit well below its reference, it spills to the left margin
    // if it can sit closer to its reference there. Within each side, document
    // order is kept, so notes never swap places.
    var frame = document.body.getBoundingClientRect();
    var floor = { left: -Infinity, right: -Infinity };
    var lowest = -Infinity;

    notes.forEach(function (n) {
      var note = n.note;
      var anchor = n.anchor.getBoundingClientRect().top;
      var right = Math.max(anchor, floor.right);
      var left = Math.max(anchor, floor.left);
      var side = right - anchor > SPILL && left < right ? "left" : "right";
      var y = side === "left" ? left : right;

      note.classList.toggle("sidenote-left", side === "left");
      var parent = note.offsetParent || document.body;
      var origin = parent.getBoundingClientRect();
      var x = side === "left" ? frame.left - GAP - note.offsetWidth : frame.right + GAP;

      note.style.left = (x - origin.left - parent.clientLeft) + "px";
      note.style.top = (y - origin.top - parent.clientTop) + "px";

      var bottom = y + note.offsetHeight;
      floor[side] = bottom + STACK_GAP;
      lowest = Math.max(lowest, bottom);
    });

    // Long notes near the end may hang below the article: make room for them.
    var overhang = lowest - main.getBoundingClientRect().bottom;
    if (overhang > 0) main.style.paddingBottom = Math.ceil(overhang) + "px";
  }

  var pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(function () {
      pending = false;
      layout();
    });
  }

  buildFootnoteSidenotes();
  if (!notes.length) return;

  layout();

  window.addEventListener("resize", schedule);
  window.addEventListener("load", schedule);
  if (WIDE.addEventListener) WIDE.addEventListener("change", schedule);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
  if (window.ResizeObserver) new ResizeObserver(schedule).observe(main);
})();
