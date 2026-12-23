/**
 * The in-page half of paged rendering, shipped inside the HTML as a plain
 * script (no imports, ES2017) so the PDF (Puppeteer) and the live preview
 * (iframe) run exactly the same code. It configures the Paged.js polyfill
 * so it honours the template's inline page breaks and repeats a split
 * table's header row on each page it continues onto, and, once pagination
 * is done:
 *
 *  1. tags each page with its region (`data-page-region`): the region whose
 *     content is on it; a page without content (blank, inserted for a
 *     right-hand start) belongs to the region before it;
 *  2. records the page each block starts on;
 *  3. injects the region's running header/footer bands into the page
 *     margins (from `<template data-band>` in the head), and its watermark
 *     into the sheet (`<template data-watermark-for>`);
 *  4. publishes the `PageLayout` as `window.__pagedLayout` and, inside an
 *     iframe, posts `{ type: "paged:layout", token, layout }` to the parent
 *     (`token` from `PagedHtmlOptions`).
 *
 * `window.__applyPageLabels(labels)` then writes each page's number (from
 * `computePageMap`) into its bands' page-number placeholders.
 */
export const PAGED_RUNTIME = String.raw`
(function () {
  function each(list, fn) { Array.prototype.forEach.call(list, fn); }

  // Paged.js takes forced and avoided breaks from stylesheet rules only;
  // ours are inline (blockProps, styleToCss), so translate them the way its
  // breaks module does: breaks fall between siblings, never at a first child.
  function inlineBreaks() {
    each(document.querySelectorAll("[data-document-view] [style]"), function (el) {
      var before = el.style.getPropertyValue("break-before");
      var after = el.style.getPropertyValue("break-after");
      if (before && before !== "auto" && el.previousElementSibling) {
        el.setAttribute("data-break-before", before);
        el.previousElementSibling.setAttribute("data-next-break-before", before);
      }
      if (after && after !== "auto") {
        el.setAttribute("data-break-after", after);
        if (el.nextElementSibling) el.nextElementSibling.setAttribute("data-previous-break-after", after);
      }
    });
  }

  function collectLayout() {
    var layout = { pages: [], blocks: {} };
    var previous = "";
    each(document.querySelectorAll(".pagedjs_page"), function (page, index) {
      var content = page.querySelector(".pagedjs_page_content [data-region]");
      var hasContent = !!(content && content.querySelector("[data-block-id], [data-region-line]"));
      var region = content ? content.getAttribute("data-region") : previous;
      var blank = page.classList.contains("pagedjs_blank_page") || !hasContent;
      if (blank && previous) region = previous;
      page.setAttribute("data-page-region", region);
      layout.pages.push(blank ? { region: region, blank: true } : { region: region });
      each(page.querySelectorAll("[data-block-id]"), function (el) {
        var id = el.getAttribute("data-block-id");
        if (!(id in layout.blocks)) layout.blocks[id] = index;
      });
      previous = region;
    });
    return layout;
  }

  function injectBands(layout) {
    each(document.querySelectorAll(".pagedjs_page"), function (page, index) {
      var info = layout.pages[index];
      if (!info || info.blank) return;
      each(["header", "footer"], function (kind) {
        var template = document.querySelector('template[data-band="' + kind + '"][data-region="' + info.region + '"]');
        var host = page.querySelector(kind === "header" ? ".pagedjs_margin-top" : ".pagedjs_margin-bottom");
        if (template && host) host.appendChild(template.content.cloneNode(true));
      });
      var mark = document.querySelector('template[data-watermark-for="' + info.region + '"]');
      var sheet = page.querySelector(".pagedjs_sheet");
      if (mark && sheet) sheet.appendChild(mark.content.cloneNode(true));
    });
  }

  window.__applyPageLabels = function (labels) {
    each(document.querySelectorAll(".pagedjs_page"), function (page, index) {
      var label = labels[index] == null ? "" : String(labels[index]);
      each(page.querySelectorAll("[data-band] [data-page-number]"), function (el) { el.textContent = label; });
    });
    window.__pagedLabelled = true;
  };

  // A table that continues onto another page repeats its header row (and
  // keeps its column widths) there. Paged.js rebuilds a split table from a
  // shallow copy, so when the first row of a continuation renders, copy the
  // source table's <colgroup> and <thead> in before the layout measures it.
  function repeatTableHeads() {
    var Paged = window.Paged;
    if (!Paged || !Paged.Handler || !Paged.registerHandlers) return;
    function copyOf(el) {
      var copy = el.cloneNode(true);
      each(copy.querySelectorAll("[id]"), function (x) { x.removeAttribute("id"); });
      return copy;
    }
    class RepeatTableHeads extends Paged.Handler {
      renderNode(clone, node) {
        var el = clone && (clone.nodeType === 1 ? clone : clone.parentElement);
        var table = el && el.closest("table[data-split-from]");
        if (!table || table.querySelector(":scope > thead")) return;
        var source = node && (node.nodeType === 1 ? node : node.parentElement);
        var sourceTable = source && source.closest("table");
        if (!sourceTable) return;
        var head = sourceTable.querySelector(":scope > thead");
        var cols = sourceTable.querySelector(":scope > colgroup");
        var body = table.querySelector(":scope > tbody");
        if (head && body) table.insertBefore(copyOf(head), body);
        if (cols && !table.querySelector(":scope > colgroup")) table.insertBefore(copyOf(cols), table.firstChild);
      }
    }
    Paged.registerHandlers(RepeatTableHeads);
  }

  window.PagedConfig = {
    auto: true,
    before: function () { inlineBreaks(); repeatTableHeads(); },
    after: function () {
      var layout = collectLayout();
      injectBands(layout);
      window.__pagedLayout = layout;
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: "paged:layout", token: window.__pagedToken, layout: layout }, "*");
      }
    }
  };
})();
`;
