(function initCurrentResumeReader(root, factory) {
  const exported = factory();
  if (typeof module === "object" && module.exports) module.exports = exported;
  root.BossCurrentResumeReader = exported;
})(typeof globalThis !== "undefined" ? globalThis : this, () => {
  const SCHEMA_VERSION = "current_resume_text_layer_probe.v1";
  const TEXT_LAYER_SELECTOR = ".textLayer[data-page]";
  const PAGE_CONTAINER_SELECTOR = "[data-page-number]";
  const MAX_TEXT_LAYERS = 200;
  const MAX_SPANS_PER_LAYER = 20000;
  const MAX_RESUME_TEXT_CHARS = 80000;

  function classTokens(element) {
    return new Set(String(element && (element.className || (typeof element.getAttribute === "function" && element.getAttribute("class"))) || "")
      .split(/\s+/)
      .filter(Boolean));
  }

  function hasClass(element, className) {
    return classTokens(element).has(className);
  }

  function integerAttribute(element, name) {
    if (!element || typeof element.getAttribute !== "function") return 0;
    const value = Number.parseInt(String(element.getAttribute(name) || ""), 10);
    return Number.isInteger(value) && value > 0 ? value : 0;
  }

  function hiddenByAncestor(element, windowRef) {
    let cursor = element;
    let depth = 0;
    while (cursor && depth < 80) {
      if (cursor.hidden === true) return true;
      if (typeof cursor.getAttribute === "function" && cursor.getAttribute("aria-hidden") === "true") return true;
      if (windowRef && typeof windowRef.getComputedStyle === "function") {
        try {
          const style = windowRef.getComputedStyle(cursor);
          if (style && (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse")) return true;
        } catch (_error) {
          // A cross-realm ancestor can reject style inspection; the layer's own geometry remains authoritative.
        }
      }
      cursor = cursor.parentElement;
      depth += 1;
    }
    return false;
  }

  function isRenderedLayer(element, windowRef) {
    if (!element || element.isConnected === false || hiddenByAncestor(element, windowRef)) return false;
    if (typeof element.getBoundingClientRect !== "function") return true;
    try {
      const rect = element.getBoundingClientRect();
      return Number(rect && rect.width) > 0 && Number(rect && rect.height) > 0;
    } catch (_error) {
      return false;
    }
  }

  function underMarkedContent(element) {
    let cursor = element;
    let depth = 0;
    while (cursor && depth < 40) {
      if (hasClass(cursor, "markedContent")) return true;
      cursor = cursor.parentElement;
      depth += 1;
    }
    return false;
  }

  function safeQueryAll(root, selector) {
    if (!root || typeof root.querySelectorAll !== "function") return [];
    try {
      return Array.from(root.querySelectorAll(selector) || []);
    } catch (_error) {
      return [];
    }
  }

  function characterCount(value) {
    return Array.from(String(value || "").replace(/\s+/g, "")).length;
  }

  function baseResult(overrides = {}) {
    return {
      schema_version: SCHEMA_VERSION,
      ok: false,
      should_respond: false,
      status: "CURRENT_RESUME_TEXT_LAYER_NOT_FOUND",
      rendered_page_count: 0,
      declared_page_count: 0,
      page_numbers: [],
      missing_page_numbers: [],
      text_layer_count: 0,
      readable_span_count: 0,
      readable_character_count: 0,
      line_break_count: 0,
      excluded_watermark_span_count: 0,
      completeness_status: "UNKNOWN",
      metrics_truncated: false,
      raw_text_exported: false,
      storage_written: false,
      ai_called: false,
      page_action_performed: false,
      ...overrides,
    };
  }

  function probeCurrentResumeTextLayer(documentRef, windowRef) {
    const layers = safeQueryAll(documentRef, TEXT_LAYER_SELECTOR)
      .filter((layer) => isRenderedLayer(layer, windowRef))
      .slice(0, MAX_TEXT_LAYERS);
    if (!layers.length) return baseResult();

    const pageNumbers = layers.map((layer) => integerAttribute(layer, "data-page")).filter(Boolean);
    const uniquePageNumbers = [...new Set(pageNumbers)].sort((left, right) => left - right);
    if (pageNumbers.length !== layers.length || uniquePageNumbers.length !== pageNumbers.length) {
      return baseResult({
        should_respond: true,
        status: "CURRENT_RESUME_MULTIPLE_TEXT_LAYER_DOCUMENTS",
        text_layer_count: layers.length,
        rendered_page_count: uniquePageNumbers.length,
        page_numbers: uniquePageNumbers,
      });
    }

    let readableSpanCount = 0;
    let readableCharacterCount = 0;
    let lineBreakCount = 0;
    let excludedWatermarkSpanCount = 0;
    let metricsTruncated = false;
    layers.forEach((layer) => {
      const allSpans = safeQueryAll(layer, 'span[role="presentation"]');
      if (allSpans.length > MAX_SPANS_PER_LAYER) metricsTruncated = true;
      allSpans.slice(0, MAX_SPANS_PER_LAYER).forEach((span) => {
        if (underMarkedContent(span)) {
          excludedWatermarkSpanCount += 1;
          return;
        }
        const count = characterCount(span.textContent);
        if (!count) return;
        readableSpanCount += 1;
        readableCharacterCount += count;
      });
      lineBreakCount += safeQueryAll(layer, 'br[role="presentation"]')
        .filter((lineBreak) => !underMarkedContent(lineBreak)).length;
    });

    if (!readableCharacterCount) {
      return baseResult({
        should_respond: true,
        status: "CURRENT_RESUME_TEXT_LAYER_EMPTY",
        text_layer_count: layers.length,
        rendered_page_count: uniquePageNumbers.length,
        page_numbers: uniquePageNumbers,
        excluded_watermark_span_count: excludedWatermarkSpanCount,
        metrics_truncated: metricsTruncated,
      });
    }

    const declaredNumbers = [...new Set(safeQueryAll(documentRef, PAGE_CONTAINER_SELECTOR)
      .map((page) => integerAttribute(page, "data-page-number"))
      .filter(Boolean))].sort((left, right) => left - right);
    const renderedSet = new Set(uniquePageNumbers);
    const missingPageNumbers = declaredNumbers.filter((page) => !renderedSet.has(page));
    const declaredPageCount = declaredNumbers.length;
    let status = "CURRENT_RESUME_TEXT_LAYER_READABLE_COMPLETENESS_UNKNOWN";
    let completenessStatus = "UNKNOWN";
    if (declaredPageCount && missingPageNumbers.length) {
      status = "CURRENT_RESUME_PARTIAL_PAGES_ONLY";
      completenessStatus = "PARTIAL";
    } else if (declaredPageCount) {
      status = "CURRENT_RESUME_TEXT_LAYER_READABLE";
      completenessStatus = "COMPLETE";
    }

    return baseResult({
      ok: true,
      should_respond: true,
      status,
      rendered_page_count: uniquePageNumbers.length,
      declared_page_count: declaredPageCount,
      page_numbers: uniquePageNumbers,
      missing_page_numbers: missingPageNumbers,
      text_layer_count: layers.length,
      readable_span_count: readableSpanCount,
      readable_character_count: readableCharacterCount,
      line_break_count: lineBreakCount,
      excluded_watermark_span_count: excludedWatermarkSpanCount,
      completeness_status: completenessStatus,
      metrics_truncated: metricsTruncated,
    });
  }

  function normalizeExtractedText(value) {
    return String(value || "")
      .replace(/\u0000/g, "")
      .replace(/\r\n?/g, "\n")
      .replace(/[\t\f\v]+/g, " ")
      .replace(/[ ]+\n/g, "\n")
      .replace(/\n{4,}/g, "\n\n\n")
      .trim();
  }

  function readCurrentResumeText(documentRef, windowRef) {
    const probe = probeCurrentResumeTextLayer(documentRef, windowRef);
    const base = {
      ...probe,
      schema_version: "current_resume_text_read.v1",
      ok: false,
      raw_text_exported: false,
      text_truncated: false,
    };
    if (!probe || probe.should_respond !== true || probe.completeness_status !== "COMPLETE" || probe.ok !== true) {
      return base;
    }

    const layers = safeQueryAll(documentRef, TEXT_LAYER_SELECTOR)
      .filter((layer) => isRenderedLayer(layer, windowRef))
      .slice(0, MAX_TEXT_LAYERS)
      .sort((left, right) => integerAttribute(left, "data-page") - integerAttribute(right, "data-page"));
    const pageTexts = layers.map((layer) => {
      const chunks = [];
      safeQueryAll(layer, 'span[role="presentation"], br[role="presentation"]')
        .slice(0, MAX_SPANS_PER_LAYER * 2)
        .forEach((node) => {
          if (underMarkedContent(node)) return;
          if (String(node.tagName || "").toUpperCase() === "BR") {
            chunks.push("\n");
            return;
          }
          chunks.push(String(node.textContent || ""));
        });
      return normalizeExtractedText(chunks.join(""));
    });
    const fullText = normalizeExtractedText(pageTexts.join("\n"));
    const text = fullText.slice(0, MAX_RESUME_TEXT_CHARS);
    if (!text) {
      return {
        ...base,
        status: "CURRENT_RESUME_TEXT_LAYER_EMPTY",
      };
    }
    return {
      ...base,
      ok: true,
      status: "CURRENT_RESUME_TEXT_READY",
      raw_text_exported: true,
      text_truncated: fullText.length > text.length,
      text,
    };
  }

  return {
    SCHEMA_VERSION,
    TEXT_LAYER_SELECTOR,
    MAX_RESUME_TEXT_CHARS,
    probeCurrentResumeTextLayer,
    readCurrentResumeText,
  };
});
