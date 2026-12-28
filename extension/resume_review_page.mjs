import { readResumeFile } from "./resume_document_reader.mjs";

const Core = globalThis.BossResumeReviewCore;
const Storage = globalThis.BossResumeReviewStorage;
const Protocol = globalThis.BossMessageProtocol;
const library = Storage.createLibrary();

const fields = Object.fromEntries([
  "providerStatus", "openLibrarySettings", "libraryStatus", "unlockLibrary", "librarySearch", "resumeList", "emptyLibrary",
  "selectionStatus", "removeSelectedFromWorkbench", "dropZone", "chooseResumeFiles", "resumeFiles", "localDisplayName", "candidateLinkSelect",
  "pastedResumeText", "saveImportedResume", "addPastedResume", "importFeedback", "previewMeta", "resumePreview",
  "analysisModeHint", "analysisRunStatus", "jobProfileSelect", "saveAnalysisResult", "runAnalysis", "rerunAnalysis",
  "cacheStatus", "analysisFeedback", "analysisResult", "exportAnalysisHtml", "exportRankingCsv",
  "librarySetupDialog", "librarySetupForm", "setupPasswordFields", "setupPassword", "setupPasswordConfirm", "setupFeedback",
  "cancelLibrarySetup", "unlockDialog", "unlockForm", "unlockPassword", "unlockFeedback", "cancelUnlock",
  "librarySettingsDialog", "librarySettingsForm", "retentionDays", "switchPasswordFields", "switchPassword",
  "switchPasswordConfirm", "settingsFeedback", "cancelLibrarySettings",
].map((id) => [id, document.getElementById(id)]));

const modeButtons = [...document.querySelectorAll("[data-mode]")];
const state = {
  mode: Core.MODES.DEEP,
  context: null,
  provider: null,
  library_status: { initialized: false, mode: "", unlocked: false },
  library_settings: Storage.defaultSettings(),
  library_entries: [],
  ephemeral_entries: [],
  selected_ids: new Set(),
  preview_id: "",
  analysis_in_flight: false,
  analysis: null,
  analysis_candidate_map: {},
  analysis_cache_key: "",
  in_memory_cache: new Map(),
  pending_setup_resolve: null,
  pending_unlock_resolve: null,
};

const MODE_HINTS = Object.freeze({
  [Core.MODES.DEEP]: "单份完整简历的深入分析",
  [Core.MODES.RANK]: "对多份简历采用统一标准择优排序",
  [Core.MODES.COMPARE]: "对两份简历进行客观对比",
});

const ERROR_TEXT = Object.freeze({
  RESUME_FILE_INVALID: "无法读取所选文件。",
  RESUME_FILE_TYPE_UNSUPPORTED: "仅支持 PDF、DOCX 和 TXT。图片简历请先处理成可复制的纯文字。",
  RESUME_FILE_TOO_LARGE: "单个文件不能超过 12 MB。",
  RESUME_PDF_TEXT_NOT_FOUND: "PDF 中没有可提取文字，可能是扫描件。请先处理成可复制的纯文字。",
  RESUME_DOCX_READER_UNAVAILABLE: "DOCX 读取组件未能加载。",
  RESUME_DOCX_TEXT_NOT_FOUND: "DOCX 中没有足够的可读文字。",
  RESUME_TEXT_INSUFFICIENT: "简历文字过少，无法进行分析。",
  RESUME_LIBRARY_TEXT_MISSING: "没有可保存的简历文字。",
  RESUME_LIBRARY_DUPLICATE: "该简历内容已存在于本地简历库。",
  RESUME_LIBRARY_PASSWORD_TOO_SHORT: "本地解锁密码至少需要 8 个字符。",
  RESUME_LIBRARY_PASSWORD_INCORRECT: "解锁密码不正确。",
  RESUME_LIBRARY_LOCKED: "请先解锁简历库。",
  RESUME_REVIEW_DEEP_REQUIRES_ONE: "深入分析需要选择 1 份简历。",
  RESUME_REVIEW_COMPARE_REQUIRES_TWO: "对比需要选择 2 份简历。",
  RESUME_REVIEW_RANK_REQUIRES_TWO: "择优至少需要选择 2 份简历。",
  RESUME_REVIEW_TOO_MANY_RESUMES: "本次选择的简历数量超过当前模式上限。",
  RESUME_REVIEW_PRIVACY_CHECK_FAILED: "本地脱敏检查未通过，请检查姓名、电话、邮箱、证件号、详细住址和年龄信息。",
  RESUME_REVIEW_AI_PROVIDER_NOT_CONFIGURED: "尚未配置可用的 AI 服务，请先打开「筛选设置」配置服务。",
  RESUME_REVIEW_ALREADY_RUNNING: "已有一项简历分析正在运行。",
  RESUME_REVIEW_AI_AUTH_FAILED: "AI 服务鉴权失败，请检查 API Key。",
  RESUME_REVIEW_AI_BALANCE_OR_QUOTA_ERROR: "AI 服务余额或额度不足。",
  RESUME_REVIEW_AI_RATE_LIMITED: "AI 服务请求过于频繁，请稍后重试。",
  RESUME_REVIEW_AI_TIMEOUT: "AI 服务响应超时。",
  RESUME_REVIEW_AI_NETWORK_ERROR: "无法连接 AI 服务。",
  RESUME_REVIEW_AI_HTTP_ERROR: "AI 服务返回异常状态。",
  RESUME_REVIEW_AI_EMPTY_RESPONSE: "AI 服务本次没有返回可用内容，请稍后重新分析。",
  RESUME_REVIEW_AI_EMPTY_RESPONSE_AFTER_RETRY: "AI 服务连续两次没有返回可用内容，请稍后再试。",
  RESUME_REVIEW_AI_INVALID_ENVELOPE: "AI 服务返回了无法识别的响应，本次结果未保存。",
  RESUME_REVIEW_AI_RESULT_INCOMPLETE: "AI 服务返回内容被截断，请稍后重新分析。",
  RESUME_REVIEW_AI_RESULT_INCOMPLETE_AFTER_RETRY: "AI 服务连续两次未能返回完整结果，请稍后再试。",
  RESUME_REVIEW_AI_CONTENT_FILTERED: "AI 服务未返回可用内容，本次结果未保存。",
  RESUME_REVIEW_AI_RESOURCE_UNAVAILABLE: "AI 服务当前资源不足，请稍后再试。",
  RESUME_REVIEW_AI_TOOL_CALL_UNSUPPORTED: "AI 服务返回了不支持的工具调用，本次结果未保存。",
  RESUME_REVIEW_AI_REPAIR_INCOMPLETE: "AI 返回格式修复仍不完整，本次结果未保存。",
  RESUME_REVIEW_RESPONSE_INVALID_JSON: "AI 返回不是合法 JSON。",
  RESUME_REVIEW_RESPONSE_NOT_OBJECT: "AI 返回不是可识别的简历分析对象。",
  RESUME_REVIEW_RESPONSE_SCHEMA_MISMATCH: "AI 返回协议不匹配。",
  RESUME_REVIEW_RESPONSE_CANDIDATES_INVALID: "AI 返回缺少完整候选人分析列表。",
  RESUME_REVIEW_RESPONSE_CANDIDATE_REF_INVALID: "AI 返回的匿名候选人编号不匹配。",
  RESUME_REVIEW_RESPONSE_SCORE_INVALID: "AI 返回的岗位匹配分不是 0 至 100 的整数。",
  RESUME_REVIEW_RESPONSE_JOB_SCORE_MISSING: "AI 返回缺少岗位匹配分。",
  RESUME_REVIEW_RESPONSE_SUMMARY_MISSING: "AI 返回缺少候选人分析摘要。",
  RESUME_REVIEW_RESPONSE_RANKING_INVALID: "AI 返回的择优排名结构不完整。",
  RESUME_REVIEW_RESPONSE_RANKING_SCORE_MISMATCH: "AI 返回的排名分与候选人岗位匹配分不一致。",
  RESUME_REVIEW_RESPONSE_COMPARISON_INVALID: "AI 返回的简历对比结构不完整。",
  RESUME_LIBRARY_FEATURE_DISABLED: "简历库功能当前未开启。",
  RESUME_LIBRARY_IMPORT_HANDOFF_INVALID: "导入令牌无效，请从「完整简历分析」 重新导入。",
  RESUME_LIBRARY_IMPORT_HANDOFF_NOT_FOUND: "本次导入已失效或已被使用，请从「完整简历分析」 重新导入。",
});

const PRIVACY_FINDING_LABELS = Object.freeze({
  phone: "电话号码",
  email: "邮箱",
  identity_document: "身份证件信息",
  address: "详细住址",
  name: "姓名",
  age: "年龄",
  other_sensitive: "性别、婚育或健康等信息",
  photo: "照片",
  education_level: "学历层级",
});

function privacyFindingText(value) {
  const source = value && typeof value === "object" ? value : {};
  const findings = Array.isArray(source.output_advisories) ? source.output_advisories : source.privacy_findings;
  const labels = [...new Set((Array.isArray(findings) ? findings : [])
    .map((item) => PRIVACY_FINDING_LABELS[String(item || "")])
    .filter(Boolean))];
  return labels.join("、");
}

function outputAdvisoryText(result) {
  const findingText = privacyFindingText(result);
  return findingText
    ? `观察提示：AI 结果提及了${findingText}。结果已按你的观察设置展示；插件不会据此执行自动动作，请人工核对其是否影响结论。`
    : "";
}

function errorText(errorOrCode, fallback = "操作失败") {
  const source = errorOrCode && typeof errorOrCode === "object" ? errorOrCode : {};
  const code = typeof errorOrCode === "string" ? errorOrCode : String(source.error_code || source.code || source.message || "");
  return ERROR_TEXT[code] || fallback;
}

function errorTextWithDetail(errorOrCode, fallback = "操作失败") {
  const primary = errorText(errorOrCode, fallback);
  const source = errorOrCode && typeof errorOrCode === "object" ? errorOrCode : {};
  const detailCode = String(source.validation_error || "");
  if (!detailCode || detailCode === String(source.error_code || "")) return primary;
  const detail = ERROR_TEXT[detailCode] || detailCode;
  return `${primary} 具体原因：${detail}`;
}

function setFeedback(element, message, kind = "info") {
  if (!element) return;
  element.textContent = message || "";
  element.className = `feedback ${kind === "error" ? "error" : (kind === "warning" ? "warning" : "")}`.trim();
  element.hidden = !message;
}

function createElement(tag, className = "", text = "") {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function send(type, payload = {}) {
  return new Promise((resolve) => {
    try {
      const message = Protocol.makeMessage(type, "resume_review", payload);
      const maybePromise = chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) resolve({ ok: false, error_code: "BACKGROUND_UNAVAILABLE" });
        else resolve(response || { ok: false, error_code: "EMPTY_BACKGROUND_RESPONSE" });
      });
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.then((response) => resolve(response || { ok: false, error_code: "EMPTY_BACKGROUND_RESPONSE" }), () => resolve({ ok: false, error_code: "BACKGROUND_UNAVAILABLE" }));
      }
    } catch (_error) {
      resolve({ ok: false, error_code: "BACKGROUND_UNAVAILABLE" });
    }
  });
}

function allEntries() {
  return [...state.ephemeral_entries, ...state.library_entries];
}

function entryById(id) {
  return allEntries().find((entry) => entry.id === id) || null;
}

function selectedEntries() {
  return [...state.selected_ids].map(entryById).filter(Boolean);
}

function localDate(value) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString("zh-CN") : "";
}

function expiryLabel(entry) {
  if (!entry.persisted) return "仅本次页面";
  if (entry.pinned) return "永久保留";
  return entry.expires_at ? `保存至 ${localDate(entry.expires_at)}` : "永不自动删除";
}

function currentJobContext() {
  const key = fields.jobProfileSelect.value;
  const profile = state.context && Array.isArray(state.context.job_profiles)
    ? state.context.job_profiles.find((item) => item.profile_key === key)
    : null;
  if (!profile) return Core.normalizeJobContext({});
  const settings = profile.settings || {};
  const job = settings.job_profile || {};
  const policy = settings.screening_policy || {};
  return Core.normalizeJobContext({
    profile_key: profile.profile_key,
    profile_name: profile.profile_name,
    job_config_version: profile.updated_at || profile.profile_key,
    job_title: job.title,
    locations: policy.locations,
    target_keywords: policy.expected_title_keywords,
    job_requirements: Array.isArray(job.must_have) ? job.must_have.join("；") : job.must_have,
  });
}

function defaultNameFromFilename(filename) {
  const base = String(filename || "").replace(/\.[^.]+$/, "").replace(/(?:的)?简历(?:完整版|最新版)?/g, "").trim();
  return base.slice(0, 120) || "未命名候选人";
}

function temporaryId() {
  return globalThis.crypto && typeof globalThis.crypto.randomUUID === "function"
    ? `temp-${globalThis.crypto.randomUUID()}`
    : `temp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function selectionError() {
  return Core.modeSelectionError(state.mode, state.selected_ids.size);
}

function updateSelectionControls() {
  const selected = selectedEntries();
  const error = selectionError();
  fields.selectionStatus.textContent = error ? errorText(error) : `已选择 ${selected.length} 份简历`;
  fields.runAnalysis.disabled = state.analysis_in_flight || Boolean(error) || !state.provider || state.provider.configured !== true;
  fields.rerunAnalysis.disabled = fields.runAnalysis.disabled || !state.analysis;
  fields.removeSelectedFromWorkbench.disabled = !state.preview_id || !state.selected_ids.has(state.preview_id);
  fields.saveAnalysisResult.disabled = selected.length === 0;
  if (!selected.length) fields.saveAnalysisResult.checked = false;
}

function renderProvider() {
  const provider = state.provider;
  const configured = provider && provider.configured === true;
  fields.providerStatus.textContent = configured
    ? `${provider.provider || provider.provider_name || "AI 服务"} · ${provider.model_identifier || "已配置"}`
    : "AI 服务未配置，可在「筛选设置」中配置";
  fields.providerStatus.className = `status-indicator ${configured ? "ready" : "error"}`;
}

function renderJobProfiles() {
  const previous = fields.jobProfileSelect.value;
  fields.jobProfileSelect.replaceChildren();
  const empty = createElement("option", "", "不使用岗位，仅做通用分析");
  empty.value = "";
  fields.jobProfileSelect.append(empty);
  const profiles = state.context && Array.isArray(state.context.job_profiles) ? state.context.job_profiles : [];
  profiles.forEach((profile) => {
    const option = createElement("option", "", profile.profile_name || (profile.settings && profile.settings.job_profile && profile.settings.job_profile.title) || "未命名岗位");
    option.value = profile.profile_key;
    fields.jobProfileSelect.append(option);
  });
  const preferred = profiles.some((item) => item.profile_key === previous)
    ? previous
    : (state.context && state.context.active_job_profile_key || "");
  fields.jobProfileSelect.value = profiles.some((item) => item.profile_key === preferred) ? preferred : "";
}

function renderCandidateLinks() {
  fields.candidateLinkSelect.replaceChildren();
  const empty = createElement("option", "", "不关联");
  empty.value = "";
  fields.candidateLinkSelect.append(empty);
  const candidates = state.context && Array.isArray(state.context.current_candidates) ? state.context.current_candidates : [];
  candidates.forEach((candidate) => {
    const option = createElement("option", "", candidate.display_name);
    option.value = candidate.session_candidate_key;
    fields.candidateLinkSelect.append(option);
  });
}

function renderLibraryStatus() {
  const status = state.library_status;
  fields.unlockLibrary.hidden = !(status.initialized && !status.unlocked);
  if (!status.initialized) fields.libraryStatus.textContent = "尚未建立；未勾选保存时只在当前页面使用";
  else if (!status.unlocked) fields.libraryStatus.textContent = "隐私模式 · 当前已锁定";
  else fields.libraryStatus.textContent = `${status.mode === Storage.PRIVACY_MODE ? "隐私模式" : "便利模式"} · 默认保存 ${state.library_settings.retention_days === 0 ? "永久" : `${state.library_settings.retention_days} 天`}`;
}

function filteredEntries() {
  const query = String(fields.librarySearch.value || "").trim().toLowerCase();
  return allEntries().filter((entry) => !query || `${entry.display_name} ${entry.source_filename}`.toLowerCase().includes(query));
}

function previewEntry(id) {
  const entry = entryById(id);
  state.preview_id = entry ? id : "";
  fields.resumePreview.textContent = entry ? entry.text : "选择左侧简历后在此查看提取出的文字。";
  fields.previewMeta.textContent = entry ? `${entry.display_name} · ${entry.source_type || "TEXT"} · ${entry.text.length} 字符` : "未选择简历";
  renderResumeList();
  updateSelectionControls();
}

function selectEntry(id, checked) {
  const max = Core.MAX_RESUMES_BY_MODE[state.mode];
  if (checked && state.mode === Core.MODES.DEEP) state.selected_ids.clear();
  if (checked && state.selected_ids.size >= max && !state.selected_ids.has(id)) {
    setFeedback(fields.importFeedback, `当前模式最多选择 ${max} 份简历。`, "warning");
    renderResumeList();
    return;
  }
  if (checked) state.selected_ids.add(id);
  else state.selected_ids.delete(id);
  state.analysis = null;
  state.analysis_cache_key = "";
  fields.saveAnalysisResult.checked = false;
  renderEmptyAnalysis();
  renderResumeList();
  updateSelectionControls();
}

function createResumeRow(entry) {
    const row = createElement("div", `resume-list-item${state.preview_id === entry.id ? " selected" : ""}`);
    row.setAttribute("role", "listitem");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = state.selected_ids.has(entry.id);
    checkbox.setAttribute("aria-label", `选择 ${entry.display_name}`);
    checkbox.addEventListener("change", () => selectEntry(entry.id, checkbox.checked));
    const label = createElement("div", "resume-list-label");
    label.tabIndex = 0;
    label.append(createElement("strong", "", entry.display_name));
    label.append(createElement("small", "", `${entry.source_filename || entry.source_type || "粘贴文本"} · ${expiryLabel(entry)}`));
    label.append(createElement("span", `resume-storage-badge ${entry.persisted ? "saved" : "temporary"}`, entry.persisted ? "已保存" : "当前页面临时"));
    label.addEventListener("click", () => previewEntry(entry.id));
    label.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        previewEntry(entry.id);
      }
    });
    const pin = createElement("button", `pin-button${entry.pinned ? " pinned" : ""}`, entry.pinned ? "★" : "☆");
    pin.type = "button";
    pin.title = entry.persisted
      ? (entry.pinned ? "取消永久保留" : "标记为永久保留")
      : "保存到简历库并标记为永久保留";
    pin.setAttribute("aria-label", pin.title);
    pin.addEventListener("click", () => void togglePin(entry));
    const remove = createElement("button", "pin-button", "×");
    remove.type = "button";
    remove.title = entry.persisted ? "从简历库删除" : "移除临时简历";
    remove.setAttribute("aria-label", `${remove.title}：${entry.display_name}`);
    remove.addEventListener("click", () => void deleteEntry(entry));
    row.append(checkbox, label, pin, remove);
    return row;
}

function appendResumeGroup(title, kind, entries) {
  const group = createElement("section", "resume-group");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", title);
  const heading = createElement("div", "resume-group-heading");
  heading.append(createElement("h3", "", title), createElement("span", "resume-group-count", String(entries.length)));
  group.append(heading);
  if (!entries.length) {
    group.append(createElement("p", "resume-group-empty", kind === "temporary" ? "当前页面没有临时简历" : "简历库中没有匹配项"));
  } else {
    entries.forEach((entry) => group.append(createResumeRow(entry)));
  }
  fields.resumeList.append(group);
}

function renderResumeList() {
  fields.resumeList.replaceChildren();
  const entries = filteredEntries();
  const totalEntries = allEntries();
  fields.emptyLibrary.hidden = entries.length > 0;
  fields.emptyLibrary.textContent = totalEntries.length
    ? "没有匹配当前搜索条件的简历。"
    : "尚无简历。可在中间区域导入文件或粘贴文字。";
  if (!entries.length) return;
  appendResumeGroup("当前页面临时简历", "temporary", entries.filter((entry) => !entry.persisted));
  appendResumeGroup("已保存简历", "saved", entries.filter((entry) => entry.persisted));
}

function replaceEntryIdentity(previousId, nextEntry) {
  if (!previousId || !nextEntry || !nextEntry.id) return;
  if (state.selected_ids.delete(previousId)) state.selected_ids.add(nextEntry.id);
  if (state.preview_id === previousId) state.preview_id = nextEntry.id;
  Object.values(state.analysis_candidate_map || {}).forEach((candidate) => {
    if (candidate && candidate.resume_id === previousId) candidate.resume_id = nextEntry.id;
  });
}

function resumeRecord(entry) {
  return {
    display_name: entry.display_name,
    source_filename: entry.source_filename,
    source_type: entry.source_type,
    text: entry.text,
    linked_candidate_key: entry.linked_candidate_key,
    linked_candidate_label: entry.linked_candidate_label,
  };
}

async function persistEntries(entries) {
  const targets = (Array.isArray(entries) ? entries : []).filter(Boolean);
  if (!targets.length) return { ok: false, error_code: "RESUME_REVIEW_NO_SELECTION" };
  if (!await ensureLibraryReady()) return { ok: false, cancelled: true, error_code: "RESUME_LIBRARY_SETUP_CANCELLED" };
  const persisted = [];
  for (const entry of targets) {
    if (entry.persisted) {
      persisted.push(entryById(entry.id) || entry);
      continue;
    }
    const saved = await library.saveResume(resumeRecord(entry), state.library_settings.retention_days);
    let nextEntry;
    if (!saved.ok && saved.error_code === "RESUME_LIBRARY_DUPLICATE" && saved.existing) nextEntry = { ...saved.existing, persisted: true };
    else if (!saved.ok) throw Object.assign(new Error(saved.error_code), { code: saved.error_code });
    else nextEntry = { ...saved.resume, persisted: true };
    state.ephemeral_entries = state.ephemeral_entries.filter((item) => item.id !== entry.id);
    replaceEntryIdentity(entry.id, nextEntry);
    persisted.push(nextEntry);
  }
  await loadLibraryEntries();
  if (state.preview_id) previewEntry(state.preview_id);
  return { ok: true, entries: persisted.map((entry) => entryById(entry.id) || entry) };
}

async function loadLibraryEntries() {
  state.library_status = await library.status();
  if (!state.library_status.initialized || !state.library_status.unlocked) {
    state.library_entries = [];
    renderLibraryStatus();
    renderResumeList();
    return;
  }
  state.library_settings = await library.settings();
  await library.purgeExpired();
  state.library_entries = (await library.listResumes()).map((entry) => ({ ...entry, persisted: true }));
  const available = new Set(allEntries().map((entry) => entry.id));
  [...state.selected_ids].forEach((id) => { if (!available.has(id)) state.selected_ids.delete(id); });
  if (state.preview_id && !available.has(state.preview_id)) previewEntry("");
  renderLibraryStatus();
  renderResumeList();
  updateSelectionControls();
}

async function togglePin(entry) {
  try {
    let target = entry;
    if (!entry.persisted) {
      const promoted = await persistEntries([entry]);
      if (!promoted.ok) {
        setFeedback(fields.importFeedback, "未建立或解锁简历库；该简历仍仅保留在当前页面。", "warning");
        return;
      }
      [target] = promoted.entries;
    } else {
      if (!await ensureLibraryReady()) {
        setFeedback(fields.importFeedback, "未解锁简历库；未更改永久保留状态。", "warning");
        return;
      }
      target = entryById(entry.id) || entry;
    }
    const nextPinned = target.pinned !== true;
    const toggled = await library.togglePin(target.id, nextPinned, state.library_settings.retention_days);
    if (!toggled.ok) throw Object.assign(new Error(toggled.error_code), { code: toggled.error_code });
    await loadLibraryEntries();
    setFeedback(fields.importFeedback, nextPinned ? "已保存到简历库并标记为永久保留。" : "已取消永久保留，并从现在重新计算默认保存期限。", "info");
  } catch (error) {
    setFeedback(fields.importFeedback, errorText(error), "error");
  }
}

async function deleteEntry(entry) {
  if (!window.confirm(`确定删除“${entry.display_name}”吗？`)) return;
  try {
    if (entry.persisted) await library.deleteResume(entry.id);
    else state.ephemeral_entries = state.ephemeral_entries.filter((item) => item.id !== entry.id);
    state.selected_ids.delete(entry.id);
    if (state.preview_id === entry.id) state.preview_id = "";
    await loadLibraryEntries();
    previewEntry(state.preview_id);
  } catch (error) {
    setFeedback(fields.importFeedback, errorText(error), "error");
  }
}

function openSetupDialog() {
  if (state.pending_setup_resolve) return new Promise((resolve) => resolve(false));
  fields.setupFeedback.hidden = true;
  fields.setupPassword.value = "";
  fields.setupPasswordConfirm.value = "";
  fields.librarySetupDialog.showModal();
  return new Promise((resolve) => { state.pending_setup_resolve = resolve; });
}

function closeSetup(result) {
  if (fields.librarySetupDialog.open) fields.librarySetupDialog.close();
  const resolve = state.pending_setup_resolve;
  state.pending_setup_resolve = null;
  if (resolve) resolve(result === true);
}

function openUnlockDialog() {
  if (state.pending_unlock_resolve) return new Promise((resolve) => resolve(false));
  fields.unlockPassword.value = "";
  fields.unlockFeedback.hidden = true;
  fields.unlockDialog.showModal();
  return new Promise((resolve) => { state.pending_unlock_resolve = resolve; });
}

function closeUnlock(result) {
  if (fields.unlockDialog.open) fields.unlockDialog.close();
  const resolve = state.pending_unlock_resolve;
  state.pending_unlock_resolve = null;
  if (resolve) resolve(result === true);
}

async function ensureLibraryReady() {
  state.library_status = await library.status();
  if (!state.library_status.initialized) {
    const initialized = await openSetupDialog();
    if (!initialized) return false;
  } else if (!state.library_status.unlocked) {
    const unlocked = await openUnlockDialog();
    if (!unlocked) return false;
  }
  await loadLibraryEntries();
  return state.library_status.unlocked;
}

function linkedCandidate() {
  const key = fields.candidateLinkSelect.value;
  const candidates = state.context && Array.isArray(state.context.current_candidates) ? state.context.current_candidates : [];
  return candidates.find((item) => item.session_candidate_key === key) || null;
}

async function addExtractedResume(extracted, displayName, persist) {
  const text = Core.documentText(extracted.text);
  if (text.length < 20) throw Object.assign(new Error("RESUME_TEXT_INSUFFICIENT"), { code: "RESUME_TEXT_INSUFFICIENT" });
  const link = linkedCandidate();
  const raw = {
    display_name: Core.compactText(displayName, 120) || defaultNameFromFilename(extracted.source_filename),
    source_filename: extracted.source_filename || "粘贴文本",
    source_type: extracted.source_type || "TEXT",
    text,
    linked_candidate_key: link ? link.session_candidate_key : "",
    linked_candidate_label: link ? link.display_name : "",
  };
  let entry;
  if (persist) {
    const saved = await library.saveResume(raw, state.library_settings.retention_days);
    if (!saved.ok && saved.error_code === "RESUME_LIBRARY_DUPLICATE" && saved.existing) entry = { ...saved.existing, persisted: true };
    else if (!saved.ok) throw Object.assign(new Error(saved.error_code), { code: saved.error_code });
    else entry = { ...saved.resume, persisted: true };
    await loadLibraryEntries();
  } else {
    entry = {
      ...raw,
      schema_version: Core.LIBRARY_SCHEMA,
      id: temporaryId(),
      content_hash: await library.hashText(text),
      imported_at: new Date().toISOString(),
      pinned: false,
      expires_at: null,
      persisted: false,
    };
    const duplicate = state.ephemeral_entries.find((item) => item.content_hash === entry.content_hash);
    if (duplicate) entry = duplicate;
    else state.ephemeral_entries.unshift(entry);
  }
  selectEntry(entry.id, true);
  previewEntry(entry.id);
  return entry;
}

async function importPersistenceChoice() {
  if (!fields.saveImportedResume.checked) return { persist: false, cancelled: false };
  const ready = await ensureLibraryReady();
  if (ready) return { persist: true, cancelled: false };
  fields.saveImportedResume.checked = false;
  return { persist: false, cancelled: true };
}

async function importFiles(fileList) {
  const files = [...(fileList || [])];
  if (!files.length) return;
  setFeedback(fields.importFeedback, `正在读取 ${files.length} 个文件...`, "info");
  let added = 0;
  const errors = [];
  let persistence;
  try {
    persistence = await importPersistenceChoice();
  } catch (error) {
    setFeedback(fields.importFeedback, errorText(error), "error");
    return;
  }
  for (const file of files) {
    try {
      const extracted = await readResumeFile(file);
      const displayName = files.length === 1 && fields.localDisplayName.value.trim()
        ? fields.localDisplayName.value.trim()
        : defaultNameFromFilename(file.name);
      await addExtractedResume(extracted, displayName, persistence.persist);
      added += 1;
    } catch (error) {
      errors.push(`${file.name}：${errorText(error)}`);
    }
  }
  fields.resumeFiles.value = "";
  const storageNote = persistence.cancelled && added ? " 未建立简历库，已仅保留在当前页面。" : "";
  setFeedback(fields.importFeedback, errors.length ? `已添加 ${added} 份；${errors.join("；")}${storageNote}` : `已添加 ${added} 份简历。${storageNote}`, errors.length || persistence.cancelled ? "warning" : "info");
  renderResumeList();
  updateSelectionControls();
}

async function addPastedResume() {
  const text = fields.pastedResumeText.value;
  try {
    if (Core.documentText(text).length < 20) throw Object.assign(new Error("RESUME_TEXT_INSUFFICIENT"), { code: "RESUME_TEXT_INSUFFICIENT" });
    const persistence = await importPersistenceChoice();
    await addExtractedResume({ text, source_type: "PASTED_TEXT", source_filename: "粘贴文本" }, fields.localDisplayName.value, persistence.persist);
    fields.pastedResumeText.value = "";
    setFeedback(fields.importFeedback, persistence.cancelled ? "已添加粘贴的简历文字；未建立简历库，仅保留在当前页面。" : "已添加粘贴的简历文字。", persistence.cancelled ? "warning" : "info");
  } catch (error) {
    setFeedback(fields.importFeedback, errorText(error), "error");
  }
}

function setMode(mode) {
  if (!Object.values(Core.MODES).includes(mode)) return;
  state.mode = mode;
  modeButtons.forEach((button) => button.setAttribute("aria-pressed", button.dataset.mode === mode ? "true" : "false"));
  fields.analysisModeHint.textContent = MODE_HINTS[mode];
  fields.exportRankingCsv.hidden = mode !== Core.MODES.RANK;
  const max = mode === Core.MODES.DEEP ? 1 : mode === Core.MODES.COMPARE ? 2 : 12;
  if (state.selected_ids.size > max) state.selected_ids = new Set([...state.selected_ids].slice(0, max));
  state.analysis = null;
  state.analysis_cache_key = "";
  fields.saveAnalysisResult.checked = false;
  renderEmptyAnalysis();
  renderResumeList();
  updateSelectionControls();
}

function cacheExpiry(entries) {
  const finite = entries.map((entry) => entry.expires_at).filter(Boolean).sort();
  return finite.length ? finite[0] : null;
}

async function analysisCacheKey(entries, jobContext) {
  const descriptor = Core.cacheDescriptor({
    mode: state.mode,
    content_hashes: entries.map((entry) => entry.content_hash),
    job_context: jobContext,
    provider_id: state.provider && state.provider.provider_id,
    model: state.provider && state.provider.model_identifier,
  });
  return library.hashText(JSON.stringify(descriptor));
}

async function saveCurrentAnalysisResult() {
  try {
    const promoted = await persistEntries(selectedEntries());
    if (!promoted.ok) {
      fields.saveAnalysisResult.checked = false;
      fields.cacheStatus.textContent = "未建立或解锁简历库；本次结果仍只保存在当前页面。";
      return false;
    }
    const entries = selectedEntries();
    if (!state.analysis) {
      fields.cacheStatus.textContent = "所选简历已保存；本次分析完成后将自动保存结果。";
      return true;
    }
    const cacheKey = state.analysis_cache_key || await analysisCacheKey(entries, currentJobContext());
    state.analysis_cache_key = cacheKey;
    await library.saveAnalysis(cacheKey, state.analysis, entries.map((entry) => entry.id), cacheExpiry(entries));
    fields.cacheStatus.textContent = "本次结果已加密保存；组合条件不变时将直接复用。";
    return true;
  } catch (error) {
    fields.saveAnalysisResult.checked = false;
    fields.cacheStatus.textContent = `分析结果未保存：${errorText(error)}`;
    setFeedback(fields.analysisFeedback, "分析结果仍保留在当前页面，简历库保存失败。", "warning");
    return false;
  }
}

async function handleSaveAnalysisPreference() {
  if (!fields.saveAnalysisResult.checked) {
    if (state.analysis) fields.cacheStatus.textContent = "本次结果保留在当前页面；已保存的历史结果不会被删除。";
    return;
  }
  if (!selectedEntries().length) {
    fields.saveAnalysisResult.checked = false;
    return;
  }
  fields.cacheStatus.textContent = "正在准备本地简历库...";
  await saveCurrentAnalysisResult();
}

function setRunStatus(label, kind = "") {
  fields.analysisRunStatus.textContent = label;
  fields.analysisRunStatus.className = `run-status ${kind}`.trim();
}

function renderEmptyAnalysis() {
  fields.analysisResult.replaceChildren(createElement("p", "empty-state", "完成分析后在此显示结果。"));
  fields.exportAnalysisHtml.disabled = true;
  fields.exportRankingCsv.disabled = true;
  setRunStatus("尚未分析");
}

function appendListSection(parent, title, values) {
  if (!Array.isArray(values) || !values.length) return;
  const section = createElement("section", "result-section");
  section.append(createElement("h4", "", title));
  const list = document.createElement("ul");
  values.forEach((value) => list.append(createElement("li", "", value)));
  section.append(list);
  parent.append(section);
}

function candidateName(ref) {
  return state.analysis_candidate_map[ref] && state.analysis_candidate_map[ref].display_name || ref;
}

function renderAnalysisResult(result, candidateMap, source = "AI") {
  state.analysis = result;
  state.analysis_candidate_map = candidateMap || {};
  fields.analysisResult.replaceChildren();
  const advisory = outputAdvisoryText(result);
  if (advisory) fields.analysisResult.append(createElement("p", "feedback warning result-advisory", advisory));
  if (result.summary) fields.analysisResult.append(createElement("p", "result-summary", result.summary));
  if (result.mode === Core.MODES.RANK && result.ranking.length) {
    const table = createElement("table", "ranking-table");
    const head = document.createElement("thead");
    const headRow = document.createElement("tr");
    ["名次", "候选人", "统一评分", "排序依据"].forEach((title) => headRow.append(createElement("th", "", title)));
    head.append(headRow);
    const body = document.createElement("tbody");
    [...result.ranking].sort((left, right) => left.rank - right.rank).forEach((item) => {
      const row = document.createElement("tr");
      [String(item.rank), candidateName(item.candidate_ref), String(item.score), item.rationale].forEach((value) => row.append(createElement("td", "", value)));
      body.append(row);
    });
    table.append(head, body);
    fields.analysisResult.append(table);
  }
  if (result.mode === Core.MODES.COMPARE && result.comparison.length) {
    const refs = result.candidates.map((item) => item.candidate_ref);
    const table = createElement("table", "comparison-table");
    const head = document.createElement("thead");
    const headRow = document.createElement("tr");
    ["对比维度", ...refs.map(candidateName)].forEach((title) => headRow.append(createElement("th", "", title)));
    head.append(headRow);
    const body = document.createElement("tbody");
    result.comparison.forEach((item) => {
      const row = document.createElement("tr");
      row.append(createElement("td", "", item.axis));
      refs.forEach((ref) => row.append(createElement("td", "", item.candidate_findings[ref])));
      body.append(row);
    });
    table.append(head, body);
    fields.analysisResult.append(table);
  }
  result.candidates.forEach((candidate) => {
    const section = createElement("section", "result-candidate");
    section.append(createElement("h3", "", candidateName(candidate.candidate_ref)));
    if (candidate.job_match_score !== null) section.append(createElement("div", "score-line", `岗位匹配：${candidate.job_match_score} / 100`));
    section.append(createElement("p", "", candidate.summary));
    appendListSection(section, "主要优势", candidate.strengths);
    appendListSection(section, "局限与未明确项", candidate.limitations);
    appendListSection(section, "职业轨迹", candidate.career_trajectory);
    appendListSection(section, "能力证据", candidate.capability_evidence);
    appendListSection(section, "一致性与真实性观察", candidate.credibility_notes);
    appendListSection(section, "风险与信息缺口", candidate.risks_and_unknowns);
    appendListSection(section, "岗位匹配依据", candidate.job_match_reasons);
    fields.analysisResult.append(section);
  });
  if (result.conclusion) {
    const conclusion = createElement("section", "result-section");
    conclusion.append(createElement("h4", "", "综合结论"), createElement("p", "", result.conclusion));
    fields.analysisResult.append(conclusion);
  }
  fields.exportAnalysisHtml.disabled = false;
  fields.exportRankingCsv.disabled = result.mode !== Core.MODES.RANK;
  setRunStatus(source === "CACHE" ? "已复用保存结果" : "分析完成", "ready");
}

async function runAnalysis(force = false) {
  if (state.analysis_in_flight) return;
  const entries = selectedEntries();
  const built = Core.buildRequestPayload({ mode: state.mode, resumes: entries, job_context: currentJobContext() });
  if (!built.ok) {
    setFeedback(fields.analysisFeedback, errorText(built.error_code), "error");
    return;
  }
  state.analysis_in_flight = true;
  updateSelectionControls();
  try {
    const cacheKey = await analysisCacheKey(entries, built.payload.job_context);
    state.analysis_cache_key = cacheKey;
    if (!force) {
      const memory = state.in_memory_cache.get(cacheKey);
      if (memory) {
        renderAnalysisResult(memory.result, memory.candidate_map, "CACHE");
        setFeedback(fields.analysisFeedback, "已复用当前页面中的相同分析结果。", "info");
        fields.cacheStatus.textContent = "已复用当前页面中的相同分析结果。";
        if (fields.saveAnalysisResult.checked) await saveCurrentAnalysisResult();
        return;
      }
      if (state.library_status.unlocked && entries.every((entry) => entry.persisted)) {
        const cached = await library.getAnalysis(cacheKey);
        if (cached && cached.result) {
          state.in_memory_cache.set(cacheKey, { result: cached.result, candidate_map: built.candidate_map });
          renderAnalysisResult(cached.result, built.candidate_map, "CACHE");
          setFeedback(fields.analysisFeedback, "已复用本地保存的相同分析结果。", "info");
          fields.cacheStatus.textContent = "组合条件未变化，已复用本地加密缓存。";
          if (fields.saveAnalysisResult.checked) await saveCurrentAnalysisResult();
          return;
        }
      }
    }
    setRunStatus("AI 分析中", "running");
    setFeedback(fields.analysisFeedback, "正在发送经过脱敏的简历内容。请保持此页面打开。", "info");
    const response = await send("RUN_RESUME_REVIEW", { review_request: built.payload });
    if (!response || !response.ok) {
      setRunStatus("分析失败", "failed");
      setFeedback(fields.analysisFeedback, errorTextWithDetail(response, "简历分析失败。"), "error");
      return;
    }
    state.in_memory_cache.set(cacheKey, { result: response.result, candidate_map: built.candidate_map });
    renderAnalysisResult(response.result, built.candidate_map, "AI");
    const repairedMessage = "分析完成；AI 返回格式已自动修复。";
    setFeedback(fields.analysisFeedback, response.repaired ? repairedMessage : "分析完成。", "info");
    fields.cacheStatus.textContent = "本次结果已保存在当前页面内存。";
    if (fields.saveAnalysisResult.checked) await saveCurrentAnalysisResult();
  } catch (error) {
    setRunStatus("分析失败", "failed");
    setFeedback(fields.analysisFeedback, errorText(error, "简历分析失败。"), "error");
  } finally {
    state.analysis_in_flight = false;
    updateSelectionControls();
  }
}

function escapeHtml(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[character]));
}

function safeFilename(value, fallback) {
  const cleaned = String(value || "").replace(/[\\/:*?"<>|\u0000-\u001F]/g, "_").replace(/[. ]+$/g, "").trim().slice(0, 120);
  return cleaned || fallback;
}

function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function resultSectionsHtml(candidate) {
  const section = (title, items) => !items.length ? "" : `<section><h3>${escapeHtml(title)}</h3><ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul></section>`;
  return [
    section("主要优势", candidate.strengths),
    section("局限与未明确项", candidate.limitations),
    section("职业轨迹", candidate.career_trajectory),
    section("能力证据", candidate.capability_evidence),
    section("一致性与真实性观察", candidate.credibility_notes),
    section("风险与信息缺口", candidate.risks_and_unknowns),
    section("岗位匹配依据", candidate.job_match_reasons),
  ].join("");
}

function reportFilename() {
  const names = state.analysis.candidates.map((item) => candidateName(item.candidate_ref));
  if (state.analysis.mode === Core.MODES.DEEP) return `${safeFilename(names[0], "候选人")}的简历深入分析报告.html`;
  if (state.analysis.mode === Core.MODES.COMPARE) return `${safeFilename(names[0], "候选人一")}与${safeFilename(names[1], "候选人二")}简历对比报告.html`;
  return `候选人简历择优排名报告-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}.html`;
}

function reportHtml() {
  const result = state.analysis;
  const title = reportFilename().replace(/\.html$/, "");
  const advisoryText = outputAdvisoryText(result);
  const advisory = advisoryText ? `<p class="advisory">${escapeHtml(advisoryText)}</p>` : "";
  const ranking = result.ranking.length ? `<section><h2>择优排名</h2><table><thead><tr><th>名次</th><th>候选人</th><th>评分</th><th>依据</th></tr></thead><tbody>${[...result.ranking].sort((a, b) => a.rank - b.rank).map((item) => `<tr><td>${item.rank}</td><td>${escapeHtml(candidateName(item.candidate_ref))}</td><td>${item.score}</td><td>${escapeHtml(item.rationale)}</td></tr>`).join("")}</tbody></table></section>` : "";
  const comparison = result.comparison.length ? `<section><h2>对比</h2>${result.comparison.map((item) => `<h3>${escapeHtml(item.axis)}</h3><ul>${result.candidates.map((candidate) => `<li><strong>${escapeHtml(candidateName(candidate.candidate_ref))}：</strong>${escapeHtml(item.candidate_findings[candidate.candidate_ref])}</li>`).join("")}</ul>`).join("")}</section>` : "";
  const candidates = result.candidates.map((candidate) => `<section class="candidate"><h2>${escapeHtml(candidateName(candidate.candidate_ref))}</h2>${candidate.job_match_score === null ? "" : `<p class="score">岗位匹配：${candidate.job_match_score} / 100</p>`}<p>${escapeHtml(candidate.summary)}</p>${resultSectionsHtml(candidate)}</section>`).join("");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{max-width:960px;margin:32px auto;padding:0 24px;color:#172126;font:14px/1.7 "Microsoft YaHei UI",sans-serif}h1{border-bottom:2px solid #087f7a;padding-bottom:12px}h2{margin-top:28px}h3{font-size:14px;color:#294b53}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ccd7da;padding:8px;text-align:left;vertical-align:top}th{background:#eef4f4}.score{font-size:18px;font-weight:700;color:#20734a}.candidate{page-break-inside:avoid}.advisory{padding:10px;border-left:3px solid #b7791f;background:#fff3d9;color:#704605}.caution{margin-top:36px;color:#6c777b;font-size:11px;text-align:right}</style></head><body><h1>${escapeHtml(title)}</h1>${advisory}<p>${escapeHtml(result.summary)}</p>${ranking}${comparison}${candidates}<section><h2>综合结论</h2><p>${escapeHtml(result.conclusion)}</p></section><p class="caution">AI 也会犯错，请谨慎使用。</p></body></html>`;
}

function csvCell(value) {
  let text = String(value == null ? "" : value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function exportHtml() {
  if (!state.analysis) return;
  download(reportFilename(), reportHtml(), "text/html;charset=utf-8");
}

function exportCsv() {
  if (!state.analysis || state.analysis.mode !== Core.MODES.RANK) return;
  const rows = [["名次", "候选人", "统一评分", "排序依据"], ...[...state.analysis.ranking].sort((a, b) => a.rank - b.rank).map((item) => [item.rank, candidateName(item.candidate_ref), item.score, item.rationale])];
  const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
  download(`候选人简历择优排名-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}.csv`, csv, "text/csv;charset=utf-8");
}

async function initializeContext() {
  const response = await send("GET_RESUME_REVIEW_CONTEXT");
  if (response && response.ok) {
    state.context = response;
    state.provider = response.ai_provider;
  } else {
    state.context = { job_profiles: [], current_candidates: [] };
    state.provider = null;
  }
  renderProvider();
  renderJobProfiles();
  renderCandidateLinks();
}

function importHandoffToken() {
  try {
    const url = new URL(window.location.href);
    const token = String(url.searchParams.get("import") || "").trim();
    if (!token) return "";
    url.searchParams.delete("import");
    const replacement = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(null, "", replacement);
    return token;
  } catch (_error) {
    return "";
  }
}

async function initializeImportHandoff() {
  const token = importHandoffToken();
  if (!token) return;
  setFeedback(fields.importFeedback, "正在接收当前完整简历...", "info");
  const response = await send("GET_RESUME_LIBRARY_IMPORT_HANDOFF", { token });
  if (!response || !response.ok || !response.imported_resume) {
    setFeedback(fields.importFeedback, errorText(response, "当前完整简历导入失败，请从「完整简历分析」 重试。"), "error");
    return;
  }
  const imported = response.imported_resume;
  try {
    const entry = await addExtractedResume({
      text: imported.text,
      source_type: "BOSS_CURRENT_RESUME_TEXT_LAYER",
      source_filename: imported.source_filename || "当前完整简历",
    }, imported.display_name || "", false);
    const persisted = await persistEntries([entry]);
    if (persisted.ok) {
      setFeedback(fields.importFeedback, "当前完整简历已导入并保存到本地简历库。", "info");
    } else {
      setFeedback(fields.importFeedback, "已导入为当前页面临时简历；尚未建立或解锁本地简历库。", "warning");
    }
  } catch (error) {
    setFeedback(fields.importFeedback, errorText(error, "当前完整简历导入失败。"), "error");
  }
}

function bindDialogs() {
  document.querySelectorAll('input[name="libraryMode"]').forEach((input) => input.addEventListener("change", () => {
    fields.setupPasswordFields.hidden = document.querySelector('input[name="libraryMode"]:checked').value !== Storage.PRIVACY_MODE;
  }));
  fields.librarySetupForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const mode = document.querySelector('input[name="libraryMode"]:checked').value;
    const password = fields.setupPassword.value;
    if (mode === Storage.PRIVACY_MODE && password !== fields.setupPasswordConfirm.value) {
      setFeedback(fields.setupFeedback, "两次输入的密码不一致。", "error");
      return;
    }
    const result = await library.initialize(mode, password);
    if (!result.ok) {
      setFeedback(fields.setupFeedback, errorText(result.error_code), "error");
      return;
    }
    await loadLibraryEntries();
    closeSetup(true);
  });
  fields.cancelLibrarySetup.addEventListener("click", () => closeSetup(false));
  fields.unlockForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const result = await library.unlock(fields.unlockPassword.value);
    if (!result.ok) {
      setFeedback(fields.unlockFeedback, errorText(result.error_code), "error");
      return;
    }
    await loadLibraryEntries();
    closeUnlock(true);
  });
  fields.cancelUnlock.addEventListener("click", () => closeUnlock(false));
  fields.librarySettingsForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const retentionDays = Number(fields.retentionDays.value);
      const requestedMode = document.querySelector('input[name="settingsLibraryMode"]:checked').value;
      if (requestedMode !== state.library_status.mode) {
        const password = fields.switchPassword.value;
        if (requestedMode === Storage.PRIVACY_MODE && password !== fields.switchPasswordConfirm.value) {
          setFeedback(fields.settingsFeedback, "两次输入的密码不一致。", "error");
          return;
        }
        const switched = await library.switchMode(requestedMode, password);
        if (!switched.ok) {
          setFeedback(fields.settingsFeedback, errorText(switched.error_code), "error");
          return;
        }
      }
      state.library_settings = await library.updateSettings({ retention_days: retentionDays });
      await loadLibraryEntries();
      fields.librarySettingsDialog.close();
    } catch (error) {
      setFeedback(fields.settingsFeedback, errorText(error), "error");
    }
  });
  fields.cancelLibrarySettings.addEventListener("click", () => fields.librarySettingsDialog.close());
  document.querySelectorAll('input[name="settingsLibraryMode"]').forEach((input) => input.addEventListener("change", () => {
    fields.switchPasswordFields.hidden = document.querySelector('input[name="settingsLibraryMode"]:checked').value !== Storage.PRIVACY_MODE || state.library_status.mode === Storage.PRIVACY_MODE;
  }));
}

async function openSettings() {
  state.library_status = await library.status();
  if (!state.library_status.initialized) {
    await openSetupDialog();
    return;
  }
  if (!state.library_status.unlocked && !await openUnlockDialog()) return;
  state.library_status = await library.status();
  state.library_settings = await library.settings();
  fields.retentionDays.value = String(state.library_settings.retention_days);
  const modeInput = document.querySelector(`input[name="settingsLibraryMode"][value="${state.library_status.mode}"]`);
  if (modeInput) modeInput.checked = true;
  fields.switchPasswordFields.hidden = true;
  fields.switchPassword.value = "";
  fields.switchPasswordConfirm.value = "";
  fields.settingsFeedback.hidden = true;
  fields.librarySettingsDialog.showModal();
}

function bind() {
  modeButtons.forEach((button) => button.addEventListener("click", () => setMode(button.dataset.mode)));
  fields.librarySearch.addEventListener("input", renderResumeList);
  fields.chooseResumeFiles.addEventListener("click", () => fields.resumeFiles.click());
  fields.dropZone.addEventListener("dragenter", (event) => { event.preventDefault(); fields.dropZone.classList.add("dragging"); });
  fields.dropZone.addEventListener("dragover", (event) => { event.preventDefault(); fields.dropZone.classList.add("dragging"); });
  fields.dropZone.addEventListener("dragleave", (event) => {
    if (!event.relatedTarget || !fields.dropZone.contains(event.relatedTarget)) fields.dropZone.classList.remove("dragging");
  });
  fields.dropZone.addEventListener("drop", (event) => {
    event.preventDefault();
    fields.dropZone.classList.remove("dragging");
    void importFiles(event.dataTransfer && event.dataTransfer.files);
  });
  fields.resumeFiles.addEventListener("change", () => void importFiles(fields.resumeFiles.files));
  fields.addPastedResume.addEventListener("click", () => void addPastedResume());
  fields.removeSelectedFromWorkbench.addEventListener("click", () => selectEntry(state.preview_id, false));
  fields.jobProfileSelect.addEventListener("change", () => {
    state.analysis = null;
    state.analysis_cache_key = "";
    fields.saveAnalysisResult.checked = false;
    renderEmptyAnalysis();
    updateSelectionControls();
  });
  fields.runAnalysis.addEventListener("click", () => void runAnalysis(false));
  fields.rerunAnalysis.addEventListener("click", () => void runAnalysis(true));
  fields.saveAnalysisResult.addEventListener("change", () => void handleSaveAnalysisPreference());
  fields.exportAnalysisHtml.addEventListener("click", exportHtml);
  fields.exportRankingCsv.addEventListener("click", exportCsv);
  fields.openLibrarySettings.addEventListener("click", () => void openSettings());
  fields.unlockLibrary.addEventListener("click", async () => {
    if (await openUnlockDialog()) await loadLibraryEntries();
  });
  bindDialogs();
}

async function initialize() {
  fields.saveImportedResume.checked = false;
  fields.saveAnalysisResult.checked = false;
  bind();
  renderEmptyAnalysis();
  renderResumeList();
  await Promise.all([initializeContext(), loadLibraryEntries()]);
  await initializeImportHandoff();
  updateSelectionControls();
}

void initialize();
