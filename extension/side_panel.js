const fields = {
  resumeLibraryLink: document.getElementById("resumeLibraryLink"),
  testScoring: document.getElementById("testScoring"),
  testScoringResult: document.getElementById("testScoringResult"),
  testDialog: document.getElementById("testDialog"),
  deepseekMissingBanner: document.getElementById("deepseekMissingBanner"),
  openDeepseekConfig: document.getElementById("openDeepseekConfig"),
  actionFeedback: document.getElementById("actionFeedback"),
  configDetails: document.getElementById("configDetails"),

  currentResumeReviewDetails: document.getElementById("currentResumeReviewDetails"),
  deepseekConfigDetails: document.getElementById("deepseekConfigDetails"),
  jobProfileSelect: document.getElementById("jobProfileSelect"),
  jobProfileName: document.getElementById("jobProfileName"),
  persistJobProfile: document.getElementById("persistJobProfile"),
  toggleJobProfileStorageHint: document.getElementById("toggleJobProfileStorageHint"),
  jobProfileStorageHint: document.getElementById("jobProfileStorageHint"),
  newJobProfile: document.getElementById("newJobProfile"),
  deleteJobProfile: document.getElementById("deleteJobProfile"),
  optimizeJobRequirements: document.getElementById("optimizeJobRequirements"),
  jobRequirementsFeedback: document.getElementById("jobRequirementsFeedback"),
  jobRequirementsDraftPanel: document.getElementById("jobRequirementsDraftPanel"),
  jobRequirementsDraft: document.getElementById("jobRequirementsDraft"),
  applyJobRequirementsDraft: document.getElementById("applyJobRequirementsDraft"),
  discardJobRequirementsDraft: document.getElementById("discardJobRequirementsDraft"),
  unsavedJobProfileDialog: document.getElementById("unsavedJobProfileDialog"),
  saveAndSwitchJobProfile: document.getElementById("saveAndSwitchJobProfile"),
  discardAndSwitchJobProfile: document.getElementById("discardAndSwitchJobProfile"),
  cancelSwitchJobProfile: document.getElementById("cancelSwitchJobProfile"),
  jobTitle: document.getElementById("jobTitle"),
  locations: document.getElementById("locations"),
  titleKeywords: document.getElementById("titleKeywords"),
  toggleKeywordRulePanel: document.getElementById("toggleKeywordRulePanel"),
  keywordRulePanel: document.getElementById("keywordRulePanel"),
  keywordMatchRule: document.getElementById("keywordMatchRule"),
  keywordRuleHint: document.getElementById("keywordRuleHint"),
  mustHave: document.getElementById("mustHave"),
  saveSettings: document.getElementById("saveSettings"),
  deepseekApiKey: document.getElementById("deepseekApiKey"),
  deepseekStorageModeSelect: document.getElementById("deepseekStorageModeSelect"),
  aiProviderSelect: document.getElementById("aiProviderSelect"),
  aiEndpoint: document.getElementById("aiEndpoint"),
  aiModel: document.getElementById("aiModel"),
  aiProviderUrlHint: document.getElementById("aiProviderUrlHint"),
  saveDeepseekApiKey: document.getElementById("saveDeepseekApiKey"),
  clearDeepseekApiKey: document.getElementById("clearDeepseekApiKey"),
  openDeepseekKeyTutorial: document.getElementById("openDeepseekKeyTutorial"),
  deepseekProviderIndicator: document.getElementById("deepseekProviderIndicator"),
  deepseekProviderStatus: document.getElementById("deepseekProviderStatus"),

  probeCurrentResumeTextLayer: document.getElementById("probeCurrentResumeTextLayer"),
  currentResumeProbeStatus: document.getElementById("currentResumeProbeStatus"),
  runCurrentResumeReview: document.getElementById("runCurrentResumeReview"),
  currentResumeReviewStatus: document.getElementById("currentResumeReviewStatus"),
  currentResumeReviewResult: document.getElementById("currentResumeReviewResult"),
  importCurrentResumeToLibrary: document.getElementById("importCurrentResumeToLibrary"),
  enableResumeLibrary: document.getElementById("enableResumeLibrary"),
  resumeLibraryFeatureHint: document.getElementById("resumeLibraryFeatureHint"),

};
const viewState = {
  latestStatusRequestSeq: 0,
  currentResumeProbeInFlight: false,
  currentResumeReviewInFlight: false,
  currentResumeReviewResult: null,
  resumeLibraryEnabled: false,
  deepseekProvider: null,
  aiProvider: null,
  aiProviders: [],
  aiProviderFormDirty: false,
  latestAiProviderSelectionSeq: 0,
  settings: null,
  job_profiles: [],
  active_job_profile_key: "",
  active_job_storage_mode: "",
  job_profile_dirty: false,
  job_profile_form_signature: "",
  pending_job_profile_key: "",
  action_feedback_timer: null,
  rendering_settings: false,
};
function setText(element, value) {
  if (element) element.textContent = value == null ? "" : String(value);
}

function setDisclosureExpanded(button, panel, expanded) {
  if (!button || !panel) return;
  const next = expanded === true;
  button.setAttribute("aria-expanded", next ? "true" : "false");
  panel.hidden = !next;
}

function toggleDisclosure(button, panel) {
  const expanded = button && button.getAttribute("aria-expanded") === "true";
  setDisclosureExpanded(button, panel, !expanded);
}

function showActionFeedback(kind, message) {
  if (!fields.actionFeedback) return;
  if (viewState.action_feedback_timer) clearTimeout(viewState.action_feedback_timer);
  fields.actionFeedback.className = `action-feedback ${kind || "info"}`;
  fields.actionFeedback.hidden = !message;
  setText(fields.actionFeedback, message || "");
  if (message && kind !== "error") {
    viewState.action_feedback_timer = setTimeout(() => {
      if (fields.actionFeedback) fields.actionFeedback.hidden = true;
    }, 4200);
  }
}

function responseErrorText(response, fallback = "操作失败") {
  if (response && Array.isArray(response.errors) && response.errors.length) return response.errors.join("；");
  const code = response && response.error_code ? response.error_code : "";
  if (code && BossUiTextZhCn && typeof BossUiTextZhCn.reasonText === "function") {
    const translated = BossUiTextZhCn.reasonText(code);
    if (translated && translated !== code) return translated;
  }
  return code || fallback;
}

function responseErrorWithDetailText(response, fallback = "操作失败") {
  const primary = responseErrorText(response, fallback);
  const detailCode = response && response.validation_error ? String(response.validation_error) : "";
  if (!detailCode || detailCode === (response && response.error_code)) return primary;
  const detail = BossUiTextZhCn && typeof BossUiTextZhCn.reasonText === "function"
    ? BossUiTextZhCn.reasonText(detailCode)
    : detailCode;
  return detail && detail !== detailCode ? `${primary} 具体原因：${detail}` : `${primary} 具体原因：${detailCode}`;
}

function optimizationErrorText(response) {
  const code = response && response.error_code ? String(response.error_code) : "";
  if (code === "JOB_OPTIMIZATION_INPUT_MISSING") return "请先填写岗位名称、目标关键词或岗位要求。";
  if (code === "DEEPSEEK_OPTIMIZATION_NOT_SUPPORTED") return "当前 AI 服务不支持岗位要求优化。";
  if (code === "DEEPSEEK_API_KEY_MISSING" || code === "AI_PROVIDER_API_KEY_MISSING") return "当前 AI 服务 API Key 未配置，暂时无法生成岗位要求草稿。";
  if (code === "DEEPSEEK_AUTH_FAILED" || code === "AI_PROVIDER_AUTH_FAILED") return "当前 AI 服务鉴权失败，岗位要求草稿未生成。";
  if (code === "DEEPSEEK_RATE_LIMITED" || code === "AI_PROVIDER_RATE_LIMITED") return "当前 AI 服务请求受限，岗位要求草稿未生成，请稍后重试。";
  if (code === "DEEPSEEK_TIMEOUT" || code === "AI_PROVIDER_TIMEOUT") return "岗位要求优化请求超时，原岗位要求未改变。";
  if (code === "DEEPSEEK_OPTIMIZATION_NOT_DETAILED") return "AI 返回的岗位要求没有形成有效变化，请重试或手动补充后再优化，原岗位要求未改变。";
  if (code === "DEEPSEEK_RESULT_INCOMPLETE" || code === "DEEPSEEK_INVALID_JSON" || code === "DEEPSEEK_EMPTY_RESPONSE" || code === "DEEPSEEK_SCHEMA_INVALID") return "岗位要求优化未完成：AI 服务返回的草稿格式不可用，原岗位要求未改变。";
  if (code) return "岗位要求优化未完成，AI 服务未返回可用草稿，请稍后重试。";
  return "岗位要求优化失败，请稍后重试。";
}

function send(type, payload = {}) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(BossMessageProtocol.makeMessage(type, "side_panel", payload), (response) => {
      const lastError = chrome.runtime && chrome.runtime.lastError;
      if (lastError) {
        resolve({ ok: false, error_code: "MESSAGE_PORT_CLOSED" });
        return;
      }
      resolve(response || { ok: false, error_code: "NO_RESPONSE" });
    });
  });
}

function settingList(value) {
  const seen = new Set();
  const result = [];
  String(value || "").split(/[，,;；\r\n]/).map((item) => item.trim()).filter(Boolean).forEach((item) => {
    const key = item.toLocaleLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(item);
  });
  return result;
}

function settingsFromForm() {
  return BossExtensionSettingsSchema.normalizeSettings({
    schema_version: BossExtensionSettingsSchema.SCHEMA_VERSION,
    job_profile: {
      title: fields.jobTitle.value,
      must_have: fields.mustHave.value.split(/\n/).map((item) => item.trim()).filter(Boolean),
      nice_to_have: [],
    },
    screening_policy: {
      locations: settingList(fields.locations.value),
      expected_title_keywords: settingList(fields.titleKeywords.value),
      keyword_match_rule: fields.keywordMatchRule.value,
    },
    automation_preferences: {
      mode: "dry_run_only",
      allow_automatic_screening: false,
      allow_real_greeting: false,
    },
  });
}

function jobProfileFormSignature() {
  return JSON.stringify({
    profile_name: String(fields.jobProfileName && fields.jobProfileName.value || "").trim(),
    persist_local: !fields.persistJobProfile || fields.persistJobProfile.checked !== false,
    settings: settingsFromForm(),
  });
}

function captureJobProfileBaseline() {
  viewState.job_profile_form_signature = jobProfileFormSignature();
  viewState.job_profile_dirty = false;
}

function markJobProfileDirty() {
  if (viewState.rendering_settings) return;
  const currentSignature = jobProfileFormSignature();
  viewState.job_profile_dirty = !viewState.job_profile_form_signature
    || currentSignature !== viewState.job_profile_form_signature;
}

function renderJobProfiles(profiles, activeKey, activeStorageMode) {
  const normalized = Array.isArray(profiles) ? profiles : [];
  viewState.job_profiles = normalized;
  if (!viewState.job_profile_dirty) {
    viewState.active_job_profile_key = String(activeKey || "");
    viewState.active_job_storage_mode = String(activeStorageMode || "");
  }
  if (fields.jobProfileSelect) {
    const currentValue = viewState.job_profile_dirty ? fields.jobProfileSelect.value : "";
    fields.jobProfileSelect.textContent = "";
    const currentOption = document.createElement("option");
    currentOption.value = "";
    currentOption.textContent = "使用 BOSS 当前职位";
    fields.jobProfileSelect.appendChild(currentOption);
    normalized.forEach((profile) => {
      const option = document.createElement("option");
      option.value = String(profile.profile_key || "");
      option.textContent = `${String(profile.name || "未命名岗位")}（${profile.storage_mode === "SESSION" ? "本次会话" : "本设备"}）`;
      fields.jobProfileSelect.appendChild(option);
    });
    const selected = normalized.some((profile) => profile.profile_key === viewState.active_job_profile_key)
      ? viewState.active_job_profile_key
      : (normalized.some((profile) => profile.profile_key === currentValue) ? currentValue : "");
    fields.jobProfileSelect.value = selected;
    const active = normalized.find((profile) => profile.profile_key === selected);
    if (active && !viewState.job_profile_dirty && fields.jobProfileName) fields.jobProfileName.value = active.name || "";
    if (fields.deleteJobProfile) fields.deleteJobProfile.disabled = !selected;
    if (fields.persistJobProfile && !viewState.job_profile_dirty) fields.persistJobProfile.checked = active ? active.storage_mode !== "SESSION" : true;
    if (fields.jobProfileStorageHint && !viewState.job_profile_dirty) {
      fields.jobProfileStorageHint.textContent = active && active.storage_mode === "SESSION"
        ? "当前岗位仅保存在本次浏览器会话，完全退出浏览器后清除。"
        : "已勾选：重启浏览器后仍可使用；取消勾选：仅保留在当前浏览器会话。";
    }
  }
}

function renderSettings(settings) {
  const normalized = BossExtensionSettingsSchema.normalizeSettings(settings || {});
  if (viewState.job_profile_dirty) {
    refreshKeywordRuleHint();
    return;
  }
  viewState.rendering_settings = true;
  try {
    if (fields.jobProfileName && !fields.jobProfileName.value) {
      fields.jobProfileName.value = normalized.job_profile.title || "";
    }
    fields.jobTitle.value = normalized.job_profile.title || "";
    fields.locations.value = normalized.screening_policy.locations.join(", ");
    fields.titleKeywords.value = normalized.screening_policy.expected_title_keywords.join(", ");
    fields.keywordMatchRule.value = normalized.screening_policy.keyword_match_rule;
    fields.mustHave.value = normalized.job_profile.must_have.join("\n");
    renderKeywordRuleHint(normalized);
  } finally {
    viewState.rendering_settings = false;
    captureJobProfileBaseline();
  }
}

function keywordRuleText(rule) {
  if (rule === "MATCH_AT_LEAST_TWO") return "至少命中 2 个";
  if (rule === "MATCH_ALL") return "全部命中";
  return "命中任意 1 个";
}

function renderKeywordRuleHint(settings) {
  const normalized = BossExtensionSettingsSchema.normalizeSettings(settings || {});
  const keywords = normalized.screening_policy.expected_title_keywords;
  const rule = normalized.screening_policy.keyword_match_rule;
  if (fields.keywordMatchRule) fields.keywordMatchRule.value = rule;
  const atLeastTwoOption = fields.keywordMatchRule && fields.keywordMatchRule.options
    ? Array.from(fields.keywordMatchRule.options).find((option) => option.value === "MATCH_AT_LEAST_TWO")
    : null;
  if (atLeastTwoOption) atLeastTwoOption.disabled = keywords.length < 2;
  if (!fields.keywordRuleHint) return;
  if (rule === "MATCH_AT_LEAST_TWO" && keywords.length === 1) {
    fields.keywordRuleHint.className = "notice warning";
    fields.keywordRuleHint.textContent = "当前规则需要至少配置 2 个不同关键词；请补充关键词或改为其他规则。";
    setDisclosureExpanded(fields.toggleKeywordRulePanel, fields.keywordRulePanel, true);
    return;
  }
  fields.keywordRuleHint.className = "notice";
  fields.keywordRuleHint.textContent = "根据所选规则判断关键词是否达标；支持逗号、中文逗号、分号和换行分隔。";
}

function refreshKeywordRuleHint() {
  renderKeywordRuleHint(settingsFromForm());
}

function aiProviderName(provider) {
  return String(provider && (provider.provider || provider.provider_name) || "AI 服务");
}

function selectedAiProviderId() {
  return fields.aiProviderSelect && fields.aiProviderSelect.value
    ? fields.aiProviderSelect.value
    : (viewState.aiProvider && viewState.aiProvider.provider_id) || "deepseek";
}

function providerStateForId(providerId) {
  const id = String(providerId || "");
  return (Array.isArray(viewState.aiProviders) ? viewState.aiProviders : []).find((item) => item && item.provider_id === id)
    || (viewState.aiProvider && viewState.aiProvider.provider_id === id ? viewState.aiProvider : null)
    || (globalThis.BossProviderCatalog ? globalThis.BossProviderCatalog.normalizeProviderConfig({ provider_id: id }) : { provider_id: id });
}

function populateAiProviderForm(provider, force = false) {
  if (!provider || (!force && viewState.aiProviderFormDirty)) return;
  if (fields.aiProviderSelect) fields.aiProviderSelect.value = provider.provider_id || "deepseek";
  document.querySelector(".advanced").open = provider.provider_id === "custom-openai-compatible";
  if (fields.aiEndpoint) fields.aiEndpoint.value = provider.endpoint || "";
  if (fields.aiModel) fields.aiModel.value = provider.model || provider.model_identifier || "";
  const storageMode = provider.storage_mode === "SESSION" ? "SESSION" : "DEVICE";
  if (fields.deepseekStorageModeSelect) fields.deepseekStorageModeSelect.value = storageMode;
}

function renderDeepSeekProvider(provider, providers = null) {
  const state = provider || {};
  const configured = state.configured === true;
  viewState.deepseekProvider = state;
  viewState.aiProvider = state;
  if (Array.isArray(providers)) viewState.aiProviders = providers;
  populateAiProviderForm(state);
  const providerName = aiProviderName(state);
  const storageMode = state.storage_mode === "SESSION" ? "SESSION" : (state.storage_mode === "DEVICE" ? "DEVICE" : "");
  if (storageMode && fields.deepseekStorageModeSelect) fields.deepseekStorageModeSelect.value = storageMode;
  if (fields.clearDeepseekApiKey) fields.clearDeepseekApiKey.disabled = !configured;
  fields.testScoring.disabled = !configured;
  fields.testScoringResult.hidden = true;
  if (fields.deepseekMissingBanner) fields.deepseekMissingBanner.hidden = configured;
  if (fields.deepseekProviderIndicator) {
    const statusText = configured ? `${providerName} 已配置` : `${providerName} 未配置`;
    fields.deepseekProviderIndicator.className = `provider-status-indicator ${configured ? "configured" : "unconfigured"}`;
    setText(fields.deepseekProviderIndicator, configured ? "密钥已保存" : "可选");
    fields.deepseekProviderIndicator.setAttribute("aria-label", statusText);
    fields.deepseekProviderIndicator.setAttribute("title", statusText);
  }
  if (fields.deepseekProviderStatus) {
    if (!configured) setText(fields.deepseekProviderStatus, state.provider_id && state.provider_id !== "deepseek" ? `${providerName} 未配置` : "未配置");
    else {
      const modeText = state.storage_mode === "SESSION" ? "仅本次浏览器会话" : "本设备";
      setText(fields.deepseekProviderStatus, state.provider_id && state.provider_id !== "deepseek" ? `${providerName} 已配置 · 保存方式：${modeText}` : `已配置 · 保存方式：${modeText}`);
    }
  }
  if (fields.aiProviderUrlHint) {
    setText(fields.aiProviderUrlHint, state.provider_id === (globalThis.BossProviderCatalog && globalThis.BossProviderCatalog.CUSTOM_PROVIDER_ID)
      ? "自定义服务必须使用 HTTPS；首次保存新域名时会请求浏览器授权。"
      : "可修改为该服务商提供的 HTTPS OpenAI-compatible Chat Completions 地址；模型名也可按账户支持情况调整。");
  }
  if (fields.openDeepseekKeyTutorial) {
    fields.openDeepseekKeyTutorial.hidden = state.provider_id !== "deepseek";
  }
}

function openDeepseekConfig() {
  if (fields.configDetails) fields.configDetails.open = true;
  if (fields.deepseekConfigDetails) fields.deepseekConfigDetails.open = true;
  if (location.search !== "?settings") { chrome.tabs.create({url:chrome.runtime.getURL("side_panel.html?settings")}); return; }
  fields.deepseekApiKey.focus();
}

function closeUnsavedJobProfileDialog() {
  if (fields.unsavedJobProfileDialog && typeof fields.unsavedJobProfileDialog.close === "function" && fields.unsavedJobProfileDialog.open) {
    fields.unsavedJobProfileDialog.close();
  }
}

function restoreJobProfileSelection(clearPending = true) {
  if (fields.jobProfileSelect) fields.jobProfileSelect.value = viewState.active_job_profile_key || "";
  if (clearPending) viewState.pending_job_profile_key = "";
}

function startNewJobProfile() {
  viewState.active_job_profile_key = "";
  viewState.active_job_storage_mode = "";
  viewState.rendering_settings = true;
  const blank = BossExtensionSettingsSchema.normalizeSettings();
  fields.jobProfileName.value = "";
  fields.persistJobProfile.checked = true;
  fields.jobTitle.value = blank.job_profile.title || "";
  fields.locations.value = blank.screening_policy.locations.join(", ");
  fields.titleKeywords.value = blank.screening_policy.expected_title_keywords.join(", ");
  fields.keywordMatchRule.value = blank.screening_policy.keyword_match_rule;
  fields.mustHave.value = blank.job_profile.must_have.join("\n");
  renderKeywordRuleHint(blank);
  viewState.rendering_settings = false;
  clearJobRequirementsDraft();
  captureJobProfileBaseline();
  if (fields.deleteJobProfile) fields.deleteJobProfile.disabled = true;
  if (fields.jobProfileSelect) fields.jobProfileSelect.value = "";
  showActionFeedback("info", "已新建空白岗位配置，填写后保存即可。");
}

async function applyJobProfileSelection(profileKey) {
  const key = String(profileKey || "").trim();
  if (key === "@new") {
    closeUnsavedJobProfileDialog();
    startNewJobProfile();
    return;
  }
  clearJobRequirementsDraft();
  const response = await send("SELECT_JOB_PROFILE", { profile_key: key });
  closeUnsavedJobProfileDialog();
  if (response && response.ok) {
    viewState.job_profile_dirty = false;
    viewState.pending_job_profile_key = "";
    if (!key) fields.jobProfileName.value = "";
    showActionFeedback("success", key ? "已切换当前岗位配置。" : "已切换为使用 BOSS 当前职位。");
    await refresh();
    return response;
  }
  restoreJobProfileSelection();
  showActionFeedback("error", responseErrorText(response, "岗位配置切换失败。"));
  return response;
}

function requestJobProfileSwitch(profileKey) {
  const key = String(profileKey || "").trim();
  if (key === viewState.active_job_profile_key && !viewState.job_profile_dirty) return;
  if (!viewState.job_profile_dirty) {
    void applyJobProfileSelection(key);
    return;
  }
  viewState.pending_job_profile_key = key;
  restoreJobProfileSelection(false);
  if (fields.unsavedJobProfileDialog && typeof fields.unsavedJobProfileDialog.showModal === "function") {
    fields.unsavedJobProfileDialog.showModal();
    return;
  }
  const confirmFn = typeof window !== "undefined" && typeof window.confirm === "function" ? window.confirm.bind(window) : null;
  if (confirmFn && confirmFn("当前岗位有未保存修改，确定保存后切换吗？")) void saveSettings({ switchAfterKey: key });
}

async function handleJobProfileSelectionChange() {
  requestJobProfileSwitch(fields.jobProfileSelect ? fields.jobProfileSelect.value : "");
}

async function deleteCurrentJobProfile() {
  const key = viewState.active_job_profile_key;
  if (!key) return;
  const profile = viewState.job_profiles.find((item) => item.profile_key === key);
  const confirmFn = typeof window !== "undefined" && typeof window.confirm === "function" ? window.confirm.bind(window) : null;
  if (confirmFn && !confirmFn(`确定删除岗位配置“${profile ? profile.name : "当前岗位"}”吗？`)) return;
  clearJobRequirementsDraft();
  const response = await send("DELETE_JOB_PROFILE", { profile_key: key });
  if (response && response.ok) {
    viewState.job_profile_dirty = false;
    showActionFeedback("success", "岗位配置已删除。");
    await refresh();
  } else {
    showActionFeedback("error", responseErrorText(response, "岗位配置删除失败。"));
  }
}

async function optimizeJobRequirements() {
  const source = String(fields.mustHave.value || "").trim();
  const jobTitle = String(fields.jobTitle.value || "").trim();
  const targetKeywords = settingList(fields.titleKeywords.value);
  if (!source && !jobTitle && !targetKeywords.length) {
    showActionFeedback("error", "请先填写岗位名称、目标关键词或岗位要求，再使用 AI 优化。");
    if (fields.jobRequirementsFeedback) setText(fields.jobRequirementsFeedback, "岗位名称、目标关键词和岗位要求都为空，暂时无法生成草稿。");
    return;
  }
  fields.optimizeJobRequirements.disabled = true;
  if (fields.jobRequirementsFeedback) setText(fields.jobRequirementsFeedback, "正在生成可编辑草稿…");
  const response = await send("OPTIMIZE_JOB_REQUIREMENTS", {
    requirements: source,
    job_title: jobTitle,
    target_keywords: targetKeywords,
  });
  fields.optimizeJobRequirements.disabled = false;
  if (response && response.ok && response.optimized_requirements) {
    if (fields.jobRequirementsDraft) fields.jobRequirementsDraft.value = response.optimized_requirements;
    if (fields.jobRequirementsDraftPanel) fields.jobRequirementsDraftPanel.hidden = false;
    if (fields.jobRequirementsFeedback) setText(fields.jobRequirementsFeedback, "已生成可编辑草稿，请确认内容后再保存。");
    showActionFeedback("success", "岗位要求优化草稿已生成，原要求未改变。");
  } else {
    const message = optimizationErrorText(response);
    if (fields.jobRequirementsFeedback) setText(fields.jobRequirementsFeedback, message);
    showActionFeedback("error", message);
  }
  return response;
}

function clearJobRequirementsDraft() {
  if (fields.jobRequirementsDraft) fields.jobRequirementsDraft.value = "";
  if (fields.jobRequirementsDraftPanel) fields.jobRequirementsDraftPanel.hidden = true;
}

function applyJobRequirementsDraft() {
  const draft = String(fields.jobRequirementsDraft && fields.jobRequirementsDraft.value || "").trim();
  if (!draft) {
    showActionFeedback("error", "草稿为空，暂时无法采用。");
    if (fields.jobRequirementsFeedback) setText(fields.jobRequirementsFeedback, "草稿为空，请先编辑后再采用。");
    return;
  }
  fields.mustHave.value = draft;
  markJobProfileDirty();
  clearJobRequirementsDraft();
  if (fields.jobRequirementsFeedback) setText(fields.jobRequirementsFeedback, "已采用 AI 草稿，请确认岗位要求后保存。");
  showActionFeedback("success", "已采用 AI 草稿，请保存岗位配置。");
}

function discardJobRequirementsDraft() {
  clearJobRequirementsDraft();
  if (fields.jobRequirementsFeedback) setText(fields.jobRequirementsFeedback, "已放弃 AI 草稿，原岗位要求未改变。");
  showActionFeedback("info", "已放弃 AI 草稿。");
}

async function openDeepseekKeyTutorial() {
  const response = await send("OPEN_DEEPSEEK_KEY_TUTORIAL");
  if (response && !response.ok && response.error_code) {
    showActionFeedback("error", BossUiTextZhCn.reasonText(response.error_code));
  }
}

function renderStatus(payload) {
  const aiProvider = payload.ai_provider || payload.deepseek_provider || {};
  const aiProviders = Array.isArray(payload.ai_providers) ? payload.ai_providers : [];
  const settings = payload.settings || {};

  viewState.settings = settings;
  renderJobProfiles(payload.job_profiles || [], payload.active_job_profile_key, payload.active_job_storage_mode);
  renderResumeLibraryFeature(payload.resume_library_feature || { enabled: false });
  renderSettings(settings);
  renderDeepSeekProvider(aiProvider, aiProviders);

}

async function refresh() {
  viewState.latestStatusRequestSeq += 1;
  const seq = viewState.latestStatusRequestSeq;
  const response = await send("GET_STATUS");
  if (seq !== viewState.latestStatusRequestSeq) return response;
  if (response && response.ok) renderStatus(response);
  return response;
}

async function saveSettings(options = {}) {
  fields.saveSettings.disabled = true;
  const response = await send("SAVE_SETTINGS", {
    settings: settingsFromForm(),
    profile_key: viewState.active_job_profile_key || "",
    profile_name: fields.jobProfileName ? fields.jobProfileName.value : "",
    persist_local: !fields.persistJobProfile || fields.persistJobProfile.checked !== false,
  });
  fields.saveSettings.disabled = false;
  if (response && response.ok) {
    viewState.job_profile_dirty = false;
    clearJobRequirementsDraft();
    showActionFeedback("success", "岗位配置已保存，当前岗位已更新。");
    await refresh();
    if (Object.prototype.hasOwnProperty.call(options, "switchAfterKey")) {
      await applyJobProfileSelection(options.switchAfterKey);
    }
    return response;
  }
  showActionFeedback("error", responseErrorText(response, "岗位配置保存失败。"));
  return response;
}

function permissionCall(method, details) {
  if (!chrome.permissions || typeof chrome.permissions[method] !== "function") return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value === true);
    };
    try {
      const result = chrome.permissions[method](details, finish);
      if (result && typeof result.then === "function") result.then(finish).catch(() => finish(false));
    } catch (_error) {
      finish(false);
    }
  });
}

async function ensureAiProviderOriginPermission(providerId, endpoint) {
  const catalog = globalThis.BossProviderCatalog;
  if (!catalog) return true;
  const preset = catalog.providerPreset(providerId);
  if (preset && preset.required_host && catalog.originPattern(preset.endpoint) === catalog.originPattern(endpoint)) return true;
  const origin = catalog.originPattern(endpoint);
  if (!origin) return false;
  if (await permissionCall("contains", { origins: [origin] })) return true;
  return permissionCall("request", { origins: [origin] });
}

async function saveDeepSeekApiKey() {
  fields.saveDeepseekApiKey.disabled = true;
  const providerId = selectedAiProviderId();
  const providerDefaults = providerStateForId(providerId);
  const endpoint = fields.aiEndpoint && fields.aiEndpoint.value ? fields.aiEndpoint.value : (providerDefaults.endpoint || "");
  const model = fields.aiModel && fields.aiModel.value ? fields.aiModel.value : (providerDefaults.model || providerDefaults.model_identifier || "");
  const allowed = await ensureAiProviderOriginPermission(providerId, endpoint);
  if (!allowed) {
    fields.saveDeepseekApiKey.disabled = false;
    showActionFeedback("error", "未获得该 AI 服务域名权限，配置未保存。");
    return { ok: false, error_code: "AI_PROVIDER_ORIGIN_PERMISSION_REQUIRED" };
  }
  const type = providerId === "deepseek" ? "SAVE_DEEPSEEK_API_KEY" : "SAVE_AI_PROVIDER_CONFIG";
  const response = await send(type, {
    provider_id: providerId,
    endpoint,
    model,
    api_key: fields.deepseekApiKey.value,
    storage_mode: selectedDeepSeekStorageMode(),
  });
  if (response && response.ok) fields.deepseekApiKey.value = "";
  fields.saveDeepseekApiKey.disabled = false;
  const provider = response && (response.ai_provider || response.deepseek_provider);
  if (provider) renderDeepSeekProvider(provider, response.ai_providers);
  if (response && response.ok) {
    viewState.aiProviderFormDirty = false;
    showActionFeedback("success", `${aiProviderName(provider || { provider: providerId })} 密钥已保存。可测试评分，或回到 BOSS 点「AI 评分」。`);
    await refresh();
  } else {
    showActionFeedback("error", responseErrorText(response, "AI 服务配置保存失败。"));
  }
  return response;
}

async function clearDeepSeekApiKey() {
  fields.clearDeepseekApiKey.disabled = true;
  fields.deepseekApiKey.value = "";
  const providerId = selectedAiProviderId();
  const type = providerId === "deepseek" ? "CLEAR_DEEPSEEK_API_KEY" : "CLEAR_AI_PROVIDER_CONFIG";
  const response = await send(type, { provider_id: providerId });
  fields.clearDeepseekApiKey.disabled = false;
  const provider = response && (response.ai_provider || response.deepseek_provider);
  if (provider) renderDeepSeekProvider(provider, response.ai_providers);
  if (response && response.ok) {
    showActionFeedback("success", `${aiProviderName(provider || { provider: providerId })} Key 已清除。`);
    await refresh();
  } else {
    showActionFeedback("error", responseErrorText(response, "AI 服务 Key 清除失败。"));
  }
  return response;
}

function selectedDeepSeekStorageMode() {
  return fields.deepseekStorageModeSelect && fields.deepseekStorageModeSelect.value === "SESSION" ? "SESSION" : "DEVICE";
}

function markAiProviderFormDirty() {
  if (viewState.rendering_settings) return;
  viewState.aiProviderFormDirty = true;
}

async function handleAiProviderSelectionChange() {
  const providerId = selectedAiProviderId();
  const selectionSeq = ++viewState.latestAiProviderSelectionSeq;
  const provider = providerStateForId(providerId);
  if (!provider || provider.configured !== true) {
    viewState.aiProviderFormDirty = false;
    viewState.aiProvider = provider;
    viewState.deepseekProvider = provider;
    populateAiProviderForm(provider, true);
    renderDeepSeekProvider(provider, viewState.aiProviders);
    showActionFeedback("info", `${aiProviderName(provider)} 尚未配置，请输入 API Key 后保存。`);
    return { ok: true, ai_provider: provider };
  }

  const response = await send("SELECT_AI_PROVIDER", { provider_id: providerId });
  if (selectionSeq !== viewState.latestAiProviderSelectionSeq || selectedAiProviderId() !== providerId) return response;
  if (response && response.ok && response.ai_provider) {
    viewState.aiProviderFormDirty = false;
    renderDeepSeekProvider(response.ai_provider, response.ai_providers);
    showActionFeedback("success", `已切换到 ${aiProviderName(response.ai_provider)}。`);
    await refresh();
  } else {
    await refresh();
    showActionFeedback("error", responseErrorText(response, `${aiProviderName(provider)} 切换失败。`));
  }
  return response;
}

async function changeDeepSeekStorageMode() {
  const providerConfigured = viewState.aiProvider && viewState.aiProvider.configured === true;
  const providerId = selectedAiProviderId();
  if (!providerConfigured) {
    showActionFeedback("info", `请先保存 ${aiProviderName(viewState.aiProvider)} API Key，再切换保存方式。`);
    return;
  }
  const type = providerId === "deepseek" ? "SET_DEEPSEEK_KEY_STORAGE_MODE" : "SET_AI_PROVIDER_STORAGE_MODE";
  const response = await send(type, { provider_id: providerId, storage_mode: selectedDeepSeekStorageMode() });
  const provider = response && (response.ai_provider || response.deepseek_provider);
  if (provider) renderDeepSeekProvider(provider, response.ai_providers);
  if (response && response.ok) {
    showActionFeedback("success", `${aiProviderName(provider || viewState.aiProvider)} Key 保存方式已更新。`);
    await refresh();
  } else {
    showActionFeedback("error", responseErrorText(response, "AI 服务 Key 保存方式更新失败。"));
  }
}

function renderCurrentResumeProbeStatus(probe, fallbackCode = "") {
  if (!fields.currentResumeProbeStatus) return;
  const source = probe && typeof probe === "object" ? probe : null;
  let kind = "error";
  let message = responseErrorText({ error_code: fallbackCode || "CURRENT_RESUME_TEXT_LAYER_PROBE_FAILED" }, "当前完整简历读取验证失败。");
  if (source && source.ok === true) {
    const pages = Number(source.rendered_page_count || 0);
    const declared = Number(source.declared_page_count || 0);
    const spans = Number(source.readable_span_count || 0);
    const characters = Number(source.readable_character_count || 0);
    if (source.completeness_status === "COMPLETE") {
      kind = "success";
      message = `验证通过：已读取 ${pages} / ${declared} 页、${spans} 个文字节点、${characters} 个字符；正文未导出，未调用 AI。`;
    } else if (source.completeness_status === "PARTIAL") {
      kind = "warning";
      message = `文字层可读，但当前仅渲染 ${pages} / ${declared} 页。请在简历窗口中手动滚动到底后再次验证。`;
    } else {
      kind = "warning";
      message = `文字层可读：当前检测到 ${pages} 页、${spans} 个文字节点、${characters} 个字符；页面总数未知，请手动滚动到底后再次验证。`;
    }
  }
  fields.currentResumeProbeStatus.className = `current-resume-probe-status ${kind}`;
  setText(fields.currentResumeProbeStatus, message);
}

async function probeCurrentResumeTextLayer() {
  if (viewState.currentResumeProbeInFlight || !fields.probeCurrentResumeTextLayer) return;
  viewState.currentResumeProbeInFlight = true;
  fields.probeCurrentResumeTextLayer.disabled = true;
  fields.currentResumeProbeStatus.className = "current-resume-probe-status";
  setText(fields.currentResumeProbeStatus, "正在检查当前打开的简历文字层...");
  try {
    const response = await send("PROBE_CURRENT_RESUME_TEXT_LAYER");
    renderCurrentResumeProbeStatus(response && response.current_resume_probe, response && response.error_code);
  } finally {
    viewState.currentResumeProbeInFlight = false;
    fields.probeCurrentResumeTextLayer.disabled = false;
  }
}

function updateResumeLibraryVisibility() {
  if (fields.resumeLibraryLink) fields.resumeLibraryLink.hidden = !viewState.resumeLibraryEnabled;
  if (fields.importCurrentResumeToLibrary) {
    fields.importCurrentResumeToLibrary.hidden = !viewState.resumeLibraryEnabled || !viewState.currentResumeReviewResult;
    fields.importCurrentResumeToLibrary.disabled = viewState.currentResumeReviewInFlight;
  }
}

function renderResumeLibraryFeature(feature) {
  const enabled = Boolean(feature && feature.enabled === true);
  viewState.resumeLibraryEnabled = enabled;
  if (fields.enableResumeLibrary) {
    fields.enableResumeLibrary.checked = enabled;
    fields.enableResumeLibrary.disabled = false;
  }
  if (fields.resumeLibraryFeatureHint) {
    setText(
      fields.resumeLibraryFeatureHint,
      enabled
        ? "已开启；可进入简历库，并把当前完整简历的快速审查来源导入本地库。"
        : "默认关闭；当前完整简历仍可直接分析，不会保存到简历库。",
    );
  }
  updateResumeLibraryVisibility();
}

function setCurrentResumeReviewStatus(message, kind = "") {
  if (!fields.currentResumeReviewStatus) return;
  fields.currentResumeReviewStatus.className = `current-resume-review-status ${kind}`.trim();
  setText(fields.currentResumeReviewStatus, message);
}

function appendCurrentResumeReviewList(parent, title, values) {
  const items = (Array.isArray(values) ? values : [])
    .map((value) => String(value || "").trim())
    .filter(Boolean)
    .slice(0, 10);
  if (!items.length) return;
  const section = document.createElement("section");
  section.className = "current-resume-review-group";
  const heading = document.createElement("h5");
  heading.textContent = title;
  section.appendChild(heading);
  const list = document.createElement("ul");
  items.forEach((value) => {
    const item = document.createElement("li");
    item.textContent = value;
    list.appendChild(item);
  });
  section.appendChild(list);
  parent.appendChild(section);
}

function clearCurrentResumeReviewResult() {
  viewState.currentResumeReviewResult = null;
  if (fields.currentResumeReviewResult) {
    fields.currentResumeReviewResult.textContent = "";
    fields.currentResumeReviewResult.hidden = true;
  }
  updateResumeLibraryVisibility();
}

function renderCurrentResumeReviewResult(result) {
  const source = result && typeof result === "object" ? result : {};
  const candidate = Array.isArray(source.candidates) ? source.candidates[0] : null;
  if (source.schema_version !== "resume_review_result.v1" || source.mode !== "DEEP_ANALYSIS" || !candidate) {
    clearCurrentResumeReviewResult();
    setCurrentResumeReviewStatus("AI 返回的简历分析结构不可用，请重新分析。", "error");
    return false;
  }
  viewState.currentResumeReviewResult = source;
  const container = fields.currentResumeReviewResult;
  container.textContent = "";
  const heading = document.createElement("h4");
  heading.textContent = "当前完整简历分析";
  container.appendChild(heading);
  if (source.summary) {
    const summary = document.createElement("p");
    summary.textContent = source.summary;
    container.appendChild(summary);
  }
  if (candidate.job_match_score !== null && Number.isInteger(candidate.job_match_score)) {
    const score = document.createElement("div");
    score.className = "current-resume-review-score";
    score.textContent = `岗位匹配：${candidate.job_match_score} / 100`;
    container.appendChild(score);
  }
  if (candidate.summary) {
    const summary = document.createElement("p");
    summary.textContent = candidate.summary;
    container.appendChild(summary);
  }
  appendCurrentResumeReviewList(container, "主要优势", candidate.strengths);
  appendCurrentResumeReviewList(container, "局限与未明确项", candidate.limitations);
  appendCurrentResumeReviewList(container, "职业轨迹", candidate.career_trajectory);
  appendCurrentResumeReviewList(container, "能力证据", candidate.capability_evidence);
  appendCurrentResumeReviewList(container, "一致性与真实性观察", candidate.credibility_notes);
  appendCurrentResumeReviewList(container, "风险与信息缺口", candidate.risks_and_unknowns);
  appendCurrentResumeReviewList(container, "岗位匹配依据", candidate.job_match_reasons);
  if (source.conclusion) {
    const conclusion = document.createElement("section");
    conclusion.className = "current-resume-review-group";
    const conclusionHeading = document.createElement("h5");
    conclusionHeading.textContent = "综合结论";
    const conclusionText = document.createElement("p");
    conclusionText.textContent = source.conclusion;
    conclusion.appendChild(conclusionHeading);
    conclusion.appendChild(conclusionText);
    container.appendChild(conclusion);
  }
  container.hidden = false;
  setCurrentResumeReviewStatus("分析完成；结果仅在本次分析中保留。", "success");
  updateResumeLibraryVisibility();
  return true;
}

async function runCurrentResumeReview() {
  if (viewState.currentResumeReviewInFlight || !fields.runCurrentResumeReview) return;
  viewState.currentResumeReviewInFlight = true;
  clearCurrentResumeReviewResult();
  fields.runCurrentResumeReview.disabled = true;
  if (fields.probeCurrentResumeTextLayer) fields.probeCurrentResumeTextLayer.disabled = true;
  setCurrentResumeReviewStatus("正在读取完整文字层、本地脱敏并调用 AI...", "running");
  try {
    const response = await send("RUN_CURRENT_RESUME_REVIEW");
    if (response && response.ok) {
      renderCurrentResumeReviewResult(response.result);
    } else {
      setCurrentResumeReviewStatus(responseErrorWithDetailText(response, "当前完整简历分析失败。"), "error");
    }
  } finally {
    viewState.currentResumeReviewInFlight = false;
    fields.runCurrentResumeReview.disabled = false;
    if (fields.probeCurrentResumeTextLayer) fields.probeCurrentResumeTextLayer.disabled = false;
    updateResumeLibraryVisibility();
  }
}

async function changeResumeLibraryFeature() {
  if (!fields.enableResumeLibrary) return;
  const requested = fields.enableResumeLibrary.checked === true;
  fields.enableResumeLibrary.disabled = true;
  const response = await send("SET_RESUME_LIBRARY_FEATURE", { enabled: requested });
  if (response && response.ok) {
    renderResumeLibraryFeature(response.resume_library_feature);
    showActionFeedback("success", requested ? "简历库已开启。" : "简历库已关闭；已有本地数据未被删除。");
  } else {
    renderResumeLibraryFeature({ enabled: viewState.resumeLibraryEnabled });
    showActionFeedback("error", responseErrorText(response, "简历库设置更新失败。"));
  }
}

async function openCurrentResumeInLibrary() {
  if (!viewState.resumeLibraryEnabled || !viewState.currentResumeReviewResult || !fields.importCurrentResumeToLibrary) return;
  fields.importCurrentResumeToLibrary.disabled = true;
  const response = await send("OPEN_RESUME_LIBRARY_IMPORT");
  fields.importCurrentResumeToLibrary.disabled = false;
  if (response && response.ok) {
    showActionFeedback("success", "已打开简历库；请按页面提示建立或解锁本地库。" );
  } else {
    showActionFeedback("error", responseErrorText(response, "当前完整简历导入失败。"));
  }
}

function bindScoringTest() {
  const output = fields.testScoringResult;
  const show = (text, status) => {
    output.hidden=false;
    output.className="form-feedback "+status;
    output.textContent=text;
  };
  let target=null;
  let pending=false;
  fields.testScoring.addEventListener("click", e=>{
    if(!e.isTrusted||pending)return;
    const active=viewState.aiProvider;
    if(!active?.configured||viewState.aiProviderFormDirty||fields.deepseekApiKey.value)
      return show("请先保存当前 AI 服务配置，再测试评分。","error");
    target={providerId:active.provider_id,model:active.model,endpoint:active.endpoint};
    setText(document.getElementById("testDestination"),active.provider+" · "+new URL(active.endpoint).origin+" · "+active.model);
    fields.testDialog.showModal();
  });
  document.getElementById("testCancel").onclick=()=>fields.testDialog.close();
  document.getElementById("testConfirm").onclick=async e=>{
    if(!e.isTrusted||pending||!target||!fields.testDialog.open)return;
    pending=true;
    fields.testDialog.close();
    fields.testScoring.disabled=true;
    show("正在用 1 份虚构资料验证评分…","info");
    const response=await send("TEST_AI_SCORING",target);
    pending=false;
    fields.testScoring.disabled=!viewState.aiProvider?.configured;
    if(!response.ok)return show("测试未通过 · "+responseErrorText(response,"服务未返回可用分数。")+(response.detail?" "+response.detail:""),"error");
    const b=response.breakdown;
    show("测试通过 · 虚构样例 "+response.score+" 分（满分 100）｜要求 "+b.requirement_match+"　经验 "+b.experience_match+"　技能 "+b.skill_match+"　证据 "+b.evidence_quality+"　完整度 "+b.information_completeness,"success");
  };
}
function bind() {
  bindScoringTest();
  setDisclosureExpanded(fields.toggleJobProfileStorageHint, fields.jobProfileStorageHint, false);
  setDisclosureExpanded(fields.toggleKeywordRulePanel, fields.keywordRulePanel, false);
  if (fields.openDeepseekConfig) fields.openDeepseekConfig.addEventListener("click", openDeepseekConfig);
  if (fields.toggleJobProfileStorageHint) {
    fields.toggleJobProfileStorageHint.addEventListener("click", () => toggleDisclosure(fields.toggleJobProfileStorageHint, fields.jobProfileStorageHint));
  }
  if (fields.toggleKeywordRulePanel) {
    fields.toggleKeywordRulePanel.addEventListener("click", () => toggleDisclosure(fields.toggleKeywordRulePanel, fields.keywordRulePanel));
  }
  fields.saveSettings.addEventListener("click", saveSettings);
  fields.saveDeepseekApiKey.addEventListener("click", saveDeepSeekApiKey);
  fields.clearDeepseekApiKey.addEventListener("click", clearDeepSeekApiKey);
  fields.openDeepseekKeyTutorial.addEventListener("click", openDeepseekKeyTutorial);
  fields.deepseekStorageModeSelect.addEventListener("change", changeDeepSeekStorageMode);
  if (fields.aiProviderSelect) fields.aiProviderSelect.addEventListener("change", handleAiProviderSelectionChange);
  if (fields.aiEndpoint) fields.aiEndpoint.addEventListener("input", markAiProviderFormDirty);
  if (fields.aiModel) fields.aiModel.addEventListener("input", markAiProviderFormDirty);
  if (fields.deepseekApiKey) fields.deepseekApiKey.addEventListener("input", markAiProviderFormDirty);
  fields.jobProfileSelect.addEventListener("change", handleJobProfileSelectionChange);
  fields.newJobProfile.addEventListener("click", () => requestJobProfileSwitch("@new"));
  fields.deleteJobProfile.addEventListener("click", deleteCurrentJobProfile);
  fields.optimizeJobRequirements.addEventListener("click", optimizeJobRequirements);
  if (fields.applyJobRequirementsDraft) fields.applyJobRequirementsDraft.addEventListener("click", applyJobRequirementsDraft);
  if (fields.discardJobRequirementsDraft) fields.discardJobRequirementsDraft.addEventListener("click", discardJobRequirementsDraft);
  fields.jobProfileName.addEventListener("input", markJobProfileDirty);
  fields.jobTitle.addEventListener("input", markJobProfileDirty);
  fields.locations.addEventListener("input", markJobProfileDirty);
  fields.titleKeywords.addEventListener("input", () => { markJobProfileDirty(); refreshKeywordRuleHint(); });
  fields.keywordMatchRule.addEventListener("change", () => { markJobProfileDirty(); refreshKeywordRuleHint(); });
  fields.mustHave.addEventListener("input", markJobProfileDirty);
  fields.persistJobProfile.addEventListener("change", markJobProfileDirty);
  fields.saveAndSwitchJobProfile.addEventListener("click", () => {
    const key = viewState.pending_job_profile_key;
    void saveSettings({ switchAfterKey: key });
  });
  fields.discardAndSwitchJobProfile.addEventListener("click", () => {
    const key = viewState.pending_job_profile_key;
    viewState.job_profile_dirty = false;
    void applyJobProfileSelection(key);
  });
  fields.cancelSwitchJobProfile.addEventListener("click", () => {
    closeUnsavedJobProfileDialog();
    restoreJobProfileSelection();
  });
  if (fields.probeCurrentResumeTextLayer) fields.probeCurrentResumeTextLayer.addEventListener("click", probeCurrentResumeTextLayer);
  if (fields.runCurrentResumeReview) fields.runCurrentResumeReview.addEventListener("click", runCurrentResumeReview);
  if (fields.enableResumeLibrary) fields.enableResumeLibrary.addEventListener("change", changeResumeLibraryFeature);
  if (fields.importCurrentResumeToLibrary) fields.importCurrentResumeToLibrary.addEventListener("click", openCurrentResumeInLibrary);
}
const settingsMode = location.search === "?settings";
document.body.classList.toggle("settings-mode", settingsMode);
fields.configDetails.open = settingsMode;
fields.configDetails.hidden = !settingsMode;
fields.currentResumeReviewDetails.hidden = settingsMode;
fields.currentResumeReviewDetails.open = !settingsMode;
document.getElementById("goSettings").hidden = settingsMode;
if (settingsMode) {
  document.title = "筛选助手 · 筛选设置";
  document.getElementById("title").textContent = "筛选设置";
  document.getElementById("jobConfigDetails").open = true;
  fields.deepseekConfigDetails.open = true;
}
bind();
refresh();
