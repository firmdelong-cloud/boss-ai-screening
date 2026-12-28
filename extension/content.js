const BOSS_ALLOWED_HOST = "zhipin.com";
const MAX_MESSAGE_BYTES = 64 * 1024;
const CONTENT_BRIDGE_VERSION = "m2a-content-bridge-list-card-resume-probe-v1";
const LIST_ROOT_SELECTOR = "#recommend-list";

function isTopFrame() {
  try {
    return window.self === window.top;
  } catch (_error) {
    return false;
  }
}

function safeString(value, limit = 160) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length > limit ? text.slice(0, limit) : text;
}

function isAllowedBossOrigin() {
  return window.location.protocol === "https:"
    && (window.location.hostname === BOSS_ALLOWED_HOST || window.location.hostname.endsWith(`.${BOSS_ALLOWED_HOST}`));
}

function currentPageIdentity() {
  const hasCurrentList = hasCurrentCandidateList();
  return {
    schema_version: "boss_page_identity.v1",
    origin: window.location.origin,
    host: window.location.hostname,
    title: safeString(document.title, 120),
    page_kind: "candidate_list_or_unknown",
    is_top_frame: isTopFrame(),
    has_recommend_list_root: hasRecommendListRoot(),
    has_current_candidate_list: hasCurrentList,
  };
}

function readerAvailable() {
  return !!(window.BossListCardReader && typeof window.BossListCardReader.readLoadedCandidateListCards === "function");
}

function currentResumeReaderAvailable() {
  return !!(window.BossCurrentResumeReader
    && typeof window.BossCurrentResumeReader.probeCurrentResumeTextLayer === "function");
}

function currentResumeTextReaderAvailable() {
  return !!(window.BossCurrentResumeReader
    && typeof window.BossCurrentResumeReader.readCurrentResumeText === "function");
}

function hasRecommendListRoot() {
  try {
    return !!(document && typeof document.querySelector === "function" && document.querySelector(LIST_ROOT_SELECTOR));
  } catch (_error) {
    return false;
  }
}

function hasCurrentCandidateList() {
  try {
    return !!(readerAvailable()
      && typeof window.BossListCardReader.hasCurrentCandidateList === "function"
      && window.BossListCardReader.hasCurrentCandidateList(document, window));
  } catch (_error) {
    return false;
  }
}

function frameMayAnswerReadiness() {
  return hasCurrentCandidateList();
}

function readonlyReadiness() {
  const readyState = String(document.readyState || "unknown");
  const supported = readerAvailable() && readyState !== "loading";
  return {
    schema_version: "readonly_readiness.v1",
    content_bridge_version: CONTENT_BRIDGE_VERSION,
    document_ready_state: readyState,
    is_top_frame: isTopFrame(),
    has_recommend_list_root: hasRecommendListRoot(),
    has_current_candidate_list: hasCurrentCandidateList(),
    supported_frame_ready: supported,
    supported_candidate_list_reader: supported,
    scanner_available: false,
    text_exported: false,
    dom_exported: false,
    storage_exported: false,
  };
}

function validateContentMessage(message) {
  if (!message || typeof message !== "object") return "MESSAGE_NOT_OBJECT";
  if (message.schema_version !== "extension_message.v1") return "INVALID_MESSAGE_SCHEMA";
  if (message.sender !== "background") return "INVALID_MESSAGE_SENDER";
  if (!["PAGE_IDENTITY", "READINESS_PROBE", "PROBE_CURRENT_RESUME_TEXT_LAYER", "READ_CURRENT_RESUME_TEXT"].includes(message.type)) {
    return "UNKNOWN_MESSAGE_TYPE";
  }
  if (JSON.stringify(message).length > MAX_MESSAGE_BYTES) return "MESSAGE_TOO_LARGE";
  if (!isAllowedBossOrigin()) return "UNSUPPORTED_ORIGIN";
  return "";
}

function normalizeCurrentResumeProbeForTransport(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  if (source.schema_version !== "current_resume_text_layer_probe.v1") return null;
  const statuses = new Set([
    "CURRENT_RESUME_TEXT_LAYER_READABLE",
    "CURRENT_RESUME_TEXT_LAYER_READABLE_COMPLETENESS_UNKNOWN",
    "CURRENT_RESUME_PARTIAL_PAGES_ONLY",
    "CURRENT_RESUME_TEXT_LAYER_EMPTY",
    "CURRENT_RESUME_MULTIPLE_TEXT_LAYER_DOCUMENTS",
  ]);
  const status = statuses.has(source.status) ? source.status : "CURRENT_RESUME_TEXT_LAYER_PROBE_FAILED";
  const boundedInteger = (value, maximum = 1000000) => {
    const number = Number(value);
    return Number.isInteger(number) && number >= 0 ? Math.min(number, maximum) : 0;
  };
  const pageNumbers = (value) => [...new Set((Array.isArray(value) ? value : [])
    .map((item) => boundedInteger(item, 10000))
    .filter((item) => item > 0))]
    .sort((left, right) => left - right)
    .slice(0, 200);
  return {
    schema_version: "current_resume_text_layer_probe.v1",
    ok: source.ok === true && [
      "CURRENT_RESUME_TEXT_LAYER_READABLE",
      "CURRENT_RESUME_TEXT_LAYER_READABLE_COMPLETENESS_UNKNOWN",
      "CURRENT_RESUME_PARTIAL_PAGES_ONLY",
    ].includes(status),
    status,
    rendered_page_count: boundedInteger(source.rendered_page_count, 200),
    declared_page_count: boundedInteger(source.declared_page_count, 200),
    page_numbers: pageNumbers(source.page_numbers),
    missing_page_numbers: pageNumbers(source.missing_page_numbers),
    text_layer_count: boundedInteger(source.text_layer_count, 200),
    readable_span_count: boundedInteger(source.readable_span_count),
    readable_character_count: boundedInteger(source.readable_character_count, 10000000),
    line_break_count: boundedInteger(source.line_break_count),
    excluded_watermark_span_count: boundedInteger(source.excluded_watermark_span_count),
    completeness_status: ["COMPLETE", "PARTIAL", "UNKNOWN"].includes(source.completeness_status)
      ? source.completeness_status
      : "UNKNOWN",
    metrics_truncated: source.metrics_truncated === true,
    raw_text_exported: false,
    storage_written: false,
    ai_called: false,
    page_action_performed: false,
  };
}

function probeCurrentResumeTextLayer(sendResponse) {
  if (!currentResumeReaderAvailable()) return false;
  try {
    const rawProbe = window.BossCurrentResumeReader.probeCurrentResumeTextLayer(document, window);
    if (!rawProbe || rawProbe.should_respond !== true) return false;
    const probe = normalizeCurrentResumeProbeForTransport(rawProbe);
    if (!probe) {
      sendResponse({ ok: false, error_code: "CURRENT_RESUME_TEXT_LAYER_PROBE_FAILED" });
      return false;
    }
    sendResponse({
      ok: probe.ok === true,
      error_code: probe.ok === true ? "" : String(probe.status || "CURRENT_RESUME_TEXT_LAYER_PROBE_FAILED"),
      current_resume_probe: probe,
    });
  } catch (_error) {
    sendResponse({ ok: false, error_code: "CURRENT_RESUME_TEXT_LAYER_PROBE_FAILED" });
  }
  return false;
}

function normalizeCurrentResumeTextForTransport(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  if (source.schema_version !== "current_resume_text_read.v1") return null;
  const status = String(source.status || "CURRENT_RESUME_TEXT_READ_FAILED");
  const mappedProbeStatus = status === "CURRENT_RESUME_TEXT_READY"
    ? "CURRENT_RESUME_TEXT_LAYER_READABLE"
    : status;
  const metrics = normalizeCurrentResumeProbeForTransport({
    ...source,
    schema_version: "current_resume_text_layer_probe.v1",
    status: mappedProbeStatus,
  });
  if (!metrics) return null;
  const text = typeof source.text === "string" ? source.text.slice(0, 80000) : "";
  const complete = source.ok === true
    && source.completeness_status === "COMPLETE"
    && status === "CURRENT_RESUME_TEXT_READY"
    && source.raw_text_exported === true
    && text.length > 0;
  return {
    ...metrics,
    schema_version: "current_resume_text_read.v1",
    ok: complete,
    status,
    raw_text_exported: complete,
    text_truncated: source.text_truncated === true,
    ...(complete ? { text } : {}),
  };
}

function readCurrentResumeText(sendResponse) {
  if (!currentResumeTextReaderAvailable()) return false;
  try {
    const raw = window.BossCurrentResumeReader.readCurrentResumeText(document, window);
    if (!raw || raw.should_respond !== true) return false;
    const currentResumeText = normalizeCurrentResumeTextForTransport(raw);
    if (!currentResumeText) {
      sendResponse({ ok: false, error_code: "CURRENT_RESUME_TEXT_READ_FAILED" });
      return false;
    }
    sendResponse({
      ok: currentResumeText.ok === true,
      error_code: currentResumeText.ok === true ? "" : currentResumeText.status,
      current_resume_text: currentResumeText,
    });
  } catch (_error) {
    sendResponse({ ok: false, error_code: "CURRENT_RESUME_TEXT_READ_FAILED" });
  }
  return false;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const validationError = validateContentMessage(message);
  if (validationError) {
    if (message && message.type === "PAGE_IDENTITY") {
      sendResponse({ ok: false, error_code: validationError, page_identity: currentPageIdentity() });
      return false;
    }
    return false;
  }
  if (message.type === "PAGE_IDENTITY") {
    sendResponse({ ok: true, page_identity: currentPageIdentity() });
    return false;
  }
  if (message.type === "READINESS_PROBE") {
    if (!frameMayAnswerReadiness()) {
      return false;
    }
    const readiness = readonlyReadiness();
    sendResponse({
      ok: readiness.supported_frame_ready === true,
      error_code: readiness.supported_frame_ready === true ? "" : "LIST_CARD_READER_NOT_READY",
      readiness,
      page_identity: currentPageIdentity(),
    });
    return false;
  }
  if (message.type === "PROBE_CURRENT_RESUME_TEXT_LAYER") {
    return probeCurrentResumeTextLayer(sendResponse);
  }
  if (message.type === "READ_CURRENT_RESUME_TEXT") {
    return readCurrentResumeText(sendResponse);
  }
  return false;
});
