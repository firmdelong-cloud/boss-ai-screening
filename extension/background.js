importScripts(
  "provider_catalog.js",
  "settings_schema.js",
  "runtime_state.js",
  "audit_log.js",
  "message_protocol.js",
  "resume_review_core.js",
  "resume_review_storage.js",
  "resume_review_ai.js",
  "ai_prescreen.js",
  "screening_adapter.js",
);

const LOCAL_KEYS = {
  settings: "extension_settings.v1",
  runtime: "extension_runtime_state.v1",
  logs: "extension_audit_log.v1",
  aiProviderConfigsDevice: "ai_provider_configs_device.v1",
  deepseekApiKeyDevice: "deepseek_api_key_device.v1",
  jobProfiles: "extension_job_profiles.v1",
  activeJobProfileKey: "extension_active_job_profile.v1",
  resumeLibraryFeature: "resume_library_feature.v1",
};
const SESSION_KEYS = {
  aiProviderConfigsSession: "ai_provider_configs_session.v1",
  deepseekApiKeySession: "deepseek_api_key_session.v1",
  settingsSession: "extension_settings_session.v1",
  jobProfiles: "extension_job_profiles_session.v1",
  activeJobProfileKey: "extension_active_job_profile_session.v1",
};
const JOB_PROFILE_SCHEMA_VERSION = "job_profile.v1";
const JOB_PROFILES_SCHEMA_VERSION = "job_profiles.v1";
const MAX_JOB_PROFILES = 30;
const DEEPSEEK_STORAGE_MODES = new Set(["DEVICE", "SESSION"]);
const EXPECTED_CONTENT_BRIDGE_VERSION = "m2a-content-bridge-list-card-resume-probe-v1";
const MESSAGE_TIMEOUT_MS = 4000;
const LIST_CARD_PROFILE_SCHEMA_VERSION = "candidate_list_loaded_profile.v2";
const MAX_SESSION_PROFILES = 120;
const RESUME_LIBRARY_FEATURE_SCHEMA = "resume_library_feature.v1";
const RESUME_IMPORT_HANDOFF_TTL_MS = 5 * 60 * 1000;

let memoryDeepSeekApiKey = "";
let memorySessionSettings = null;
let aiRequestActive = 0;
const aiRequestWaiters = [];
let resumeReviewInFlight = false;
const resumeReviewLibraryMaintenance = BossResumeReviewStorage.createLibrary({ enforceTrustedAccess: false });
const resumeImportHandoffs = new Map();
const resumeImportExpiryTimers = new Map();

function setTrustedStorageAccess(area) {
  if (!area || typeof area.setAccessLevel !== "function") return;
  try {
    const result = area.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
    if (result && typeof result.catch === "function") result.catch(() => {});
  } catch (_error) {
    // Older Chrome-like test runtimes may not implement storage access levels.
  }
}

function configureStorageAccessLevels() {
  if (!chrome.storage) return;
  setTrustedStorageAccess(chrome.storage.local);
  setTrustedStorageAccess(chrome.storage.session);
}

configureStorageAccessLevels();

function addChromeEventListener(eventTarget, listener) {
  if (eventTarget && typeof eventTarget.addListener === "function") eventTarget.addListener(listener);
}

function storageGet(area, keys) {
  if (!area || typeof area.get !== "function") return Promise.resolve({});
  return new Promise((resolve) => area.get(keys, resolve));
}

function storageSet(area, values) {
  if (!area || typeof area.set !== "function") return Promise.resolve();
  return new Promise((resolve) => area.set(values, resolve));
}

function storageRemove(area, keys) {
  if (!area) return Promise.resolve();
  return new Promise((resolve) => {
    if (area && typeof area.remove === "function") area.remove(keys, resolve);
    else {
      const values = {};
      (Array.isArray(keys) ? keys : [keys]).forEach((key) => { values[key] = undefined; });
      area.set(values, resolve);
    }
  });
}

function sessionStorageArea() {
  return chrome.storage && chrome.storage.session ? chrome.storage.session : chrome.storage.local;
}

function deepSeekKeyStorageArea() {
  return chrome.storage && chrome.storage.session ? chrome.storage.session : null;
}

function deepSeekDeviceStorageArea() {
  return chrome.storage && chrome.storage.local ? chrome.storage.local : null;
}

function normalizeDeepSeekStorageMode(raw) {
  return DEEPSEEK_STORAGE_MODES.has(raw) ? raw : "DEVICE";
}

function settingsSessionStorageArea() {
  return chrome.storage && chrome.storage.session ? chrome.storage.session : null;
}

function normalizeResumeLibraryFeature(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  return {
    schema_version: RESUME_LIBRARY_FEATURE_SCHEMA,
    enabled: source.enabled === true,
  };
}

async function getResumeLibraryFeature() {
  const stored = await storageGet(chrome.storage.local, [LOCAL_KEYS.resumeLibraryFeature]);
  return normalizeResumeLibraryFeature(stored[LOCAL_KEYS.resumeLibraryFeature]);
}

async function setResumeLibraryFeature(enabled) {
  const feature = normalizeResumeLibraryFeature({ enabled: enabled === true });
  await storageSet(chrome.storage.local, { [LOCAL_KEYS.resumeLibraryFeature]: feature });
  if (!feature.enabled) clearResumeImportHandoffs();
  return { ok: true, resume_library_feature: feature };
}

function safeJobProfileName(raw, settings) {
  const requested = String(raw || "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (requested) return requested;
  const title = settings && settings.job_profile ? String(settings.job_profile.title || "").trim() : "";
  return title.slice(0, 120);
}

function normalizeJobProfile(raw, storageMode = "DEVICE") {
  const source = raw && typeof raw === "object" ? raw : {};
  const settings = BossExtensionSettingsSchema.normalizeSettings(source.settings || source);
  const profileKey = String(source.profile_key || source.job_key || "").trim().slice(0, 120);
  const name = safeJobProfileName(source.name || source.profile_name, settings);
  if (!profileKey || !name) return null;
  return {
    schema_version: JOB_PROFILE_SCHEMA_VERSION,
    profile_key: profileKey,
    name,
    settings,
    updated_at: typeof source.updated_at === "string" ? source.updated_at.slice(0, 80) : "",
    storage_mode: storageMode === "SESSION" ? "SESSION" : "DEVICE",
  };
}

function profilesFromStored(raw, storageMode) {
  const values = Array.isArray(raw && raw.profiles) ? raw.profiles : (Array.isArray(raw) ? raw : []);
  const profiles = [];
  const seen = new Set();
  values.forEach((value) => {
    const profile = normalizeJobProfile(value, storageMode);
    if (!profile || seen.has(profile.profile_key)) return;
    seen.add(profile.profile_key);
    profiles.push(profile);
  });
  return profiles;
}

async function getJobProfiles() {
  const sessionArea = settingsSessionStorageArea();
  const [localStored, sessionStored] = await Promise.all([
    storageGet(chrome.storage.local, [LOCAL_KEYS.jobProfiles]),
    sessionArea ? storageGet(sessionArea, [SESSION_KEYS.jobProfiles]) : Promise.resolve({}),
  ]);
  const result = [];
  const seen = new Set();
  [...profilesFromStored(sessionStored[SESSION_KEYS.jobProfiles], "SESSION"), ...profilesFromStored(localStored[LOCAL_KEYS.jobProfiles], "DEVICE")].forEach((profile) => {
    if (seen.has(profile.profile_key)) return;
    seen.add(profile.profile_key);
    result.push(profile);
  });
  return result.slice(0, MAX_JOB_PROFILES);
}

async function getProfilesFromArea(area, key, storageMode) {
  if (!area) return [];
  const stored = await storageGet(area, [key]);
  return profilesFromStored(stored[key], storageMode).slice(0, MAX_JOB_PROFILES);
}

async function setProfilesInArea(area, key, profiles, storageMode) {
  if (!area) return [];
  const normalized = (Array.isArray(profiles) ? profiles : [])
    .map((profile) => normalizeJobProfile(profile, storageMode))
    .filter(Boolean)
    .slice(0, MAX_JOB_PROFILES);
  if (!normalized.length) {
    await storageRemove(area, [key]);
    return [];
  }
  await storageSet(area, {
    [key]: {
      schema_version: JOB_PROFILES_SCHEMA_VERSION,
      profiles: normalized,
    },
  });
  return normalized;
}

async function getActiveJobProfileKey() {
  const sessionArea = settingsSessionStorageArea();
  const [localStored, sessionStored] = await Promise.all([
    storageGet(chrome.storage.local, [LOCAL_KEYS.activeJobProfileKey]),
    sessionArea ? storageGet(sessionArea, [SESSION_KEYS.activeJobProfileKey]) : Promise.resolve({}),
  ]);
  const sessionKey = typeof sessionStored[SESSION_KEYS.activeJobProfileKey] === "string" ? sessionStored[SESSION_KEYS.activeJobProfileKey].slice(0, 120) : "";
  if (sessionKey) return sessionKey;
  return typeof localStored[LOCAL_KEYS.activeJobProfileKey] === "string" ? localStored[LOCAL_KEYS.activeJobProfileKey].slice(0, 120) : "";
}

async function getActiveJobProfileState() {
  const profiles = await getJobProfiles();
  const activeKey = await getActiveJobProfileKey();
  const active = profiles.find((profile) => profile.profile_key === activeKey) || null;
  return { profiles, active, active_job_profile_key: active ? active.profile_key : "", active_storage_mode: active ? active.storage_mode : "" };
}

async function readSessionSettings() {
  if (memorySessionSettings) return BossExtensionSettingsSchema.normalizeSettings(memorySessionSettings);
  const area = settingsSessionStorageArea();
  if (!area) return null;
  const stored = await storageGet(area, [SESSION_KEYS.settingsSession]);
  if (!stored[SESSION_KEYS.settingsSession]) return null;
  const migrated = BossExtensionSettingsSchema.migrateSettings(stored[SESSION_KEYS.settingsSession]);
  if (!migrated.ok) return null;
  memorySessionSettings = migrated.settings;
  return migrated.settings;
}

async function writeSessionSettings(settings) {
  const normalized = BossExtensionSettingsSchema.normalizeSettings(settings);
  memorySessionSettings = normalized;
  const area = settingsSessionStorageArea();
  if (area) await storageSet(area, { [SESSION_KEYS.settingsSession]: normalized });
  return normalized;
}

async function clearSessionSettings() {
  memorySessionSettings = null;
  const area = settingsSessionStorageArea();
  if (area) await storageRemove(area, [SESSION_KEYS.settingsSession]);
}

async function getSettings() {
  const profileState = await getActiveJobProfileState();
  if (profileState.active) return profileState.active.settings;
  const sessionSettings = await readSessionSettings();
  if (sessionSettings) return sessionSettings;
  const stored = await storageGet(chrome.storage.local, [LOCAL_KEYS.settings]);
  const migrated = BossExtensionSettingsSchema.migrateSettings(stored[LOCAL_KEYS.settings]);
  if (!migrated.ok) {
    const normalized = BossExtensionSettingsSchema.normalizeSettings(stored[LOCAL_KEYS.settings]);
    const keywordRule = BossExtensionSettingsSchema.keywordRuleValidation(normalized);
    if (!keywordRule.ok && keywordRule.error_code === "KEYWORD_RULE_REQUIRES_TWO") return normalized;
    return BossExtensionSettingsSchema.normalizeSettings();
  }
  if (migrated.migrated_legacy_fields.length) {
    await addLog("warn", "legacy_settings_ignored", `Ignored legacy local-panel fields: ${migrated.migrated_legacy_fields.join(", ")}`);
  }
  return migrated.settings;
}

async function saveSettings(raw, options = {}) {
  const existing = await getSettings();
  const requested = raw && typeof raw === "object" ? raw : {};
  const normalized = BossExtensionSettingsSchema.normalizeSettings(requested);
  const existingJobKey = existing && existing.job_profile && existing.job_profile.job_key;
  const requestedJobKey = requested.job_profile && requested.job_profile.job_key;
  const hasExplicitProfileKey = Object.prototype.hasOwnProperty.call(options, "profile_key");
  const requestedProfileKey = hasExplicitProfileKey ? String(options.profile_key || "").trim() : "";
  const jobKey = hasExplicitProfileKey && !requestedProfileKey
    ? makeStableJobKey(normalized)
    : (requestedJobKey && requestedJobKey !== "UNKNOWN"
      ? requestedJobKey
      : (existingJobKey && existingJobKey !== "UNKNOWN" ? existingJobKey : makeStableJobKey(normalized)));
  const prepared = {
    ...requested,
    schema_version: requested.schema_version || BossExtensionSettingsSchema.SCHEMA_VERSION,
    job_profile: { ...(requested.job_profile || {}), job_key: jobKey },
  };
  const validation = BossExtensionSettingsSchema.validateSettings(prepared);
  if (!validation.ok) return { ok: false, errors: validation.errors };
  const job = validation.settings.job_profile;
  if (!job.title && !job.must_have.length) {
    return { ok: false, errors: ["保存自定义岗位时，请填写岗位名称或岗位要求。直接按 BOSS 当前职位评分无需保存岗位。"] };
  }
  const keywordRule = BossExtensionSettingsSchema.keywordRuleValidation(validation.settings);
  if (!keywordRule.ok) return { ok: false, errors: [keywordRule.message] };
  const previousSettings = BossExtensionSettingsSchema.normalizeSettings(existing);
  const previousSignature = screeningSettingsSignature(previousSettings);
  const nextSignature = screeningSettingsSignature(validation.settings);
  const persistLocal = options.persist_local !== false;
  const profileName = safeJobProfileName(options.profile_name, validation.settings);
  const profileState = await getActiveJobProfileState();
  let profileKey = hasExplicitProfileKey
    ? String(options.profile_key || "").trim().slice(0, 120)
    : profileState.active_job_profile_key;
  if (!profileName) return { ok: false, errors: ["请填写岗位配置名称"] };
  profileKey = profileKey || `job-profile-${makeRequestId("profile")}`;
  const profileStorageMode = persistLocal ? "DEVICE" : "SESSION";
  const targetArea = persistLocal ? chrome.storage.local : settingsSessionStorageArea();
  const targetProfilesKey = persistLocal ? LOCAL_KEYS.jobProfiles : SESSION_KEYS.jobProfiles;
  const targetActiveKey = persistLocal ? LOCAL_KEYS.activeJobProfileKey : SESSION_KEYS.activeJobProfileKey;
  if (!targetArea) return { ok: false, errors: ["当前浏览器不支持会话保存"] };
  const targetProfiles = await getProfilesFromArea(targetArea, targetProfilesKey, profileStorageMode);
  const profile = normalizeJobProfile({
    profile_key: profileKey,
    name: profileName,
    settings: validation.settings,
    updated_at: new Date().toISOString(),
  }, profileStorageMode);
  await setProfilesInArea(
    targetArea,
    targetProfilesKey,
    [profile, ...targetProfiles.filter((item) => item.profile_key !== profileKey)],
    profileStorageMode,
  );
  const otherArea = persistLocal ? settingsSessionStorageArea() : chrome.storage.local;
  const otherProfilesKey = persistLocal ? SESSION_KEYS.jobProfiles : LOCAL_KEYS.jobProfiles;
  const otherMode = persistLocal ? "SESSION" : "DEVICE";
  const otherProfiles = await getProfilesFromArea(otherArea, otherProfilesKey, otherMode);
  await setProfilesInArea(otherArea, otherProfilesKey, otherProfiles.filter((item) => item.profile_key !== profileKey), otherMode);
  await storageSet(targetArea, { [targetActiveKey]: profileKey });
  if (persistLocal) {
    await storageSet(chrome.storage.local, { [LOCAL_KEYS.settings]: validation.settings, [LOCAL_KEYS.activeJobProfileKey]: profileKey });
    await clearSessionSettings();
    await storageRemove(settingsSessionStorageArea(), [SESSION_KEYS.activeJobProfileKey]);
  } else {
    await writeSessionSettings(validation.settings);
    await storageRemove(chrome.storage.local, [LOCAL_KEYS.settings]);
    const localActive = await storageGet(chrome.storage.local, [LOCAL_KEYS.activeJobProfileKey]);
    if (localActive[LOCAL_KEYS.activeJobProfileKey] === profileKey) {
      const localRemaining = await getProfilesFromArea(chrome.storage.local, LOCAL_KEYS.jobProfiles, "DEVICE");
      if (localRemaining.length) await storageSet(chrome.storage.local, { [LOCAL_KEYS.activeJobProfileKey]: localRemaining[0].profile_key });
      else await storageRemove(chrome.storage.local, [LOCAL_KEYS.activeJobProfileKey]);
    }
  }
  if (previousSignature !== nextSignature) {
    notifyInlineSettings();
  }
  await addLog("info", "settings_saved", "Extension settings saved");
  return { ok: true, settings: validation.settings, job_profiles: await getJobProfiles(), active_job_profile_key: profileKey, persisted_locally: persistLocal };
}

async function selectJobProfile(profileKey) {
  const key = String(profileKey || "").trim().slice(0, 120);
  const profiles = await getJobProfiles();
  if (profileKey === "") {
    // Clear only the active selection and its working copies. Saved profiles stay available.
    await clearSessionSettings();
    await storageRemove(settingsSessionStorageArea(), [SESSION_KEYS.activeJobProfileKey]);
    await storageRemove(chrome.storage.local, [LOCAL_KEYS.activeJobProfileKey, LOCAL_KEYS.settings]);
    notifyInlineSettings();
    return {ok:true,settings:await getSettings(),job_profiles:profiles,active_job_profile_key:""};
  }
  const profile = profiles.find((item) => item.profile_key === key);
  if (!profile) return { ok: false, error_code: "JOB_PROFILE_NOT_FOUND", job_profiles: profiles };
  const area = profile.storage_mode === "SESSION" ? settingsSessionStorageArea() : chrome.storage.local;
  const activeKey = profile.storage_mode === "SESSION" ? SESSION_KEYS.activeJobProfileKey : LOCAL_KEYS.activeJobProfileKey;
  if (!area) return { ok: false, error_code: "JOB_PROFILE_SESSION_UNAVAILABLE", job_profiles: profiles };
  await storageSet(area, { [activeKey]: profile.profile_key });
  if (profile.storage_mode === "SESSION") await writeSessionSettings(profile.settings);
  else {
    await clearSessionSettings();
    await storageSet(chrome.storage.local, { [LOCAL_KEYS.settings]: profile.settings, [LOCAL_KEYS.activeJobProfileKey]: profile.profile_key });
    await storageRemove(settingsSessionStorageArea(), [SESSION_KEYS.activeJobProfileKey]);
  }
  notifyInlineSettings();
  await addLog("info", "job_profile_selected", "Saved job profile selected");
  return { ok: true, settings: profile.settings, job_profiles: profiles, active_job_profile_key: profile.profile_key };
}

async function deleteJobProfile(profileKey) {
  const key = String(profileKey || "").trim().slice(0, 120);
  const profiles = await getJobProfiles();
  const target = profiles.find((item) => item.profile_key === key);
  if (!target) return { ok: false, error_code: "JOB_PROFILE_NOT_FOUND", job_profiles: profiles };
  const targetArea = target.storage_mode === "SESSION" ? settingsSessionStorageArea() : chrome.storage.local;
  const targetListKey = target.storage_mode === "SESSION" ? SESSION_KEYS.jobProfiles : LOCAL_KEYS.jobProfiles;
  const targetProfiles = await getProfilesFromArea(targetArea, targetListKey, target.storage_mode);
  await setProfilesInArea(targetArea, targetListKey, targetProfiles.filter((item) => item.profile_key !== key), target.storage_mode);
  const activeKey = await getActiveJobProfileKey();
  let nextActiveKey = activeKey;
  if (activeKey === key) {
    const nextProfiles = (await getJobProfiles()).filter((item) => item.profile_key !== key);
    const next = nextProfiles[0];
    nextActiveKey = next ? next.profile_key : "";
    await storageRemove(chrome.storage.local, [LOCAL_KEYS.activeJobProfileKey]);
    await storageRemove(settingsSessionStorageArea(), [SESSION_KEYS.activeJobProfileKey]);
    if (next) {
      const nextArea = next.storage_mode === "SESSION" ? settingsSessionStorageArea() : chrome.storage.local;
      const nextActive = next.storage_mode === "SESSION" ? SESSION_KEYS.activeJobProfileKey : LOCAL_KEYS.activeJobProfileKey;
      await storageSet(nextArea, { [nextActive]: next.profile_key });
      if (next.storage_mode === "SESSION") await writeSessionSettings(next.settings);
      else await storageSet(chrome.storage.local, { [LOCAL_KEYS.settings]: next.settings });
    } else {
      await clearSessionSettings();
      await storageRemove(chrome.storage.local, [LOCAL_KEYS.settings]);
    }
    notifyInlineSettings();
  }
  await addLog("info", "job_profile_deleted", "Saved job profile deleted");
  const settings = await getSettings();
  return { ok: true, settings, job_profiles: await getJobProfiles(), active_job_profile_key: nextActiveKey };
}

function makeStableJobKey(settings) {
  const normalized = BossExtensionSettingsSchema.normalizeSettings(settings || {});
  const seed = JSON.stringify({
    title: normalized.job_profile.title,
    locations: normalized.screening_policy.locations,
    keywords: normalized.screening_policy.expected_title_keywords,
    must_have: normalized.job_profile.must_have,
  });
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `job-auto-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function screeningSettingsSignature(settings) {
  const normalized = BossExtensionSettingsSchema.normalizeSettings(settings || {});
  return JSON.stringify({
    job_profile: normalized.job_profile,
    screening_policy: normalized.screening_policy,
  });
}

async function getRuntimeState() {
  const stored = await storageGet(sessionStorageArea(), [LOCAL_KEYS.runtime]);
  return BossRuntimeState.normalizeState(stored[LOCAL_KEYS.runtime]);
}

async function setRuntimeState(nextState) {
  const normalized = BossRuntimeState.normalizeState(nextState);
  await storageSet(sessionStorageArea(), { [LOCAL_KEYS.runtime]: normalized });
  return normalized;
}

async function getLogs() {
  const stored = await storageGet(chrome.storage.local, [LOCAL_KEYS.logs]);
  return BossAuditLog.normalizeLogs(stored[LOCAL_KEYS.logs]);
}

async function addLog(level, event, message, extra = {}) {
  const logs = BossAuditLog.appendLog(await getLogs(), level, event, message, extra);
  await storageSet(chrome.storage.local, { [LOCAL_KEYS.logs]: logs });
  return logs;
}

async function clearLogs() {
  await storageSet(chrome.storage.local, { [LOCAL_KEYS.logs]: [] });
  return [];
}

function sanitizeApiKey(raw) {
  return String(raw || "").trim();
}

function aiProviderCatalog() {
  return globalThis.BossProviderCatalog;
}

function emptyAiProviderStore() {
  return { schema_version: "ai_provider_configs.v1", active_provider_id: "deepseek", providers: {} };
}

function normalizeAiProviderStore(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const catalog = aiProviderCatalog();
  const normalized = emptyAiProviderStore();
  const providers = source.providers && typeof source.providers === "object" ? source.providers : {};
  const knownIds = new Set((catalog && Array.isArray(catalog.PROVIDER_PRESETS) ? catalog.PROVIDER_PRESETS : []).map((item) => item.provider_id));
  Object.keys(providers).forEach((providerId) => {
    if (!knownIds.has(providerId)) return;
    const value = providers[providerId] && typeof providers[providerId] === "object" ? providers[providerId] : {};
    const validation = catalog.validateProviderConfig({ ...value, provider_id: providerId });
    const key = sanitizeApiKey(value.api_key);
    if (!validation.ok || !key) return;
    normalized.providers[providerId] = { ...validation.config, api_key: key };
  });
  const active = String(source.active_provider_id || "").trim();
  if (knownIds.has(active)) normalized.active_provider_id = active;
  return normalized;
}

function hasConfiguredProvider(store, providerId) {
  const id = String(providerId || "").trim();
  return Boolean(id && store && store.providers && store.providers[id] && store.providers[id].api_key);
}

function activeAiProviderIdFromStores(localStore, sessionStore) {
  const catalog = aiProviderCatalog();
  const candidates = [
    String(sessionStore && sessionStore.active_provider_id || "").trim(),
    String(localStore && localStore.active_provider_id || "").trim(),
  ];
  for (const providerId of candidates) {
    if (hasConfiguredProvider(localStore, providerId) || hasConfiguredProvider(sessionStore, providerId)) return providerId;
  }
  const presets = catalog && Array.isArray(catalog.PROVIDER_PRESETS) ? catalog.PROVIDER_PRESETS : [];
  const fallback = presets.find((item) => hasConfiguredProvider(localStore, item.provider_id) || hasConfiguredProvider(sessionStore, item.provider_id));
  return fallback ? fallback.provider_id : "deepseek";
}

async function readAiProviderStore(area, key) {
  if (!area) return emptyAiProviderStore();
  const stored = await storageGet(area, [key]);
  return normalizeAiProviderStore(stored[key]);
}

async function writeAiProviderStore(area, key, store) {
  if (!area) return;
  const normalized = normalizeAiProviderStore(store);
  if (!Object.keys(normalized.providers).length && normalized.active_provider_id === "deepseek") {
    await storageRemove(area, [key]);
    return;
  }
  await storageSet(area, { [key]: normalized });
}

function providerStatusShape(config) {
  const resolved = config || {};
  const configured = !!resolved.api_key;
  const status = configured
    ? (resolved.storage_mode === "SESSION" ? "CONFIGURED_SESSION" : "CONFIGURED_DEVICE")
    : "NOT_CONFIGURED";
  return {
    provider: resolved.provider_name || "AI 服务",
    provider_id: resolved.provider_id || "deepseek",
    provider_kind: resolved.provider_kind || "openai_compatible",
    configured,
    status,
    storage_mode: configured ? resolved.storage_mode : "NOT_CONFIGURED",
    key_is_returned: false,
    model: resolved.model || "",
    model_identifier: resolved.model || "",
    endpoint: resolved.endpoint || "",
    origin_pattern: resolved.origin_pattern || "",
  };
}

async function resolveAiProviderConfig(providerId = "") {
  const localArea = deepSeekDeviceStorageArea();
  const sessionArea = deepSeekKeyStorageArea();
  const catalog = aiProviderCatalog();
  const [localStore, sessionStore, localLegacy, sessionLegacy] = await Promise.all([
    readAiProviderStore(localArea, LOCAL_KEYS.aiProviderConfigsDevice),
    readAiProviderStore(sessionArea, SESSION_KEYS.aiProviderConfigsSession),
    localArea ? storageGet(localArea, [LOCAL_KEYS.deepseekApiKeyDevice]) : Promise.resolve({}),
    sessionArea ? storageGet(sessionArea, [SESSION_KEYS.deepseekApiKeySession]) : Promise.resolve({}),
  ]);
  const requested = String(providerId || activeAiProviderIdFromStores(localStore, sessionStore)).trim() || "deepseek";
  const normalizedId = catalog.normalizeProviderId(requested);
  const sessionConfig = sessionStore.providers[normalizedId];
  const localConfig = localStore.providers[normalizedId];
  if (localConfig && localConfig.api_key) {
    if (sessionConfig && sessionArea) {
      const cleanedSession = { ...sessionStore, providers: { ...sessionStore.providers } };
      delete cleanedSession.providers[normalizedId];
      await writeAiProviderStore(sessionArea, SESSION_KEYS.aiProviderConfigsSession, cleanedSession);
    }
    return { ...localConfig, storage_mode: "DEVICE" };
  }
  if (sessionConfig && sessionConfig.api_key) return { ...sessionConfig, storage_mode: "SESSION" };
  if (normalizedId === "deepseek") {
    const localKey = sanitizeApiKey(localLegacy[LOCAL_KEYS.deepseekApiKeyDevice]);
    const sessionKey = sanitizeApiKey(sessionLegacy[SESSION_KEYS.deepseekApiKeySession] || memoryDeepSeekApiKey);
    const preset = catalog.providerPreset("deepseek");
    if (localKey) {
      if (sessionKey && sessionArea) await storageRemove(sessionArea, [SESSION_KEYS.deepseekApiKeySession]);
      memoryDeepSeekApiKey = "";
      return { ...catalog.normalizeProviderConfig(preset), api_key: localKey, storage_mode: "DEVICE" };
    }
    if (sessionKey) return { ...catalog.normalizeProviderConfig(preset), api_key: sessionKey, storage_mode: "SESSION" };
  }
  const preset = catalog.providerPreset(normalizedId);
  return { ...catalog.normalizeProviderConfig(preset), api_key: "", storage_mode: "NOT_CONFIGURED" };
}

async function selectedAiProviderId() {
  const localArea = deepSeekDeviceStorageArea();
  const sessionArea = deepSeekKeyStorageArea();
  const [localStore, sessionStore, localLegacy, sessionLegacy] = await Promise.all([
    readAiProviderStore(localArea, LOCAL_KEYS.aiProviderConfigsDevice),
    readAiProviderStore(sessionArea, SESSION_KEYS.aiProviderConfigsSession),
    localArea ? storageGet(localArea, [LOCAL_KEYS.deepseekApiKeyDevice]) : Promise.resolve({}),
    sessionArea ? storageGet(sessionArea, [SESSION_KEYS.deepseekApiKeySession]) : Promise.resolve({}),
  ]);
  const legacyDeepSeekConfigured = Boolean(
    sanitizeApiKey(localLegacy[LOCAL_KEYS.deepseekApiKeyDevice])
      || sanitizeApiKey(sessionLegacy[SESSION_KEYS.deepseekApiKeySession])
      || sanitizeApiKey(memoryDeepSeekApiKey),
  );
  const isConfigured = (providerId) => hasConfiguredProvider(localStore, providerId)
    || hasConfiguredProvider(sessionStore, providerId)
    || (providerId === "deepseek" && legacyDeepSeekConfigured);
  const activeCandidates = [sessionStore.active_provider_id, localStore.active_provider_id]
    .map((value) => String(value || "").trim());
  const selected = activeCandidates.find((providerId) => isConfigured(providerId));
  if (selected) return selected;
  const fallback = aiProviderCatalog().PROVIDER_PRESETS.find((item) => isConfigured(item.provider_id));
  return fallback ? fallback.provider_id : "deepseek";
}

async function aiProviderStatus(providerId = "") {
  const resolved = await resolveAiProviderConfig(providerId || await selectedAiProviderId());
  return providerStatusShape(resolved);
}

async function allAiProviderStatuses() {
  const catalog = aiProviderCatalog();
  const statuses = await Promise.all(catalog.PROVIDER_PRESETS.map((item) => aiProviderStatus(item.provider_id)));
  const activeProviderId = await selectedAiProviderId();
  return { active_provider_id: activeProviderId, active_provider: statuses.find((item) => item.provider_id === activeProviderId) || statuses[0], providers: statuses };
}

async function selectAiProvider(providerId = "") {
  const catalog = aiProviderCatalog();
  const requestedId = String(providerId || "").trim();
  const knownProvider = catalog.PROVIDER_PRESETS.find((item) => item.provider_id === requestedId);
  const providerState = await allAiProviderStatuses();
  if (!knownProvider) {
    return {
      ok: false,
      error_code: "AI_PROVIDER_NOT_FOUND",
      ai_provider: providerState.active_provider,
      ai_providers: providerState.providers,
      deepseek_provider: await deepSeekProviderStatus(),
    };
  }

  const resolved = await resolveAiProviderConfig(requestedId);
  if (!resolved.api_key) {
    return {
      ok: false,
      error_code: "AI_PROVIDER_NOT_CONFIGURED",
      ai_provider: providerState.active_provider,
      ai_providers: providerState.providers,
      deepseek_provider: await deepSeekProviderStatus(),
    };
  }

  const localArea = deepSeekDeviceStorageArea();
  const sessionArea = deepSeekKeyStorageArea();
  const [localStore, sessionStore] = await Promise.all([
    readAiProviderStore(localArea, LOCAL_KEYS.aiProviderConfigsDevice),
    readAiProviderStore(sessionArea, SESSION_KEYS.aiProviderConfigsSession),
  ]);
  localStore.active_provider_id = requestedId;
  sessionStore.active_provider_id = requestedId;
  await Promise.all([
    writeAiProviderStore(localArea, LOCAL_KEYS.aiProviderConfigsDevice, localStore),
    writeAiProviderStore(sessionArea, SESSION_KEYS.aiProviderConfigsSession, sessionStore),
  ]);

  const nextState = await allAiProviderStatuses();
  return {
    ok: true,
    ai_provider: nextState.active_provider,
    ai_providers: nextState.providers,
    deepseek_provider: await deepSeekProviderStatus(),
  };
}

async function saveAiProviderConfig(raw = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  const catalog = aiProviderCatalog();
  const validation = catalog.validateProviderConfig(source);
  const providerId = validation.config.provider_id;
  const key = sanitizeApiKey(source.api_key);
  if (!validation.ok) return { ok: false, error_code: validation.error_code, ai_provider: await aiProviderStatus(providerId), deepseek_provider: await deepSeekProviderStatus() };
  if (!key) return { ok: false, error_code: providerId === "deepseek" ? "DEEPSEEK_API_KEY_MISSING" : "AI_PROVIDER_API_KEY_MISSING", ai_provider: await aiProviderStatus(providerId), deepseek_provider: await deepSeekProviderStatus() };
  const mode = normalizeDeepSeekStorageMode(source.storage_mode);
  const targetArea = mode === "DEVICE" ? deepSeekDeviceStorageArea() : deepSeekKeyStorageArea();
  const targetKey = mode === "DEVICE" ? LOCAL_KEYS.aiProviderConfigsDevice : SESSION_KEYS.aiProviderConfigsSession;
  if (!targetArea) return { ok: false, error_code: mode === "DEVICE" ? "AI_PROVIDER_DEVICE_STORAGE_UNAVAILABLE" : "AI_PROVIDER_SESSION_STORAGE_UNAVAILABLE", ai_provider: await aiProviderStatus(providerId), deepseek_provider: await deepSeekProviderStatus() };
  const targetStore = await readAiProviderStore(targetArea, targetKey);
  targetStore.providers[providerId] = { ...validation.config, api_key: key };
  targetStore.active_provider_id = providerId;
  await writeAiProviderStore(targetArea, targetKey, targetStore);
  const otherArea = mode === "DEVICE" ? deepSeekKeyStorageArea() : deepSeekDeviceStorageArea();
  const otherKey = mode === "DEVICE" ? SESSION_KEYS.aiProviderConfigsSession : LOCAL_KEYS.aiProviderConfigsDevice;
  const otherStore = await readAiProviderStore(otherArea, otherKey);
  delete otherStore.providers[providerId];
  otherStore.active_provider_id = providerId;
  await writeAiProviderStore(otherArea, otherKey, otherStore);
  if (providerId === "deepseek") {
    if (mode === "DEVICE") {
      await storageSet(deepSeekDeviceStorageArea(), { [LOCAL_KEYS.deepseekApiKeyDevice]: key });
      await storageRemove(deepSeekKeyStorageArea(), [SESSION_KEYS.deepseekApiKeySession]);
    } else {
      await storageSet(deepSeekKeyStorageArea(), { [SESSION_KEYS.deepseekApiKeySession]: key });
      await storageRemove(deepSeekDeviceStorageArea(), [LOCAL_KEYS.deepseekApiKeyDevice]);
    }
  }
  memoryDeepSeekApiKey = "";
  await addLog("info", mode === "DEVICE" ? "ai_provider_saved_device" : "ai_provider_saved_session", "AI provider configured", { provider_id: providerId });
  return { ok: true, ai_provider: await aiProviderStatus(providerId), deepseek_provider: await deepSeekProviderStatus() };
}

async function setAiProviderStorageMode(rawMode, providerId = "") {
  const current = await resolveAiProviderConfig(providerId || await selectedAiProviderId());
  if (!current.api_key) return { ok: false, error_code: current.provider_id === "deepseek" ? "DEEPSEEK_API_KEY_MISSING" : "AI_PROVIDER_API_KEY_MISSING", ai_provider: providerStatusShape(current), deepseek_provider: await deepSeekProviderStatus() };
  const targetMode = normalizeDeepSeekStorageMode(rawMode);
  if (current.storage_mode === targetMode) return { ok: true, ai_provider: providerStatusShape(current), deepseek_provider: await deepSeekProviderStatus() };
  return saveAiProviderConfig({ ...current, api_key: current.api_key, storage_mode: targetMode });
}

async function clearAiProviderConfig(providerId = "") {
  const id = aiProviderCatalog().normalizeProviderId(providerId || await selectedAiProviderId());
  const localArea = deepSeekDeviceStorageArea();
  const sessionArea = deepSeekKeyStorageArea();
  const [localStore, sessionStore] = await Promise.all([
    readAiProviderStore(localArea, LOCAL_KEYS.aiProviderConfigsDevice),
    readAiProviderStore(sessionArea, SESSION_KEYS.aiProviderConfigsSession),
  ]);
  delete localStore.providers[id];
  delete sessionStore.providers[id];
  const fallbackProviderId = activeAiProviderIdFromStores(localStore, sessionStore);
  localStore.active_provider_id = fallbackProviderId;
  sessionStore.active_provider_id = fallbackProviderId;
  await Promise.all([
    writeAiProviderStore(localArea, LOCAL_KEYS.aiProviderConfigsDevice, localStore),
    writeAiProviderStore(sessionArea, SESSION_KEYS.aiProviderConfigsSession, sessionStore),
  ]);
  if (id === "deepseek") {
    await storageRemove(localArea, [LOCAL_KEYS.deepseekApiKeyDevice]);
    await storageRemove(sessionArea, [SESSION_KEYS.deepseekApiKeySession]);
    memoryDeepSeekApiKey = "";
  }
  await addLog("info", "ai_provider_cleared", "AI provider key cleared", { provider_id: id });
  return { ok: true, ai_provider: await aiProviderStatus(), deepseek_provider: await deepSeekProviderStatus() };
}

async function getDeepSeekApiKey() {
  return (await resolveAiProviderConfig("deepseek")).api_key;
}

async function deepSeekProviderStatus() {
  return aiProviderStatus("deepseek");
}

async function resolveDeepSeekApiKey() {
  const resolved = await resolveAiProviderConfig("deepseek");
  return { api_key: resolved.api_key, storage_mode: resolved.storage_mode };
}

async function saveDeepSeekApiKey(rawKey, rawMode, extra = {}) {
  return saveAiProviderConfig({ ...extra, provider_id: "deepseek", api_key: rawKey, storage_mode: rawMode });
}

async function setDeepSeekKeyStorageMode(rawMode) {
  return setAiProviderStorageMode(rawMode, "deepseek");
}

async function clearDeepSeekApiKey() {
  return clearAiProviderConfig("deepseek");
}

async function makeConfiguredAiProvider() {
  const resolved = await resolveAiProviderConfig();
  const fetchImpl = typeof fetch === "function" ? fetch.bind(globalThis) : null;
  if (resolved.provider_id === "deepseek") {
    return BossAIPrescreen.makeDeepSeekProvider({
      apiKey: resolved.api_key,
      endpoint: resolved.endpoint,
      model: resolved.model,
      storageMode: resolved.storage_mode,
      fetchImpl,
    });
  }
  return BossAIPrescreen.makeOpenAICompatibleProvider({
    apiKey: resolved.api_key,
    endpoint: resolved.endpoint,
    model: resolved.model,
    providerId: resolved.provider_id,
    providerKind: resolved.provider_kind,
    providerName: resolved.provider_name,
    supportsJsonObject: resolved.supports_json_object,
    storageMode: resolved.storage_mode,
    fetchImpl,
  });
}

async function makeDeepSeekProvider() {
  return makeConfiguredAiProvider();
}

function noValidFrameResponse(response) {
  if (!response) return true;
  return ["MESSAGE_TIMEOUT", "MESSAGE_PORT_CLOSED"].includes(response.error_code);
}

function normalizeCurrentResumeProbe(raw) {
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
  const pageNumbers = (Array.isArray(source.page_numbers) ? source.page_numbers : [])
    .map((value) => boundedInteger(value, 10000))
    .filter((value) => value > 0)
    .slice(0, 200);
  const missingPageNumbers = (Array.isArray(source.missing_page_numbers) ? source.missing_page_numbers : [])
    .map((value) => boundedInteger(value, 10000))
    .filter((value) => value > 0)
    .slice(0, 200);
  return {
    schema_version: "current_resume_text_layer_probe.v1",
    ok: source.ok === true && ["CURRENT_RESUME_TEXT_LAYER_READABLE", "CURRENT_RESUME_TEXT_LAYER_READABLE_COMPLETENESS_UNKNOWN", "CURRENT_RESUME_PARTIAL_PAGES_ONLY"].includes(status),
    status,
    rendered_page_count: boundedInteger(source.rendered_page_count, 200),
    declared_page_count: boundedInteger(source.declared_page_count, 200),
    page_numbers: [...new Set(pageNumbers)].sort((left, right) => left - right),
    missing_page_numbers: [...new Set(missingPageNumbers)].sort((left, right) => left - right),
    text_layer_count: boundedInteger(source.text_layer_count, 200),
    readable_span_count: boundedInteger(source.readable_span_count),
    readable_character_count: boundedInteger(source.readable_character_count, 10000000),
    line_break_count: boundedInteger(source.line_break_count),
    excluded_watermark_span_count: boundedInteger(source.excluded_watermark_span_count),
    completeness_status: ["COMPLETE", "PARTIAL", "UNKNOWN"].includes(source.completeness_status) ? source.completeness_status : "UNKNOWN",
    metrics_truncated: source.metrics_truncated === true,
    raw_text_exported: false,
    storage_written: false,
    ai_called: false,
    page_action_performed: false,
  };
}

function normalizeCurrentResumeText(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  if (source.schema_version !== "current_resume_text_read.v1") return null;
  const status = String(source.status || "CURRENT_RESUME_TEXT_READ_FAILED");
  const mappedProbeStatus = status === "CURRENT_RESUME_TEXT_READY"
    ? "CURRENT_RESUME_TEXT_LAYER_READABLE"
    : status;
  const metrics = normalizeCurrentResumeProbe({
    ...source,
    schema_version: "current_resume_text_layer_probe.v1",
    status: mappedProbeStatus,
  });
  if (!metrics) return null;
  const text = typeof source.text === "string" ? source.text.slice(0, BossResumeReviewCore.MAX_RESUME_TEXT_CHARS) : "";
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

function currentResumeSourceSummary(source) {
  const value = source && typeof source === "object" ? source : {};
  return {
    schema_version: "current_resume_source_summary.v1",
    status: String(value.status || "CURRENT_RESUME_TEXT_READ_FAILED").slice(0, 100),
    rendered_page_count: Number(value.rendered_page_count || 0),
    declared_page_count: Number(value.declared_page_count || 0),
    page_numbers: Array.isArray(value.page_numbers) ? value.page_numbers.slice(0, 200) : [],
    missing_page_numbers: Array.isArray(value.missing_page_numbers) ? value.missing_page_numbers.slice(0, 200) : [],
    readable_span_count: Number(value.readable_span_count || 0),
    readable_character_count: Number(value.readable_character_count || 0),
    completeness_status: ["COMPLETE", "PARTIAL", "UNKNOWN"].includes(value.completeness_status) ? value.completeness_status : "UNKNOWN",
    metrics_truncated: value.metrics_truncated === true,
    text_truncated: value.text_truncated === true,
    raw_text_exported: false,
    storage_written: false,
    page_action_performed: false,
  };
}

function sanitizeField(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const value = Array.isArray(source.value)
    ? source.value.map((item) => String(item || "").replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 12)
    : String(source.value || "").replace(/\s+/g, " ").trim().slice(0, 240);
  const state = ["PRESENT", "MISSING", "TRUNCATED_OR_PARTIAL", "AMBIGUOUS"].includes(source.state)
    ? source.state
    : (Array.isArray(value) ? (value.length ? "PRESENT" : "MISSING") : (value ? "PRESENT" : "MISSING"));
  return {
    state,
    value,
    reason_code: typeof source.reason_code === "string" && source.reason_code ? source.reason_code.slice(0, 80) : (state === "MISSING" ? "FIELD_NOT_VISIBLE" : "OK"),
  };
}

function sanitizeProfile(raw, fallbackIndex) {
  const source = raw && typeof raw === "object" ? raw : {};
  const fields = source.fields && typeof source.fields === "object" ? source.fields : {};
  const jobSearchStatus = sanitizeField(fields.job_search_status || fields.job_status);
  const workExperiences = sanitizeField(fields.work_experiences || fields.recent_work_summary);
  const educationExperiences = sanitizeField(fields.education_experiences || fields.education_summary);
  return {
    schema_version: LIST_CARD_PROFILE_SCHEMA_VERSION,
    session_candidate_key: typeof source.session_candidate_key === "string" && source.session_candidate_key
      ? source.session_candidate_key.slice(0, 80)
      : `session-candidate-${String(fallbackIndex + 1).padStart(3, "0")}`,
    session_candidate_key_source: typeof source.session_candidate_key_source === "string" ? source.session_candidate_key_source.slice(0, 80) : "session_ordinal",
    display_name: sanitizeField(source.display_name),
    fields: {
      age: sanitizeField(fields.age),
      work_years: sanitizeField(fields.work_years),
      education: sanitizeField(fields.education),
      job_search_status: jobSearchStatus,
      job_status: jobSearchStatus,
      expected_city: sanitizeField(fields.expected_city),
      expected_position: sanitizeField(fields.expected_position),
      expected_salary: sanitizeField(fields.expected_salary),
      expectation_summary: sanitizeField(fields.expectation_summary),
      advantage_summary: sanitizeField(fields.advantage_summary),
      skill_tags: sanitizeField(fields.skill_tags),
      work_experiences: workExperiences,
      education_experiences: educationExperiences,
      recent_work_summary: workExperiences,
      education_summary: educationExperiences,
    },
    prescreen_status: "NOT_RUN",
    raw_platform_id_exported: false,
    storage_exported: false,
    log_exported: false,
  };
}

function acquireAiRequestSlot() {
  return new Promise((resolve) => {
    const grant = () => {
      aiRequestActive += 1;
      resolve(() => {
        aiRequestActive = Math.max(0, aiRequestActive - 1);
        const next = aiRequestWaiters.shift();
        if (next) next();
      });
    };
    if (aiRequestActive < 2) grant();
    else aiRequestWaiters.push(grant);
  });
}

function makeRequestId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 10)}`;
}

function tabToken(tab) {
  return `${tab && tab.id != null ? tab.id : ""}|${tab && tab.windowId != null ? tab.windowId : ""}|${tab && tab.url ? tab.url : ""}`;
}

function isAllowedBossUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:"
      && (url.hostname === "zhipin.com" || url.hostname.endsWith(".zhipin.com"));
  } catch (_error) {
    return false;
  }
}

async function disableGlobalSidePanel() {
  if (!chrome.sidePanel || typeof chrome.sidePanel.setOptions !== "function") return;
  try {
    await chrome.sidePanel.setOptions({ enabled: false });
  } catch (_error) {
    // Older Chrome-like runtimes may not support global Side Panel options.
  }
}

async function closeSidePanelForActiveTab(tab) {
  if (!chrome.sidePanel || typeof chrome.sidePanel.close !== "function") return;
  const targets = [];
  if (tab && Number.isInteger(tab.id)) targets.push({ tabId: tab.id });
  if (tab && Number.isInteger(tab.windowId)) targets.push({ windowId: tab.windowId });
  for (const options of targets) {
    try {
      await chrome.sidePanel.close(options);
    } catch (_error) {
      // Chrome 145+ separates tab-specific and global close targets.
    }
  }
}

async function setSidePanelForTab(tab, closeWhenDisabled = false) {
  if (!chrome.sidePanel || typeof chrome.sidePanel.setOptions !== "function") return;
  const tabId = tab && Number.isInteger(tab.id) ? tab.id : null;
  if (tabId === null) return;
  const enabled = isAllowedBossUrl(tab.url);
  const options = enabled
    ? { tabId, path: "side_panel.html", enabled: true }
    : { tabId, enabled: false };
  try {
    await chrome.sidePanel.setOptions(options);
  } catch (_error) {
    // A tab may close or navigate again before its panel options are applied.
  }
  if (!enabled && closeWhenDisabled) await closeSidePanelForActiveTab(tab);
}

async function syncSidePanelForTabId(tabId, closeWhenDisabled = false) {
  if (!Number.isInteger(tabId) || !chrome.tabs || typeof chrome.tabs.get !== "function") return;
  try {
    await setSidePanelForTab(await chrome.tabs.get(tabId), closeWhenDisabled);
  } catch (_error) {
    // The activated tab may disappear before tabs.get resolves.
  }
}

async function syncActiveSidePanel() {
  if (!chrome.tabs || typeof chrome.tabs.query !== "function") return;
  try {
    const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    await Promise.all((Array.isArray(tabs) ? tabs : []).map((tab) => setSidePanelForTab(tab, true)));
  } catch (_error) {
    // Side Panel availability must not block background startup.
  }
}

async function initializeSidePanelScope() {
  await disableGlobalSidePanel();
  await syncActiveSidePanel();
}

void disableGlobalSidePanel();

async function queryActiveAllowedBossTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const allowed = (Array.isArray(tabs) ? tabs : []).filter((tab) => isAllowedBossUrl(tab && tab.url));
  if (allowed.length !== 1) throw new Error("NO_ACTIVE_BOSS_TAB");
  return allowed[0];
}

async function verifyActiveBossTabUnchanged(originalToken) {
  try {
    const tab = await queryActiveAllowedBossTab();
    if (tabToken(tab) !== originalToken) return { ok: false, error_code: "ACTIVE_TAB_CHANGED", tab };
    return { ok: true, tab };
  } catch (_error) {
    return { ok: false, error_code: "NO_ACTIVE_BOSS_TAB" };
  }
}

function sendTabMessage(tabId, message, options = {}) {
  const timeoutMs = Number(options.timeout_ms || MESSAGE_TIMEOUT_MS);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish({ ok: false, error_code: "MESSAGE_TIMEOUT" }), timeoutMs);
    try {
      chrome.tabs.sendMessage(tabId, message, {}, (response) => {
        const lastError = chrome.runtime && chrome.runtime.lastError;
        if (lastError) {
          finish({ ok: false, error_code: "MESSAGE_PORT_CLOSED", message: String(lastError.message || "") });
          return;
        }
        finish(response);
      });
    } catch (_error) {
      finish({ ok: false, error_code: "MESSAGE_SEND_FAILED" });
    }
  });
}

async function probeCurrentResumeTextLayer() {
  try {
    const tab = await queryActiveAllowedBossTab();
    const originalToken = tabToken(tab);
    const response = await sendTabMessage(
      tab.id,
      BossMessageProtocol.makeMessage("PROBE_CURRENT_RESUME_TEXT_LAYER", "background"),
      { timeout_ms: MESSAGE_TIMEOUT_MS },
    );
    const unchanged = await verifyActiveBossTabUnchanged(originalToken);
    if (!unchanged.ok) return { ok: false, error_code: unchanged.error_code };
    const probe = normalizeCurrentResumeProbe(response && response.current_resume_probe);
    if (!probe) {
      return {
        ok: false,
        error_code: noValidFrameResponse(response)
          ? "CURRENT_RESUME_TEXT_LAYER_NOT_FOUND"
          : ((response && response.error_code) || "CURRENT_RESUME_TEXT_LAYER_PROBE_FAILED"),
      };
    }
    return {
      ok: probe.ok,
      error_code: probe.ok ? "" : probe.status,
      current_resume_probe: probe,
    };
  } catch (error) {
    return {
      ok: false,
      error_code: error && error.message === "NO_ACTIVE_BOSS_TAB"
        ? "NO_ACTIVE_BOSS_TAB"
        : "CURRENT_RESUME_TEXT_LAYER_PROBE_FAILED",
    };
  }
}

async function readCurrentResumeTextFromActiveTab() {
  try {
    const tab = await queryActiveAllowedBossTab();
    const originalToken = tabToken(tab);
    const response = await sendTabMessage(
      tab.id,
      BossMessageProtocol.makeMessage("READ_CURRENT_RESUME_TEXT", "background"),
      { timeout_ms: MESSAGE_TIMEOUT_MS },
    );
    const unchanged = await verifyActiveBossTabUnchanged(originalToken);
    if (!unchanged.ok) return { ok: false, error_code: unchanged.error_code };
    const currentResumeText = normalizeCurrentResumeText(response && response.current_resume_text);
    if (!currentResumeText) {
      return {
        ok: false,
        error_code: noValidFrameResponse(response)
          ? "CURRENT_RESUME_TEXT_LAYER_NOT_FOUND"
          : ((response && response.error_code) || "CURRENT_RESUME_TEXT_READ_FAILED"),
      };
    }
    if (!currentResumeText.ok) {
      return {
        ok: false,
        error_code: currentResumeText.status,
        current_resume_source: currentResumeSourceSummary(currentResumeText),
      };
    }
    return {
      ok: true,
      text: currentResumeText.text,
      current_resume_source: currentResumeSourceSummary(currentResumeText),
    };
  } catch (error) {
    return {
      ok: false,
      error_code: error && error.message === "NO_ACTIVE_BOSS_TAB"
        ? "NO_ACTIVE_BOSS_TAB"
        : "CURRENT_RESUME_TEXT_READ_FAILED",
    };
  }
}

function normalizeJobOptimizationContext(rawContext = {}) {
  const source = rawContext && typeof rawContext === "object" ? rawContext : {};
  const rawKeywords = Array.isArray(source.target_keywords)
    ? source.target_keywords
    : String(source.target_keywords || "").split(/[，,;；\r\n]+/);
  const seen = new Set();
  const targetKeywords = [];
  rawKeywords.forEach((item) => {
    const keyword = String(item || "").replace(/\s+/g, " ").trim().slice(0, 120);
    const key = keyword.toLocaleLowerCase();
    if (!keyword || seen.has(key) || targetKeywords.length >= 24) return;
    seen.add(key);
    targetKeywords.push(keyword);
  });
  return {
    job_title: String(source.job_title || "").replace(/\s+/g, " ").trim().slice(0, 160),
    target_keywords: targetKeywords,
  };
}

async function optimizeJobRequirements(rawRequirements, rawContext = {}) {
  const source = BossAIPrescreen.normalizeOptimizationDraft(rawRequirements, 1200);
  const context = normalizeJobOptimizationContext(rawContext);
  if (!source && !context.job_title && !context.target_keywords.length) {
    return { ok: false, error_code: "JOB_OPTIMIZATION_INPUT_MISSING" };
  }
  try {
    const provider = globalThis.__BossAIPrescreenProvider || await makeDeepSeekProvider();
    if (!provider || typeof provider.optimizeRequirements !== "function") return { ok: false, error_code: "DEEPSEEK_OPTIMIZATION_NOT_SUPPORTED" };
    const result = await provider.optimizeRequirements(source, context);
    const optimized = BossAIPrescreen.normalizeOptimizationDraft(result && result.optimized_requirements, 1200);
    if (!optimized) return { ok: false, error_code: "DEEPSEEK_OPTIMIZATION_INVALID" };
    if (!BossAIPrescreen.isMeaningfulOptimization(source, optimized, context)) {
      return { ok: false, error_code: "DEEPSEEK_OPTIMIZATION_NOT_DETAILED" };
    }
    return { ok: true, optimized_requirements: optimized };
  } catch (error) {
    const code = error && error.code ? String(error.code) : "DEEPSEEK_OPTIMIZATION_FAILED";
    return { ok: false, error_code: code.startsWith("DEEPSEEK_") ? code : "DEEPSEEK_OPTIMIZATION_FAILED" };
  }
}

async function statusPayload() {
  const [settings, runtime, logs, aiProviders, deepseekProvider, jobProfileState, resumeLibraryFeature] = await Promise.all([
    getSettings(),
    getRuntimeState(),
    getLogs(),
    allAiProviderStatuses(),
    deepSeekProviderStatus(),
    getActiveJobProfileState(),
    getResumeLibraryFeature(),
  ]);
  return {
    ok: true,
    settings,
    settings_summary: BossExtensionSettingsSchema.settingsSummary(settings),
    job_profiles: jobProfileState.profiles,
    active_job_profile_key: jobProfileState.active_job_profile_key,
    active_job_storage_mode: jobProfileState.active_storage_mode,
    resume_library_feature: resumeLibraryFeature,
    runtime,
    screening_engine: BossScreeningAdapter.currentStatus(),
    permissions: {
      automatic_screening_allowed: false,
      real_greeting_allowed: false,
    },
    ai_provider: aiProviders.active_provider,
    ai_providers: aiProviders.providers,
    deepseek_provider: deepseekProvider,
    logs,
  };
}

async function resumeReviewContext(sourceTab) {
  await resumeReviewLibraryMaintenance.purgeExpiredWithoutUnlock().catch(() => {});
  const [providerState, jobProfileState, libraryFeature] = await Promise.all([
    allAiProviderStatuses(),
    getActiveJobProfileState(),
    getResumeLibraryFeature(),
  ]);
  return {
    ok: true,
    schema_version: "resume_review_context.v1",
    ai_provider: providerState.active_provider,
    job_profiles: jobProfileState.profiles,
    active_job_profile_key: jobProfileState.active_job_profile_key,
    current_candidates: await linkedCandidates(sourceTab),
    resume_library_feature: libraryFeature,
    screening_pipeline_unchanged: true,
  };
}

async function runResumeReviewRequest(payload = {}) {
  if (resumeReviewInFlight) return { ok: false, error_code: "RESUME_REVIEW_ALREADY_RUNNING" };
  resumeReviewInFlight = true;
  try {
    const resolved = await resolveAiProviderConfig();
    if (!resolved || !resolved.api_key) return { ok: false, error_code: "RESUME_REVIEW_AI_PROVIDER_NOT_CONFIGURED" };
    const response = await BossResumeReviewAi.runResumeReview({
      payload: payload.review_request,
      provider: resolved,
      fetchImpl: typeof fetch === "function" ? fetch.bind(globalThis) : null,
    });
    if (!response.ok) return response;
    return {
      ok: true,
      result: response.result,
      repaired: response.repaired === true,
      repair_kind: ["EMPTY_OR_INCOMPLETE", "CONTRACT"].includes(response.repair_kind) ? response.repair_kind : "",
      provider_id: String(resolved.provider_id || "").slice(0, 80),
      model: String(resolved.model || "").slice(0, 160),
      screening_pipeline_unchanged: true,
    };
  } finally {
    resumeReviewInFlight = false;
  }
}

function resumeReviewJobContext(settings, activeProfile = null) {
  const normalized = BossExtensionSettingsSchema.normalizeSettings(settings);
  const jobProfile = normalized.job_profile || {};
  const policy = normalized.screening_policy || {};
  return {
    profile_key: String(activeProfile && activeProfile.profile_key || jobProfile.job_key || "").slice(0, 120),
    profile_name: String(activeProfile && activeProfile.name || jobProfile.title || "").slice(0, 120),
    job_config_version: String(activeProfile && activeProfile.updated_at || policy.policy_version || jobProfile.job_key || "").slice(0, 160),
    job_title: String(jobProfile.title || "").slice(0, 160),
    locations: Array.isArray(policy.locations) ? policy.locations.join("、") : String(policy.locations || ""),
    target_keywords: Array.isArray(policy.expected_title_keywords) ? policy.expected_title_keywords : [],
    job_requirements: Array.isArray(jobProfile.must_have) ? jobProfile.must_have.join("；") : String(jobProfile.must_have || ""),
  };
}

async function runCurrentResumeReview() {
  if (resumeReviewInFlight) return { ok: false, error_code: "RESUME_REVIEW_ALREADY_RUNNING" };
  const current = await readCurrentResumeTextFromActiveTab();
  if (!current.ok) return current;
  const profileState = await getActiveJobProfileState();
  const settings = profileState.active ? profileState.active.settings : await getSettings();
  const localDisplayName = BossResumeReviewCore.extractLabeledDisplayName(current.text);
  const built = BossResumeReviewCore.buildRequestPayload({
    mode: BossResumeReviewCore.MODES.DEEP,
    resumes: [{
      id: makeRequestId("current-resume"),
      display_name: localDisplayName,
      text: current.text,
      content_hash: "",
    }],
    job_context: resumeReviewJobContext(settings, profileState.active),
  });
  if (!built.ok) return { ok: false, error_code: built.error_code || "RESUME_REVIEW_REQUEST_INVALID" };
  const response = await runResumeReviewRequest({ review_request: built.payload });
  if (!response.ok) return response;
  return {
    ...response,
    current_resume_source: current.current_resume_source,
    direct_current_resume_review: true,
  };
}

function deleteResumeImportHandoff(token) {
  resumeImportHandoffs.delete(token);
  const timer = resumeImportExpiryTimers.get(token);
  if (timer !== undefined) clearTimeout(timer);
  resumeImportExpiryTimers.delete(token);
}

function clearResumeImportHandoffs() {
  [...resumeImportHandoffs.keys()].forEach(deleteResumeImportHandoff);
}

function purgeExpiredResumeImportHandoffs(now = Date.now()) {
  resumeImportHandoffs.forEach((entry, token) => {
    if (!entry || Number(entry.expires_at_ms || 0) <= now) deleteResumeImportHandoff(token);
  });
}

function makeResumeImportToken() {
  const cryptoRef = globalThis.crypto;
  if (cryptoRef && typeof cryptoRef.getRandomValues === "function") {
    const bytes = new Uint8Array(24);
    cryptoRef.getRandomValues(bytes);
    return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  }
  return "";
}

async function openResumeLibraryImport() {
  const feature = await getResumeLibraryFeature();
  if (!feature.enabled) return { ok: false, error_code: "RESUME_LIBRARY_FEATURE_DISABLED" };
  const current = await readCurrentResumeTextFromActiveTab();
  if (!current.ok) return current;
  if (!chrome.tabs || typeof chrome.tabs.create !== "function" || !chrome.runtime || typeof chrome.runtime.getURL !== "function") {
    return { ok: false, error_code: "RESUME_LIBRARY_OPEN_FAILED" };
  }
  purgeExpiredResumeImportHandoffs();
  const token = makeResumeImportToken();
  if (!token) return { ok: false, error_code: "RESUME_LIBRARY_IMPORT_RANDOM_UNAVAILABLE" };
  const displayName = BossResumeReviewCore.extractLabeledDisplayName(current.text);
  resumeImportHandoffs.set(token, {
    expires_at_ms: Date.now() + RESUME_IMPORT_HANDOFF_TTL_MS,
    imported_resume: {
      text: current.text,
      display_name: displayName,
      source_filename: displayName ? `${displayName}的完整简历` : "当前完整简历",
      source_type: "BOSS_CURRENT_RESUME_TEXT_LAYER",
    },
  });
  const expiryTimer = setTimeout(() => deleteResumeImportHandoff(token), RESUME_IMPORT_HANDOFF_TTL_MS);
  if (expiryTimer && typeof expiryTimer.unref === "function") expiryTimer.unref();
  resumeImportExpiryTimers.set(token, expiryTimer);
  const baseUrl = chrome.runtime.getURL("resume_review.html");
  const extensionId = chrome.runtime && chrome.runtime.id ? String(chrome.runtime.id) : "";
  const url = `${baseUrl}?import=${encodeURIComponent(token)}`;
  if (!baseUrl || !baseUrl.startsWith(`chrome-extension://${extensionId}/resume_review.html`)) {
    deleteResumeImportHandoff(token);
    return { ok: false, error_code: "RESUME_LIBRARY_OPEN_FAILED" };
  }
  try {
    await chrome.tabs.create({ url });
  } catch (_error) {
    deleteResumeImportHandoff(token);
    return { ok: false, error_code: "RESUME_LIBRARY_OPEN_FAILED" };
  }
  return {
    ok: true,
    import_handoff_created: true,
    current_resume_source: current.current_resume_source,
  };
}

async function consumeResumeLibraryImportHandoff(payload = {}) {
  const feature = await getResumeLibraryFeature();
  if (!feature.enabled) return { ok: false, error_code: "RESUME_LIBRARY_FEATURE_DISABLED" };
  purgeExpiredResumeImportHandoffs();
  const token = String(payload.token || "").trim();
  if (!/^[A-Za-z0-9-]{24,200}$/.test(token)) return { ok: false, error_code: "RESUME_LIBRARY_IMPORT_HANDOFF_INVALID" };
  const handoff = resumeImportHandoffs.get(token);
  if (!handoff) return { ok: false, error_code: "RESUME_LIBRARY_IMPORT_HANDOFF_NOT_FOUND" };
  deleteResumeImportHandoff(token);
  return {
    ok: true,
    schema_version: "resume_library_import_handoff.v1",
    imported_resume: handoff.imported_resume,
  };
}

async function setPaused(paused) {
  const runtime = BossRuntimeState.normalizeState(await getRuntimeState());
  runtime.paused = paused === true;
  runtime.runtime_state = runtime.paused ? "PAUSED" : "IDLE";
  await setRuntimeState(runtime);
  await addLog("info", runtime.paused ? "paused" : "resumed", runtime.paused ? "Extension paused" : "Extension resumed");
  return { ok: true, runtime };
}

async function openDeepSeekKeyTutorial() {
  if (!chrome.tabs || typeof chrome.tabs.create !== "function" || !chrome.runtime || typeof chrome.runtime.getURL !== "function") {
    return { ok: false, error_code: "TUTORIAL_OPEN_FAILED" };
  }
  const url = chrome.runtime.getURL("deepseek_key_tutorial.html");
  const extensionId = chrome.runtime && chrome.runtime.id ? String(chrome.runtime.id) : "";
  if (!url || !url.startsWith(`chrome-extension://${extensionId}/deepseek_key_tutorial.html`)) {
    return { ok: false, error_code: "TUTORIAL_OPEN_FAILED" };
  }
  try {
    await chrome.tabs.create({ url });
  } catch (_error) {
    return { ok: false, error_code: "TUTORIAL_OPEN_FAILED" };
  }
  return { ok: true, tutorial: "deepseek_key_tutorial.html" };
}

function isTrustedExtensionSender(sender = {}) {
  if (sender && sender.tab) {
    const url = chrome.runtime.getURL("side_panel.html?settings");
    return sender.id === chrome.runtime.id && sender.url === url && sender.tab.url === url;
  }
  const runtimeId = chrome.runtime && chrome.runtime.id;
  if (sender.id && runtimeId && sender.id !== runtimeId) return false;
  const url = String((sender && sender.url) || "");
  if (url) {
    if (runtimeId) return url.startsWith(`chrome-extension://${runtimeId}/`);
    return url.startsWith("chrome-extension://");
  }
  return !sender.id || !runtimeId || sender.id === runtimeId;
}

function isTrustedResumeReviewSender(sender = {}) {
  const runtimeId = chrome.runtime && chrome.runtime.id;
  if (!runtimeId || (sender.id && sender.id !== runtimeId)) return false;
  const expectedUrl = `chrome-extension://${runtimeId}/resume_review.html`;
  const isReviewUrl = (value) => {
    const url = String(value || "");
    return url === expectedUrl || url.startsWith(`${expectedUrl}?`) || url.startsWith(`${expectedUrl}#`);
  };
  if (!isReviewUrl(sender.url)) return false;
  return !sender.tab || isReviewUrl(sender.tab.url);
}

async function handleSidePanelMessage(message, sender = {}) {
  const validation = BossMessageProtocol.validateMessage(message, "side_panel");
  if (!validation.ok) return { ok: false, error_code: validation.error };
  if (!isTrustedExtensionSender(sender)) return { ok: false, error_code: "UNTRUSTED_EXTENSION_SENDER" };
  switch (message.type) {
    case "GET_STATUS":
      return statusPayload();
    case "SAVE_SETTINGS":
      return saveSettings(message.payload && message.payload.settings, {
        profile_key: message.payload && message.payload.profile_key,
        profile_name: message.payload && message.payload.profile_name,
        persist_local: !(message.payload && message.payload.persist_local === false),
      });
    case "SELECT_JOB_PROFILE":
      return selectJobProfile(message.payload && message.payload.profile_key);
    case "DELETE_JOB_PROFILE":
      return deleteJobProfile(message.payload && message.payload.profile_key);
    case "PROBE_CURRENT_RESUME_TEXT_LAYER":
      return probeCurrentResumeTextLayer();
    case "RUN_CURRENT_RESUME_REVIEW":
      return runCurrentResumeReview();
    case "SET_RESUME_LIBRARY_FEATURE":
      return setResumeLibraryFeature(message.payload && message.payload.enabled);
    case "OPEN_RESUME_LIBRARY_IMPORT":
      return openResumeLibraryImport();
    case "OPTIMIZE_JOB_REQUIREMENTS":
      return optimizeJobRequirements(message.payload && message.payload.requirements, message.payload || {});
    case "TEST_AI_SCORING":
      if (sender.url !== chrome.runtime.getURL("side_panel.html?settings")) return {ok:false, error_code:"UNTRUSTED_EXTENSION_SENDER"};
      return testAiScoring(message.payload || {});
    case "SAVE_DEEPSEEK_API_KEY":
      return saveDeepSeekApiKey(message.payload && message.payload.api_key, message.payload && message.payload.storage_mode, message.payload || {});
    case "SET_DEEPSEEK_KEY_STORAGE_MODE":
      return setDeepSeekKeyStorageMode(message.payload && message.payload.storage_mode);
    case "CLEAR_DEEPSEEK_API_KEY":
      return clearDeepSeekApiKey();
    case "GET_DEEPSEEK_PROVIDER_STATUS":
      return { ok: true, deepseek_provider: await deepSeekProviderStatus() };
    case "SAVE_AI_PROVIDER_CONFIG":
      return saveAiProviderConfig(message.payload || {});
    case "SET_AI_PROVIDER_STORAGE_MODE":
      return setAiProviderStorageMode(message.payload && message.payload.storage_mode, message.payload && message.payload.provider_id);
    case "CLEAR_AI_PROVIDER_CONFIG":
      return clearAiProviderConfig(message.payload && message.payload.provider_id);
    case "GET_AI_PROVIDER_STATUS":
      {
        const providerState = await allAiProviderStatuses();
        return { ok: true, ai_provider: providerState.active_provider, ai_providers: providerState.providers };
      }
    case "SELECT_AI_PROVIDER":
      return selectAiProvider(message.payload && message.payload.provider_id);
    case "OPEN_DEEPSEEK_KEY_TUTORIAL":
      return openDeepSeekKeyTutorial();
    case "CLEAR_LOGS":
      return { ok: true, logs: await clearLogs() };
    case "PAUSE":
      return setPaused(true);
    case "RESUME":
      return setPaused(false);
    case "START_AUTO_SCREENING":
      await addLog("warn", "screening_start_blocked", BossRuntimeState.SCREENING_BLOCK_REASON);
      return BossScreeningAdapter.startAutoScreening();
    default:
      return { ok: false, error_code: "UNKNOWN_MESSAGE_TYPE" };
  }
}

async function handleResumeReviewMessage(message, sender = {}) {
  const validation = BossMessageProtocol.validateMessage(message, "resume_review");
  if (!validation.ok) return { ok: false, error_code: validation.error };
  if (!isTrustedResumeReviewSender(sender)) return { ok: false, error_code: "UNTRUSTED_EXTENSION_SENDER" };
  switch (message.type) {
    case "GET_RESUME_REVIEW_CONTEXT":
      return resumeReviewContext(sender.tab?.openerTabId);
    case "RUN_RESUME_REVIEW":
      return runResumeReviewRequest(message.payload || {});
    case "GET_RESUME_LIBRARY_IMPORT_HANDOFF":
      return consumeResumeLibraryImportHandoff(message.payload || {});
    default:
      return { ok: false, error_code: "UNKNOWN_MESSAGE_TYPE" };
  }
}

addChromeEventListener(chrome.runtime && chrome.runtime.onMessage, (message, sender, sendResponse) => {
  if (message?.channel === "boss-inline-v1") {
    handleInlineMessage(message, sender).then(sendResponse).catch(() => sendResponse({ ok: false }));
    return true;
  }
  const handler = message && message.sender === "resume_review" ? handleResumeReviewMessage : handleSidePanelMessage;
  handler(message, sender)
    .then(sendResponse)
    .catch((error) => {
      addLog("error", "background_error", error && error.message ? error.message : "background error").catch(() => {});
      sendResponse({ ok: false, error_code: "BACKGROUND_ERROR" });
    });
  return true;
});

addChromeEventListener(chrome.runtime && chrome.runtime.onInstalled, () => {
  resumeReviewLibraryMaintenance.purgeExpiredWithoutUnlock().catch(() => {});
  if (chrome.sidePanel && typeof chrome.sidePanel.setPanelBehavior === "function") {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  }
  void initializeSidePanelScope();
});

addChromeEventListener(chrome.runtime && chrome.runtime.onStartup, () => {
  resumeReviewLibraryMaintenance.purgeExpiredWithoutUnlock().catch(() => {});
  if (chrome.sidePanel && typeof chrome.sidePanel.setPanelBehavior === "function") {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  }
  void initializeSidePanelScope();
});

addChromeEventListener(chrome.tabs && chrome.tabs.onActivated, (activeInfo) => {

  const tabId = activeInfo && Number.isInteger(activeInfo.tabId) ? activeInfo.tabId : null;
  if (tabId === null) void syncActiveSidePanel();
  else void syncSidePanelForTabId(tabId, true);
});

addChromeEventListener(chrome.tabs && chrome.tabs.onUpdated, (tabId, changeInfo, tab) => {

  const url = changeInfo && changeInfo.url || tab && tab.url;
  if (Number.isInteger(tabId) && url) void setSidePanelForTab({ ...(tab || {}), id: tabId, url }, Boolean(tab && tab.active));
});


importScripts("score_cache.js", "inline_worker.js");
