(function initBossResumeReviewCore(root, factory) {
  const exported = factory();
  if (typeof module === "object" && module.exports) module.exports = exported;
  root.BossResumeReviewCore = exported;
})(typeof globalThis !== "undefined" ? globalThis : this, () => {
  const REQUEST_SCHEMA = "resume_review_request.v1";
  const RESULT_SCHEMA = "resume_review_result.v1";
  const LIBRARY_SCHEMA = "resume_library_entry.v1";
  const PROMPT_VERSION = "resume_review_prompt.v2";
  const MODES = Object.freeze({
    DEEP: "DEEP_ANALYSIS",
    RANK: "RANKING",
    COMPARE: "COMPARISON",
  });
  const RETENTION_DAYS = Object.freeze([3, 7, 15, 30, 90, 0]);
  const DEFAULT_RETENTION_DAYS = 15;
  const MAX_RESUME_TEXT_CHARS = 80000;
  const MAX_RESUMES_BY_MODE = Object.freeze({
    [MODES.DEEP]: 1,
    [MODES.RANK]: 12,
    [MODES.COMPARE]: 2,
  });
  const AI_TEXT_LIMIT_BY_MODE = Object.freeze({
    [MODES.DEEP]: 60000,
    [MODES.RANK]: 12000,
    [MODES.COMPARE]: 30000,
  });
  const DEGREE_LEVEL_PATTERN = /博士后|博士(?:研究生)?|硕士(?:研究生)?|研究生|本科|专科|大专|中专|高中|学士|EMBA|MBA/gi;
  const DEGREE_CRITERION_PATTERN = /(?:博士后|博士(?:研究生)?|硕士(?:研究生)?|研究生|本科|专科|大专|中专|高中|学士|EMBA|MBA)(?:学历)?(?:及以上|以上|及以下|以下|优先|不限)?/gi;
  const PHONE_PATTERN = /(?<!\d)(?:\+?86[-\s]?)?1[3-9]\d(?:[-\s]?\d){8}(?!\d)/g;
  const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
  const ID_CARD_PATTERN = /(?<![0-9A-Z])\d{6}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[0-9X](?![0-9A-Z])/gi;
  const URL_PATTERN = /https?:\/\/[^\s<]+/gi;
  const DATA_IMAGE_PATTERN = /data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+/gi;
  const AGE_VALUE_PATTERN = /(?<!\d)\d{1,3}\s*周?岁(?:\s*(?:以下|以内|以上|左右|至\s*\d{1,3}\s*周?岁))?(?!\d)/g;
  const BIRTH_YEAR_PATTERN = /(?:(?:19|20)\d{2}年\s*(?:出生|生)|生于\s*(?:19|20)\d{2}年?)/g;
  const LABELED_ADDRESS_LINE = /^(?:详\s*细\s*地\s*址|家\s*庭\s*住\s*址|现\s*居\s*住\s*址|居\s*住\s*地\s*址|户\s*籍\s*地\s*址|通\s*讯\s*地\s*址)\s*[:：].*$/gim;
  const DETAILED_ADDRESS_PATTERN = /(?:北京市|天津市|上海市|重庆市|[\u4e00-\u9fa5]{2,8}省)[^\n]{0,36}(?:市|县|区)[^\n]{0,48}(?:路|街|道|巷|号|小区|栋|单元|室)/g;
  const LABELED_NAME_LINE = /^(?:姓\s*名|名\s*字)\s*[:：].*$/gim;
  const LABELED_NAME_CAPTURE = /^(?:姓\s*名|名\s*字)\s*[:：]\s*([\u3400-\u9fff·]{2,12}|[A-Z][A-Z .'-]{1,39})/im;
  const LABELED_AGE_LINE = /^(?:年\s*龄|出\s*生\s*日\s*期|出\s*生\s*年\s*月|生\s*日)\s*[:：].*$/gim;
  const LABELED_GENDER_LINE = /^(?:性\s*别|民\s*族|婚\s*姻\s*状\s*况|婚\s*育\s*状\s*况|健\s*康\s*状\s*况)\s*[:：].*$/gim;
  const LABELED_PHOTO_LINE = /^(?:照\s*片|头\s*像|证\s*件\s*照)\s*[:：].*$/gim;
  const SENSITIVE_JOB_CLAUSE_PATTERN = /(?:年龄|性别|民族|婚姻状况?|婚育状况?|健康状况?|户籍|身份证件?|证件照|照片|头像|男性|女性|男士|女士)(?:要求|限制|条件|优先|不限)?\s*[:：]?\s*[^，,；;\n。]*/gi;
  const REDACTION_PLACEHOLDER_PATTERN = /\[(?:姓名已移除|电话已移除|邮箱已移除|证件号已移除|详细住址已移除|年龄已移除|敏感信息已移除|照片已移除|链接已移除|学历层级已隐藏)\]/g;

  function compactText(value, limit = 4000) {
    return String(value == null ? "" : value).replace(/\s+/g, " ").trim().slice(0, limit);
  }

  function documentText(value, limit = MAX_RESUME_TEXT_CHARS) {
    return String(value == null ? "" : value)
      .replace(/\u0000/g, "")
      .replace(/\r\n?/g, "\n")
      .replace(/[\t\f\v]+/g, " ")
      .replace(/[ ]{2,}/g, " ")
      .replace(/\n{4,}/g, "\n\n\n")
      .trim()
      .slice(0, limit);
  }

  function escapeRegExp(value) {
    return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function replaceAndCount(source, pattern, replacement, counts, key) {
    let count = 0;
    const next = source.replace(pattern, (...args) => {
      count += 1;
      return typeof replacement === "function" ? replacement(...args) : replacement;
    });
    if (count) counts[key] = (counts[key] || 0) + count;
    return next;
  }

  function extractLabeledDisplayName(rawText) {
    const text = documentText(rawText);
    const labeledMatch = text.match(LABELED_NAME_CAPTURE);
    if (labeledMatch) return compactText(labeledMatch[1], 80);
    const firstLine = text.split(/\r?\n/)[0];
    if (!firstLine) return "";
    const firstLineMatch = firstLine.trim().match(/^([㐀-鿿·]{2,12}|[A-Z][A-Z .'-]{1,39})$/);
    return firstLineMatch ? compactText(firstLineMatch[1], 80) : "";
  }

  function redactForAi(rawText, localDisplayName = "") {
    const counts = {};
    let value = documentText(rawText);
    value = replaceAndCount(value, LABELED_NAME_LINE, "[姓名已移除]", counts, "name");
    const localName = compactText(localDisplayName, 80);
    if (localName.length >= 2) {
      value = replaceAndCount(value, new RegExp(escapeRegExp(localName), "gi"), "[姓名已移除]", counts, "name");
    }
    value = replaceAndCount(value, PHONE_PATTERN, "[电话已移除]", counts, "phone");
    value = replaceAndCount(value, EMAIL_PATTERN, "[邮箱已移除]", counts, "email");
    value = replaceAndCount(value, ID_CARD_PATTERN, "[证件号已移除]", counts, "identity_document");
    value = replaceAndCount(value, LABELED_ADDRESS_LINE, "[详细住址已移除]", counts, "address");
    value = replaceAndCount(value, DETAILED_ADDRESS_PATTERN, "[详细住址已移除]", counts, "address");
    value = replaceAndCount(value, LABELED_PHOTO_LINE, "[照片已移除]", counts, "photo");
    value = replaceAndCount(value, DATA_IMAGE_PATTERN, "[照片已移除]", counts, "photo");
    value = replaceAndCount(value, URL_PATTERN, "[链接已移除]", counts, "url");
    value = replaceAndCount(value, DEGREE_LEVEL_PATTERN, "[学历层级已隐藏]", counts, "education_level");
    value = documentText(value);
    const remaining = sensitiveFindings(value, localName);
    return {
      text: value,
      redaction_counts: counts,
      safe_for_ai: remaining.length === 0,
      remaining_sensitive_types: remaining,
    };
  }

  function sensitiveFindings(value, localDisplayName = "") {
    const source = String(value || "");
    const findings = [];
    const checks = [
      ["phone", new RegExp(PHONE_PATTERN.source, PHONE_PATTERN.flags)],
      ["email", new RegExp(EMAIL_PATTERN.source, EMAIL_PATTERN.flags)],
      ["identity_document", new RegExp(ID_CARD_PATTERN.source, ID_CARD_PATTERN.flags)],
      ["address", new RegExp(LABELED_ADDRESS_LINE.source, LABELED_ADDRESS_LINE.flags)],
      ["address", new RegExp(DETAILED_ADDRESS_PATTERN.source, DETAILED_ADDRESS_PATTERN.flags)],
      ["name", new RegExp(LABELED_NAME_LINE.source, LABELED_NAME_LINE.flags)],
      ["photo", new RegExp(LABELED_PHOTO_LINE.source, LABELED_PHOTO_LINE.flags)],
      ["photo", new RegExp(DATA_IMAGE_PATTERN.source, DATA_IMAGE_PATTERN.flags)],
      ["education_level", new RegExp(DEGREE_LEVEL_PATTERN.source, DEGREE_LEVEL_PATTERN.flags)],
    ];
    checks.forEach(([name, pattern]) => {
      if (pattern.test(source)) findings.push(name);
    });
    const localName = compactText(localDisplayName, 80);
    if (localName.length >= 2 && new RegExp(escapeRegExp(localName), "i").test(source)) findings.push("name");
    return [...new Set(findings)];
  }

  function sanitizeJobCriteriaText(value, limit) {
    let sanitized = documentText(value);
    sanitized = sanitized.replace(SENSITIVE_JOB_CLAUSE_PATTERN, " ");
    sanitized = sanitized.replace(DEGREE_CRITERION_PATTERN, " ");
    sanitized = redactForAi(sanitized).text;
    sanitized = sanitized.replace(REDACTION_PLACEHOLDER_PATTERN, " ");
    return compactText(sanitized, limit);
  }

  function normalizeJobContext(raw = {}) {
    const source = raw && typeof raw === "object" ? raw : {};
    const keywords = Array.isArray(source.target_keywords)
      ? source.target_keywords.map((item) => sanitizeJobCriteriaText(item, 80)).filter(Boolean).slice(0, 30)
      : compactText(source.target_keywords, 1200).split(/[，,；;\n]+/).map((item) => sanitizeJobCriteriaText(item, 80)).filter(Boolean).slice(0, 30);
    const normalized = {
      profile_key: compactText(source.profile_key, 120),
      profile_name: sanitizeJobCriteriaText(source.profile_name, 120),
      job_config_version: compactText(source.job_config_version || source.updated_at || source.version || source.profile_key, 160),
      job_title: sanitizeJobCriteriaText(source.job_title || source.title, 160),
      locations: sanitizeJobCriteriaText(source.locations, 240),
      target_keywords: [...new Set(keywords.map((item) => item.toLowerCase()))],
      job_requirements: sanitizeJobCriteriaText(source.job_requirements || source.must_have, 2400),
    };
    normalized.enabled = Boolean(normalized.job_title || normalized.target_keywords.length || normalized.job_requirements);
    return normalized;
  }

  function modeSelectionError(mode, count) {
    if (!Object.values(MODES).includes(mode)) return "RESUME_REVIEW_MODE_INVALID";
    if (mode === MODES.DEEP && count !== 1) return "RESUME_REVIEW_DEEP_REQUIRES_ONE";
    if (mode === MODES.COMPARE && count !== 2) return "RESUME_REVIEW_COMPARE_REQUIRES_TWO";
    if (mode === MODES.RANK && count < 2) return "RESUME_REVIEW_RANK_REQUIRES_TWO";
    if (count > MAX_RESUMES_BY_MODE[mode]) return "RESUME_REVIEW_TOO_MANY_RESUMES";
    return "";
  }

  function buildRequestPayload({ mode, resumes, job_context: rawJobContext = {} } = {}) {
    const list = Array.isArray(resumes) ? resumes : [];
    const selectionError = modeSelectionError(mode, list.length);
    if (selectionError) return { ok: false, error_code: selectionError };
    const candidates = [];
    const candidateMap = {};
    for (let index = 0; index < list.length; index += 1) {
      const resume = list[index] && typeof list[index] === "object" ? list[index] : {};
      const candidateRef = `CANDIDATE_${index + 1}`;
      const localDisplayName = compactText(resume.display_name, 120) || extractLabeledDisplayName(resume.text);
      const redacted = redactForAi(resume.text, localDisplayName);
      if (!redacted.safe_for_ai) {
        return { ok: false, error_code: "RESUME_REVIEW_PRIVACY_CHECK_FAILED", sensitive_types: redacted.remaining_sensitive_types };
      }
      const safeText = documentText(redacted.text, AI_TEXT_LIMIT_BY_MODE[mode]);
      if (safeText.length < 20) return { ok: false, error_code: "RESUME_REVIEW_TEXT_INSUFFICIENT" };
      candidates.push({
        candidate_ref: candidateRef,
        resume_text: safeText,
        source_truncated: redacted.text.length > safeText.length,
      });
      candidateMap[candidateRef] = {
        resume_id: compactText(resume.id, 120),
        display_name: localDisplayName || `候选人${index + 1}`,
        content_hash: compactText(resume.content_hash, 128),
      };
    }
    return {
      ok: true,
      candidate_map: candidateMap,
      payload: {
        schema_version: REQUEST_SCHEMA,
        prompt_version: PROMPT_VERSION,
        mode,
        job_context: normalizeJobContext(rawJobContext),
        candidates,
        policy: {
          decision_support_only: true,
          degree_level_excluded_from_scoring: true,
          institution_prestige_not_a_standalone_score: true,
        },
      },
    };
  }

  function boundedStringList(value, limit = 8, itemLimit = 600) {
    const source = typeof value === "string" ? [value] : (Array.isArray(value) ? value : []);
    return source.map((item) => compactText(item, itemLimit)).filter(Boolean).slice(0, limit);
  }

  function integerScore(value, nullable = false) {
    if (nullable && (value === null || typeof value === "undefined")) return null;
    const normalized = Number.isInteger(value)
      ? value
      : (typeof value === "string" && /^\d{1,3}$/.test(value.trim()) ? Number(value.trim()) : undefined);
    return Number.isInteger(normalized) && normalized >= 0 && normalized <= 100 ? normalized : undefined;
  }

  function parseJsonObject(value) {
    if (value && typeof value === "object") return value;
    let source = String(value || "").replace(/^\uFEFF/, "").trim();
    const fence = source.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
    if (fence) source = fence[1].trim();
    let parsed = JSON.parse(source);
    if (typeof parsed === "string") parsed = JSON.parse(parsed);
    return parsed;
  }

  function looksLikeResumeCandidate(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const detailKeys = [
      "strengths", "advantages", "limitations", "weaknesses", "career_trajectory", "career_path",
      "capability_evidence", "evidence", "credibility_notes", "credibility", "risks_and_unknowns",
      "risks", "unknowns", "job_match_score", "match_score", "score",
    ];
    return detailKeys.some((key) => Object.prototype.hasOwnProperty.call(value, key));
  }

  function canonicalResultSource(parsed, expectedCandidateCount = 0) {
    let current = parsed;
    let inherited = {};
    for (let depth = 0; depth < 3; depth += 1) {
      if (Array.isArray(current)) return { ...inherited, candidates: current };
      if (!current || typeof current !== "object") return current;
      const merged = { ...inherited, ...current };
      const candidates = Array.isArray(current.candidates)
        ? current.candidates
        : (Array.isArray(current.results)
          ? current.results
          : (Array.isArray(current.candidate_results)
            ? current.candidate_results
            : (Array.isArray(current.items) ? current.items : null)));
      if (candidates) return { ...merged, candidates };
      if (current.candidate && typeof current.candidate === "object" && !Array.isArray(current.candidate)) {
        return { ...merged, candidates: [current.candidate] };
      }
      if (expectedCandidateCount === 1 && looksLikeResumeCandidate(current)) {
        return { ...merged, candidates: [current] };
      }
      const nestedKey = ["result", "data", "output", "response", "payload"]
        .find((key) => current[key] && typeof current[key] === "object");
      if (!nestedKey) return merged;
      inherited = merged;
      current = current[nestedKey];
    }
    return inherited;
  }

  function normalizedCandidateRef(value) {
    const source = compactText(value, 40);
    const match = source.match(/^candidate[\s_-]?(\d+)$/i);
    return match ? `CANDIDATE_${Number(match[1])}` : source;
  }

  function aliasedStringList(item, keys, limit = 8) {
    for (const key of keys) {
      const values = boundedStringList(item && item[key], limit);
      if (values.length) return values;
    }
    return [];
  }

  function validateResult(raw, requestPayload) {
    const privacySource = typeof raw === "string" ? raw : JSON.stringify(raw || {});
    const privacyFindings = sensitiveFindings(privacySource);
    const request = requestPayload && typeof requestPayload === "object" ? requestPayload : {};
    const expectedRefs = Array.isArray(request.candidates) ? request.candidates.map((item) => item.candidate_ref) : [];
    let source;
    try {
      source = canonicalResultSource(parseJsonObject(raw), expectedRefs.length);
    } catch (_error) {
      return { ok: false, error_code: "RESUME_REVIEW_RESPONSE_INVALID_JSON" };
    }
    if (!source || typeof source !== "object" || Array.isArray(source)) return { ok: false, error_code: "RESUME_REVIEW_RESPONSE_NOT_OBJECT" };
    const declaredSchema = compactText(source.schema_version || source.schema, 120);
    const declaredPrompt = compactText(source.prompt_version, 120);
    const declaredMode = compactText(source.mode, 80);
    if ((declaredSchema && declaredSchema !== RESULT_SCHEMA)
      || (declaredPrompt && declaredPrompt !== PROMPT_VERSION)
      || (declaredMode && declaredMode !== request.mode)) {
      return { ok: false, error_code: "RESUME_REVIEW_RESPONSE_SCHEMA_MISMATCH" };
    }
    if (!Array.isArray(source.candidates) || source.candidates.length !== expectedRefs.length) {
      return { ok: false, error_code: "RESUME_REVIEW_RESPONSE_CANDIDATES_INVALID" };
    }
    const seen = new Set();
    const candidates = [];
    for (const item of source.candidates) {
      const rawRef = item && (item.candidate_ref || item.candidate_id || item.id);
      let ref = normalizedCandidateRef(rawRef);
      if (!ref && expectedRefs.length === 1) ref = expectedRefs[0];
      if (!expectedRefs.includes(ref) || seen.has(ref)) return { ok: false, error_code: "RESUME_REVIEW_RESPONSE_CANDIDATE_REF_INVALID" };
      seen.add(ref);
      const strengths = aliasedStringList(item, ["strengths", "advantages"]);
      const limitations = aliasedStringList(item, ["limitations", "weaknesses"]);
      const careerTrajectory = aliasedStringList(item, ["career_trajectory", "career_path"]);
      const capabilityEvidence = aliasedStringList(item, ["capability_evidence", "evidence"], 10);
      const credibilityNotes = aliasedStringList(item, ["credibility_notes", "credibility"]);
      const risksAndUnknowns = aliasedStringList(item, ["risks_and_unknowns", "risks", "unknowns"]);
      const rawJobScore = item && (item.job_match_score ?? item.match_score ?? item.score);
      const jobScore = request.job_context && request.job_context.enabled ? integerScore(rawJobScore, true) : null;
      if (typeof jobScore === "undefined") return { ok: false, error_code: "RESUME_REVIEW_RESPONSE_SCORE_INVALID" };
      if (request.job_context && request.job_context.enabled && jobScore === null) return { ok: false, error_code: "RESUME_REVIEW_RESPONSE_JOB_SCORE_MISSING" };
      const summary = compactText(item && (item.summary || item.overview || item.profile_summary), 1200)
        || strengths[0]
        || capabilityEvidence[0]
        || careerTrajectory[0]
        || compactText(source.summary || source.overview, 1200);
      candidates.push({
        candidate_ref: ref,
        summary,
        strengths,
        limitations,
        career_trajectory: careerTrajectory,
        capability_evidence: capabilityEvidence,
        credibility_notes: credibilityNotes,
        risks_and_unknowns: risksAndUnknowns,
        job_match_score: jobScore,
        job_match_reasons: request.job_context && request.job_context.enabled
          ? aliasedStringList(item, ["job_match_reasons", "match_reasons", "reasons"])
          : [],
      });
    }
    if (candidates.some((item) => !item.summary)) return { ok: false, error_code: "RESUME_REVIEW_RESPONSE_SUMMARY_MISSING" };
    let ranking = [];
    if (request.mode === MODES.RANK) {
      if (!Array.isArray(source.ranking) || source.ranking.length !== expectedRefs.length) return { ok: false, error_code: "RESUME_REVIEW_RESPONSE_RANKING_INVALID" };
      ranking = source.ranking.map((item) => ({
        candidate_ref: normalizedCandidateRef(item && (item.candidate_ref || item.candidate_id || item.id)),
        rank: Number(item && item.rank),
        score: integerScore(item && item.score),
        rationale: compactText(item && item.rationale, 800),
      }));
      if (ranking.some((item) => !expectedRefs.includes(item.candidate_ref) || !Number.isInteger(item.rank) || item.rank < 1 || typeof item.score === "undefined" || !item.rationale)) {
        return { ok: false, error_code: "RESUME_REVIEW_RESPONSE_RANKING_INVALID" };
      }
      if (new Set(ranking.map((item) => item.candidate_ref)).size !== expectedRefs.length) return { ok: false, error_code: "RESUME_REVIEW_RESPONSE_RANKING_INVALID" };
      if (request.job_context && request.job_context.enabled && ranking.some((item) => {
        const candidate = candidates.find((candidateItem) => candidateItem.candidate_ref === item.candidate_ref);
        return !candidate || candidate.job_match_score !== item.score;
      })) return { ok: false, error_code: "RESUME_REVIEW_RESPONSE_RANKING_SCORE_MISMATCH" };
    }
    let comparison = [];
    if (request.mode === MODES.COMPARE) {
      comparison = Array.isArray(source.comparison) ? source.comparison.slice(0, 10).map((item) => ({
        axis: compactText(item && item.axis, 120),
        candidate_findings: expectedRefs.reduce((result, ref) => {
          const findings = item && item.candidate_findings && typeof item.candidate_findings === "object" ? item.candidate_findings : {};
          const matchingKey = Object.keys(findings).find((key) => normalizedCandidateRef(key) === ref);
          result[ref] = compactText(matchingKey ? findings[matchingKey] : "", 800);
          return result;
        }, {}),
      })).filter((item) => item.axis && expectedRefs.every((ref) => item.candidate_findings[ref])) : [];
      if (!comparison.length) return { ok: false, error_code: "RESUME_REVIEW_RESPONSE_COMPARISON_INVALID" };
    }
    return {
      ok: true,
      result: {
        schema_version: RESULT_SCHEMA,
        prompt_version: PROMPT_VERSION,
        mode: request.mode,
        summary: compactText(source.summary || source.overview, 1400) || candidates.map((item) => item.summary).filter(Boolean).join("；").slice(0, 1400),
        candidates,
        ranking,
        comparison,
        conclusion: compactText(source.conclusion || source.final_assessment || source.summary, 1600),
        output_advisories: privacyFindings,
      },
      privacy_findings: privacyFindings,
    };
  }

  function canonicalize(value) {
    if (Array.isArray(value)) return value.map(canonicalize);
    if (!value || typeof value !== "object") return value;
    return Object.keys(value).sort().reduce((result, key) => {
      result[key] = canonicalize(value[key]);
      return result;
    }, {});
  }

  function cacheDescriptor({ mode, content_hashes, job_context, provider_id, model } = {}) {
    return canonicalize({
      schema_version: "resume_review_cache_key.v1",
      prompt_version: PROMPT_VERSION,
      mode,
      content_hashes: Array.isArray(content_hashes) ? content_hashes.map((item) => compactText(item, 128)) : [],
      job_context: normalizeJobContext(job_context),
      provider_id: compactText(provider_id, 80),
      model: compactText(model, 160),
    });
  }

  function expiryFrom(nowMs, retentionDays = DEFAULT_RETENTION_DAYS) {
    const days = RETENTION_DAYS.includes(Number(retentionDays)) ? Number(retentionDays) : DEFAULT_RETENTION_DAYS;
    return days === 0 ? null : new Date(Number(nowMs) + days * 86400000).toISOString();
  }

  function unpinnedExpiry(nowMs, retentionDays = DEFAULT_RETENTION_DAYS) {
    return expiryFrom(nowMs, retentionDays);
  }

  function isExpired(entry, nowMs = Date.now()) {
    if (!entry || entry.pinned === true || !entry.expires_at) return false;
    const timestamp = Date.parse(entry.expires_at);
    return Number.isFinite(timestamp) && timestamp <= Number(nowMs);
  }

  return {
    REQUEST_SCHEMA,
    RESULT_SCHEMA,
    LIBRARY_SCHEMA,
    PROMPT_VERSION,
    MODES,
    RETENTION_DAYS,
    DEFAULT_RETENTION_DAYS,
    MAX_RESUME_TEXT_CHARS,
    MAX_RESUMES_BY_MODE,
    MAX_RESUMES_BY_MODE,
    compactText,
    documentText,
    extractLabeledDisplayName,
    redactForAi,
    sensitiveFindings,
    sanitizeJobCriteriaText,
    normalizeJobContext,
    modeSelectionError,
    buildRequestPayload,
    parseJsonObject,
    canonicalResultSource,
    validateResult,
    cacheDescriptor,
    canonicalize,
    expiryFrom,
    unpinnedExpiry,
    isExpired,
  };
});
