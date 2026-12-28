(function initBossResumeReviewStorage(root, factory) {
  const exported = factory(root.BossResumeReviewCore || (typeof require === "function" ? require("./resume_review_core.js") : null));
  if (typeof module === "object" && module.exports) module.exports = exported;
  root.BossResumeReviewStorage = exported;
})(typeof globalThis !== "undefined" ? globalThis : this, (Core) => {
  const DB_NAME = "boss_ai_resume_library.v1";
  const DB_VERSION = 1;
  const RESUME_STORE = "resumes";
  const ANALYSIS_STORE = "analyses";
  const CRYPTO_METADATA_KEY = "resume_library_crypto_metadata.v1";
  const DEVICE_KEY_STORAGE_KEY = "resume_library_device_key.v1";
  const SETTINGS_KEY = "resume_library_settings.v1";
  const DEVICE_MODE = "DEVICE";
  const PRIVACY_MODE = "PRIVACY";
  const VERIFIER_TEXT = "BOSS_AI_RESUME_LIBRARY_UNLOCKED_V1";
  const PBKDF2_ITERATIONS = 310000;

  function randomId(prefix = "resume") {
    const random = new Uint8Array(12);
    globalThis.crypto.getRandomValues(random);
    return `${prefix}-${Date.now().toString(36)}-${bytesToBase64(random).replace(/[^a-z0-9]/gi, "").slice(0, 16)}`;
  }

  function bytesToBase64(bytes) {
    let binary = "";
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (let index = 0; index < data.length; index += 1) binary += String.fromCharCode(data[index]);
    return btoa(binary);
  }

  function base64ToBytes(value) {
    const binary = atob(String(value || ""));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }

  function storageGet(area, keys) {
    if (!area || typeof area.get !== "function") return Promise.resolve({});
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        resolve(value || {});
      };
      try {
        const result = area.get(keys, done);
        if (result && typeof result.then === "function") result.then(done, reject);
      } catch (error) {
        reject(error);
      }
    });
  }

  function storageSet(area, values) {
    if (!area || typeof area.set !== "function") return Promise.reject(new Error("RESUME_LIBRARY_STORAGE_UNAVAILABLE"));
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      try {
        const result = area.set(values, done);
        if (result && typeof result.then === "function") result.then(done, reject);
      } catch (error) {
        reject(error);
      }
    });
  }

  function storageRemove(area, keys) {
    if (!area || typeof area.remove !== "function") return Promise.resolve();
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      try {
        const result = area.remove(keys, done);
        if (result && typeof result.then === "function") result.then(done, reject);
      } catch (error) {
        reject(error);
      }
    });
  }

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("RESUME_LIBRARY_DATABASE_ERROR"));
    });
  }

  function transactionDone(transaction) {
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error("RESUME_LIBRARY_DATABASE_ERROR"));
      transaction.onabort = () => reject(transaction.error || new Error("RESUME_LIBRARY_DATABASE_ABORTED"));
    });
  }

  function openDatabase(indexedDBImpl) {
    if (!indexedDBImpl || typeof indexedDBImpl.open !== "function") return Promise.reject(new Error("RESUME_LIBRARY_INDEXEDDB_UNAVAILABLE"));
    return new Promise((resolve, reject) => {
      const request = indexedDBImpl.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(RESUME_STORE)) database.createObjectStore(RESUME_STORE, { keyPath: "id" });
        if (!database.objectStoreNames.contains(ANALYSIS_STORE)) database.createObjectStore(ANALYSIS_STORE, { keyPath: "cache_key" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("RESUME_LIBRARY_DATABASE_OPEN_FAILED"));
    });
  }

  function safeRetentionDays(value) {
    const number = Number(value);
    return Core.RETENTION_DAYS.includes(number) ? number : Core.DEFAULT_RETENTION_DAYS;
  }

  function defaultSettings() {
    return {
      schema_version: "resume_library_settings.v1",
      retention_days: Core.DEFAULT_RETENTION_DAYS,
    };
  }

  function createLibrary({ indexedDBImpl, cryptoImpl, storageArea, enforceTrustedAccess = true } = {}) {
    const idb = indexedDBImpl || globalThis.indexedDB;
    const cryptoApi = cryptoImpl || globalThis.crypto;
    const localArea = storageArea || (globalThis.chrome && chrome.storage && chrome.storage.local);
    const encoder = new globalThis.TextEncoder();
    const decoder = typeof globalThis.TextDecoder === "function" ? new globalThis.TextDecoder() : null;
    let databasePromise = null;
    let activeKey = null;
    let activeMode = "";

    if (enforceTrustedAccess && localArea && typeof localArea.setAccessLevel === "function") {
      try {
        const accessResult = localArea.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
        if (accessResult && typeof accessResult.catch === "function") accessResult.catch(() => {});
      } catch (_error) {
        // Older Chromium builds may not expose storage access levels.
      }
    }

    const database = () => {
      if (!databasePromise) databasePromise = openDatabase(idb);
      return databasePromise;
    };

    async function importAesKey(rawBytes) {
      return cryptoApi.subtle.importKey("raw", rawBytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
    }

    async function generateDeviceKey() {
      const key = await cryptoApi.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
      const raw = new Uint8Array(await cryptoApi.subtle.exportKey("raw", key));
      return { key, encoded: bytesToBase64(raw) };
    }

    async function derivePrivacyKey(password, saltBytes) {
      const source = await cryptoApi.subtle.importKey("raw", encoder.encode(String(password || "")), "PBKDF2", false, ["deriveKey"]);
      return cryptoApi.subtle.deriveKey(
        { name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations: PBKDF2_ITERATIONS },
        source,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
      );
    }

    async function encryptJson(value, key, aad) {
      const iv = cryptoApi.getRandomValues(new Uint8Array(12));
      const encrypted = await cryptoApi.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: encoder.encode(String(aad || "")) },
        key,
        encoder.encode(JSON.stringify(value)),
      );
      return { iv: bytesToBase64(iv), ciphertext: bytesToBase64(new Uint8Array(encrypted)) };
    }

    async function decryptJson(record, key, aad) {
      if (!decoder) throw new Error("RESUME_LIBRARY_TEXT_DECODER_UNAVAILABLE");
      const decrypted = await cryptoApi.subtle.decrypt(
        { name: "AES-GCM", iv: base64ToBytes(record.iv), additionalData: encoder.encode(String(aad || "")) },
        key,
        base64ToBytes(record.ciphertext),
      );
      return JSON.parse(decoder.decode(decrypted));
    }

    async function hashText(value) {
      const digest = await cryptoApi.subtle.digest("SHA-256", encoder.encode(String(value || "")));
      return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
    }

    async function metadata() {
      const stored = await storageGet(localArea, [CRYPTO_METADATA_KEY]);
      const value = stored[CRYPTO_METADATA_KEY];
      return value && typeof value === "object" ? value : null;
    }

    async function status() {
      const meta = await metadata();
      if (!meta) return { initialized: false, mode: "", unlocked: false };
      if (meta.mode === DEVICE_MODE && !activeKey) await unlockDevice();
      return { initialized: true, mode: meta.mode, unlocked: Boolean(activeKey), created_at: meta.created_at || "" };
    }

    async function createVerifier(key) {
      return encryptJson({ value: VERIFIER_TEXT }, key, "resume-library-verifier-v1");
    }

    async function verifyKey(key, verifier) {
      try {
        const value = await decryptJson(verifier, key, "resume-library-verifier-v1");
        return value && value.value === VERIFIER_TEXT;
      } catch (_error) {
        return false;
      }
    }

    async function initialize(mode, password = "") {
      const existing = await metadata();
      if (existing) return { ok: false, error_code: "RESUME_LIBRARY_ALREADY_INITIALIZED" };
      const createdAt = new Date().toISOString();
      if (mode === DEVICE_MODE) {
        const generated = await generateDeviceKey();
        const verifier = await createVerifier(generated.key);
        await storageSet(localArea, {
          [DEVICE_KEY_STORAGE_KEY]: generated.encoded,
          [CRYPTO_METADATA_KEY]: { schema_version: "resume_library_crypto.v1", mode: DEVICE_MODE, verifier, created_at: createdAt },
          [SETTINGS_KEY]: defaultSettings(),
        });
        activeKey = generated.key;
        activeMode = DEVICE_MODE;
        return { ok: true, mode: activeMode };
      }
      if (mode !== PRIVACY_MODE || String(password || "").length < 8) return { ok: false, error_code: "RESUME_LIBRARY_PASSWORD_TOO_SHORT" };
      const salt = cryptoApi.getRandomValues(new Uint8Array(16));
      const key = await derivePrivacyKey(password, salt);
      const verifier = await createVerifier(key);
      await storageSet(localArea, {
        [CRYPTO_METADATA_KEY]: { schema_version: "resume_library_crypto.v1", mode: PRIVACY_MODE, salt: bytesToBase64(salt), verifier, created_at: createdAt },
        [SETTINGS_KEY]: defaultSettings(),
      });
      await storageRemove(localArea, [DEVICE_KEY_STORAGE_KEY]);
      activeKey = key;
      activeMode = PRIVACY_MODE;
      return { ok: true, mode: activeMode };
    }

    async function unlockDevice() {
      const [meta, stored] = await Promise.all([metadata(), storageGet(localArea, [DEVICE_KEY_STORAGE_KEY])]);
      if (!meta || meta.mode !== DEVICE_MODE || !stored[DEVICE_KEY_STORAGE_KEY]) return { ok: false, error_code: "RESUME_LIBRARY_DEVICE_KEY_MISSING" };
      try {
        const key = await importAesKey(base64ToBytes(stored[DEVICE_KEY_STORAGE_KEY]));
        if (!await verifyKey(key, meta.verifier)) return { ok: false, error_code: "RESUME_LIBRARY_DEVICE_KEY_INVALID" };
        activeKey = key;
        activeMode = DEVICE_MODE;
        return { ok: true, mode: activeMode };
      } catch (_error) {
        return { ok: false, error_code: "RESUME_LIBRARY_DEVICE_KEY_INVALID" };
      }
    }

    async function unlock(password) {
      const meta = await metadata();
      if (!meta) return { ok: false, error_code: "RESUME_LIBRARY_NOT_INITIALIZED" };
      if (meta.mode === DEVICE_MODE) return unlockDevice();
      try {
        const key = await derivePrivacyKey(password, base64ToBytes(meta.salt));
        if (!await verifyKey(key, meta.verifier)) return { ok: false, error_code: "RESUME_LIBRARY_PASSWORD_INCORRECT" };
        activeKey = key;
        activeMode = PRIVACY_MODE;
        return { ok: true, mode: activeMode };
      } catch (_error) {
        return { ok: false, error_code: "RESUME_LIBRARY_PASSWORD_INCORRECT" };
      }
    }

    function lock() {
      activeKey = null;
      activeMode = "";
    }

    function requireKey() {
      if (!activeKey) throw new Error("RESUME_LIBRARY_LOCKED");
      return activeKey;
    }

    async function allRecords(storeName) {
      const db = await database();
      const transaction = db.transaction(storeName, "readonly");
      return requestResult(transaction.objectStore(storeName).getAll());
    }

    async function getRecord(storeName, id) {
      const db = await database();
      const transaction = db.transaction(storeName, "readonly");
      return requestResult(transaction.objectStore(storeName).get(id));
    }

    async function putRecord(storeName, record) {
      const db = await database();
      const transaction = db.transaction(storeName, "readwrite");
      transaction.objectStore(storeName).put(record);
      await transactionDone(transaction);
    }

    async function deleteRecord(storeName, id) {
      const db = await database();
      const transaction = db.transaction(storeName, "readwrite");
      transaction.objectStore(storeName).delete(id);
      await transactionDone(transaction);
    }

    async function settings() {
      const stored = await storageGet(localArea, [SETTINGS_KEY]);
      const value = stored[SETTINGS_KEY] && typeof stored[SETTINGS_KEY] === "object" ? stored[SETTINGS_KEY] : defaultSettings();
      return { ...defaultSettings(), retention_days: safeRetentionDays(value.retention_days) };
    }

    async function updateSettings(next = {}) {
      const normalized = { ...defaultSettings(), retention_days: safeRetentionDays(next.retention_days) };
      await storageSet(localArea, { [SETTINGS_KEY]: normalized });
      return normalized;
    }

    async function listResumes() {
      const key = requireKey();
      const records = await allRecords(RESUME_STORE);
      const results = [];
      for (const record of records) {
        try {
          results.push(await decryptJson(record, key, `resume:${record.id}`));
        } catch (_error) {
          throw new Error("RESUME_LIBRARY_DECRYPT_FAILED");
        }
      }
      return results.sort((left, right) => String(right.imported_at || "").localeCompare(String(left.imported_at || "")));
    }

    async function saveResume(raw = {}, retentionDays) {
      const key = requireKey();
      const normalizedText = Core.documentText(raw.text);
      if (!normalizedText) return { ok: false, error_code: "RESUME_LIBRARY_TEXT_MISSING" };
      const contentHash = await hashText(normalizedText);
      const existing = (await listResumes()).find((item) => item.content_hash === contentHash);
      if (existing) return { ok: false, error_code: "RESUME_LIBRARY_DUPLICATE", existing };
      const now = Date.now();
      const payload = {
        schema_version: Core.LIBRARY_SCHEMA,
        id: Core.compactText(raw.id, 120) || randomId("resume"),
        display_name: Core.compactText(raw.display_name, 120) || "未命名候选人",
        source_filename: Core.compactText(raw.source_filename, 240),
        source_type: Core.compactText(raw.source_type, 40) || "TEXT",
        text: normalizedText,
        content_hash: contentHash,
        linked_candidate_key: Core.compactText(raw.linked_candidate_key, 160),
        linked_candidate_label: Core.compactText(raw.linked_candidate_label, 120),
        imported_at: new Date(now).toISOString(),
        pinned: raw.pinned === true,
        expires_at: raw.pinned === true ? null : Core.expiryFrom(now, safeRetentionDays(retentionDays)),
      };
      const encrypted = await encryptJson(payload, key, `resume:${payload.id}`);
      await putRecord(RESUME_STORE, {
        id: payload.id,
        ...encrypted,
        imported_at: payload.imported_at,
        pinned: payload.pinned,
        expires_at: payload.expires_at,
      });
      return { ok: true, resume: payload };
    }

    async function updateResume(payload) {
      const key = requireKey();
      const normalized = { ...payload, schema_version: Core.LIBRARY_SCHEMA };
      const encrypted = await encryptJson(normalized, key, `resume:${normalized.id}`);
      await putRecord(RESUME_STORE, {
        id: normalized.id,
        ...encrypted,
        imported_at: normalized.imported_at,
        pinned: normalized.pinned === true,
        expires_at: normalized.expires_at || null,
      });
      return normalized;
    }

    async function togglePin(resumeId, pinned, retentionDays, nowMs = Date.now()) {
      const key = requireKey();
      const record = await getRecord(RESUME_STORE, resumeId);
      if (!record) return { ok: false, error_code: "RESUME_LIBRARY_ENTRY_NOT_FOUND" };
      const payload = await decryptJson(record, key, `resume:${record.id}`);
      payload.pinned = pinned === true;
      payload.expires_at = payload.pinned ? null : Core.unpinnedExpiry(nowMs, safeRetentionDays(retentionDays));
      await updateResume(payload);
      return { ok: true, resume: payload };
    }

    async function deleteResume(resumeId) {
      requireKey();
      await deleteRecord(RESUME_STORE, resumeId);
      const analyses = await allRecords(ANALYSIS_STORE);
      for (const record of analyses) {
        if (Array.isArray(record.resume_ids) && record.resume_ids.includes(resumeId)) await deleteRecord(ANALYSIS_STORE, record.cache_key);
      }
      return { ok: true };
    }

    async function purgeExpiredWithoutUnlock(nowMs = Date.now()) {
      const records = await allRecords(RESUME_STORE);
      const removedIds = [];
      for (const record of records) {
        if (Core.isExpired(record, nowMs)) {
          removedIds.push(record.id);
          await deleteRecord(RESUME_STORE, record.id);
        }
      }
      const analyses = await allRecords(ANALYSIS_STORE);
      for (const record of analyses) {
        const expired = record.expires_at && Date.parse(record.expires_at) <= Number(nowMs);
        const referencesRemoved = Array.isArray(record.resume_ids) && record.resume_ids.some((id) => removedIds.includes(id));
        if (expired || referencesRemoved) await deleteRecord(ANALYSIS_STORE, record.cache_key);
      }
      return { ok: true, removed_count: removedIds.length, removed_ids: removedIds };
    }

    async function purgeExpired(nowMs = Date.now()) {
      requireKey();
      return purgeExpiredWithoutUnlock(nowMs);
    }

    async function saveAnalysis(cacheKey, result, resumeIds, expiresAt = null) {
      const key = requireKey();
      const payload = {
        schema_version: "resume_review_cached_analysis.v1",
        cache_key: cacheKey,
        result,
        resume_ids: Array.isArray(resumeIds) ? resumeIds.slice(0, 12) : [],
        created_at: new Date().toISOString(),
      };
      const encrypted = await encryptJson(payload, key, `analysis:${cacheKey}`);
      await putRecord(ANALYSIS_STORE, {
        cache_key: cacheKey,
        ...encrypted,
        resume_ids: payload.resume_ids,
        expires_at: expiresAt || null,
        created_at: payload.created_at,
      });
      return payload;
    }

    async function getAnalysis(cacheKey) {
      const key = requireKey();
      const record = await getRecord(ANALYSIS_STORE, cacheKey);
      if (!record) return null;
      if (record.expires_at && Date.parse(record.expires_at) <= Date.now()) {
        await deleteRecord(ANALYSIS_STORE, cacheKey);
        return null;
      }
      return decryptJson(record, key, `analysis:${cacheKey}`);
    }

    async function switchMode(nextMode, password = "") {
      const oldKey = requireKey();
      if (![DEVICE_MODE, PRIVACY_MODE].includes(nextMode)) return { ok: false, error_code: "RESUME_LIBRARY_MODE_INVALID" };
      if (nextMode === activeMode) return { ok: true, mode: activeMode };
      if (nextMode === PRIVACY_MODE && String(password || "").length < 8) return { ok: false, error_code: "RESUME_LIBRARY_PASSWORD_TOO_SHORT" };
      const resumeRecords = await allRecords(RESUME_STORE);
      const analysisRecords = await allRecords(ANALYSIS_STORE);
      const resumePayloads = await Promise.all(resumeRecords.map((record) => decryptJson(record, oldKey, `resume:${record.id}`)));
      const analysisPayloads = await Promise.all(analysisRecords.map((record) => decryptJson(record, oldKey, `analysis:${record.cache_key}`)));
      let nextKey;
      let nextMeta;
      let encodedDeviceKey = "";
      if (nextMode === DEVICE_MODE) {
        const generated = await generateDeviceKey();
        nextKey = generated.key;
        encodedDeviceKey = generated.encoded;
        nextMeta = { schema_version: "resume_library_crypto.v1", mode: DEVICE_MODE, verifier: await createVerifier(nextKey), created_at: new Date().toISOString() };
      } else {
        const salt = cryptoApi.getRandomValues(new Uint8Array(16));
        nextKey = await derivePrivacyKey(password, salt);
        nextMeta = { schema_version: "resume_library_crypto.v1", mode: PRIVACY_MODE, salt: bytesToBase64(salt), verifier: await createVerifier(nextKey), created_at: new Date().toISOString() };
      }
      try {
        for (const payload of resumePayloads) {
          const encrypted = await encryptJson(payload, nextKey, `resume:${payload.id}`);
          await putRecord(RESUME_STORE, { id: payload.id, ...encrypted, imported_at: payload.imported_at, pinned: payload.pinned === true, expires_at: payload.expires_at || null });
        }
        for (const payload of analysisPayloads) {
          const encrypted = await encryptJson(payload, nextKey, `analysis:${payload.cache_key}`);
          const oldRecord = analysisRecords.find((record) => record.cache_key === payload.cache_key);
          await putRecord(ANALYSIS_STORE, { cache_key: payload.cache_key, ...encrypted, resume_ids: payload.resume_ids, expires_at: oldRecord && oldRecord.expires_at || null, created_at: payload.created_at });
        }
        if (nextMode === DEVICE_MODE) await storageSet(localArea, { [DEVICE_KEY_STORAGE_KEY]: encodedDeviceKey, [CRYPTO_METADATA_KEY]: nextMeta });
        else await storageSet(localArea, { [CRYPTO_METADATA_KEY]: nextMeta });
      } catch (_error) {
        for (const record of resumeRecords) await putRecord(RESUME_STORE, record);
        for (const record of analysisRecords) await putRecord(ANALYSIS_STORE, record);
        return { ok: false, error_code: "RESUME_LIBRARY_MODE_SWITCH_FAILED" };
      }
      if (nextMode === PRIVACY_MODE) await storageRemove(localArea, [DEVICE_KEY_STORAGE_KEY]).catch(() => {});
      activeKey = nextKey;
      activeMode = nextMode;
      return { ok: true, mode: activeMode };
    }

    return {
      status,
      initialize,
      unlock,
      lock,
      settings,
      updateSettings,
      listResumes,
      saveResume,
      togglePin,
      deleteResume,
      purgeExpired,
      purgeExpiredWithoutUnlock,
      saveAnalysis,
      getAnalysis,
      switchMode,
      hashText,
    };
  }

  return {
    DB_NAME,
    CRYPTO_METADATA_KEY,
    DEVICE_KEY_STORAGE_KEY,
    SETTINGS_KEY,
    DEVICE_MODE,
    PRIVACY_MODE,
    PBKDF2_ITERATIONS,
    safeRetentionDays,
    defaultSettings,
    createLibrary,
  };
});
