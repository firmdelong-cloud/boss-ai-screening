(function initBossResumeReviewAi(root, factory) {
  const exported = factory(root.BossResumeReviewCore || (typeof require === "function" ? require("./resume_review_core.js") : null));
  if (typeof module === "object" && module.exports) module.exports = exported;
  root.BossResumeReviewAi = exported;
})(typeof globalThis !== "undefined" ? globalThis : this, (Core) => {
  const REQUEST_TIMEOUT_MS = 90000;

  function codeError(code, details = {}) {
    const error = new Error(code);
    error.code = code;
    Object.assign(error, details);
    return error;
  }

  function systemPrompt(mode) {
    const modeInstruction = mode === Core.MODES.RANK
      ? "对全部候选人使用完全相同的标准进行择优排序，允许并列名次。ranking 必须覆盖每个 candidate_ref。"
      : (mode === Core.MODES.COMPARE
        ? "对两名候选人按相同维度做客观对比，不预设胜者；comparison 必须逐项包含两人的发现。"
        : "对单份完整简历做深入分析，简历真实性与可能存在的信息水分只是其中一个子维度，不得主导全部结论。");
    return [
      "你是企业招聘场景中的简历审查助手，只提供证据化的辅助分析，不作录用、淘汰或最终人事决定。",
      modeInstruction,
      "只能依据输入简历和可选岗位配置，不得补充、猜测或编造候选人经历。资料未体现时必须写成未明确体现。",
      "年龄、性别、民族、婚育、健康、照片、详细住址、身份证件、电话、邮箱不得用于分析、评分、排序或结论。",
      "学历层级已在输入中隐藏。不得根据博士、硕士、研究生、本科、专科或其他学历层级加分、扣分或排序。",
      "公司和学校名称可以作为弱背景信息，但知名度、排名或所谓大厂名校光环不得单独加分；只有简历中的具体职责、项目、业务规模、成果或学习研究事实能够支持能力判断。不知名公司或学校不得扣分。",
      "如提供岗位配置，job_match_score 才返回 0 至 100 的整数，并说明岗位相关依据；未提供岗位配置时必须返回 null。",
      "RANKING 提供岗位配置时，ranking.score 必须等于对应候选人的 job_match_score，并据此排序；未提供岗位时，ranking.score 使用统一通用标准：具体经历与职责证据 30 分、能力/项目/成果证据 30 分、一致性与可信度 20 分、资料完整度 20 分。学历层级和机构知名度均不得计分。",
      "输出不得包含候选人真实姓名、电话、邮箱、证件号、详细住址、完整原文或输入之外的个人信息。",
      "不要生成简历包装评价、面试问题或最终人工提示模块。",
      "只返回一个 JSON 对象，不得返回 Markdown、代码块或 JSON 外说明。",
      `schema_version 必须为 ${Core.RESULT_SCHEMA}，prompt_version 必须为 ${Core.PROMPT_VERSION}，mode 必须与输入一致。`,
      "candidates 每项字段固定为 candidate_ref、summary、strengths、limitations、career_trajectory、capability_evidence、credibility_notes、risks_and_unknowns、job_match_score、job_match_reasons。",
      "数组字段必须是字符串数组；每条结论应具体、简洁并能够追溯到简历事实。",
      "DEEP_ANALYSIS 的 ranking 和 comparison 返回空数组。RANKING 的 ranking 覆盖所有候选人，comparison 返回空数组。COMPARISON 的 comparison 至少包含一个对比维度，ranking 返回空数组。",
      "顶层字段固定为 schema_version、prompt_version、mode、summary、candidates、ranking、comparison、conclusion。",
    ].join("\n");
  }

  function resultExample(payload) {
    return {
        schema_version: Core.RESULT_SCHEMA,
        prompt_version: Core.PROMPT_VERSION,
        mode: payload.mode,
        summary: "本次分析摘要",
        candidates: payload.candidates.map((item) => ({
          candidate_ref: item.candidate_ref,
          summary: "候选人概况",
          strengths: ["有事实支持的优势"],
          limitations: ["资料已证实的局限或未明确体现项"],
          career_trajectory: ["职业经历与发展轨迹"],
          capability_evidence: ["职责、项目或成果证据"],
          credibility_notes: ["一致性与真实性观察"],
          risks_and_unknowns: ["风险或信息缺口"],
          job_match_score: payload.job_context && payload.job_context.enabled ? 70 : null,
          job_match_reasons: payload.job_context && payload.job_context.enabled ? ["岗位相关依据"] : [],
        })),
        ranking: payload.mode === Core.MODES.RANK ? payload.candidates.map((item, index) => ({ candidate_ref: item.candidate_ref, rank: index + 1, score: payload.job_context && payload.job_context.enabled ? 70 : 65, rationale: "统一标准下的排序依据" })) : [],
        comparison: payload.mode === Core.MODES.COMPARE ? [{
          axis: "相关经历",
          candidate_findings: Object.fromEntries(payload.candidates.map((item) => [item.candidate_ref, "该候选人在此维度的客观表现"])),
        }] : [],
        conclusion: "综合结论",
      };
  }

  function userPrompt(payload) {
    return [
      "请严格按照上述协议分析以下经过本地脱敏的简历。candidate_ref 只是本次匿名编号。",
      JSON.stringify(payload),
      "返回 JSON 示例：",
      JSON.stringify(resultExample(payload)),
    ].join("\n");
  }

  function repairSystemPrompt() {
    return [
      "你只负责根据原始脱敏输入恢复或修复简历审查 JSON 协议。",
      "上一次返回为空或被截断时，必须根据原始脱敏输入重新生成完整结果；上一次已有完整结论时，只修复结构。",
      "收到隐私检查匿名类别时，不得推测、复述或讨论被移除的信息；这些类别不是分析依据。",
      "不得新增事实，不得输出真实姓名或其他个人敏感信息。",
      `只返回符合 ${Core.RESULT_SCHEMA} 和 ${Core.PROMPT_VERSION} 的 JSON 对象。`,
      "顶层必须包含且仅使用 schema_version、prompt_version、mode、summary、candidates、ranking、comparison、conclusion。",
      "candidates 每项必须包含 candidate_ref、summary、strengths、limitations、career_trajectory、capability_evidence、credibility_notes、risks_and_unknowns、job_match_score、job_match_reasons。",
      "不得返回 Markdown、代码块或解释。",
    ].join("\n");
  }

  function normalizedPrivacyFindings(value) {
    const allowed = new Set(["phone", "email", "identity_document", "address", "name", "age", "other_sensitive", "photo", "education_level"]);
    return [...new Set((Array.isArray(value) ? value : []).map((item) => String(item || "").trim()).filter((item) => allowed.has(item)))];
  }

  function repairKindForReason(reason) {
    if (reason === "RESUME_REVIEW_AI_EMPTY_RESPONSE" || reason === "RESUME_REVIEW_AI_RESULT_INCOMPLETE") return "EMPTY_OR_INCOMPLETE";
    return "CONTRACT";
  }

  function repairUserPrompt(payload, invalidContent, errorCode, options = {}) {
    const privacyFindings = normalizedPrivacyFindings(options.privacy_findings);
    const priorContent = privacyFindings.length
      ? "[UNSAFE_RESPONSE_REMOVED_LOCALLY]"
      : String(invalidContent || "[EMPTY_RESPONSE]").slice(0, 24000);
    return [
      `目标 mode：${payload.mode}`,
      `候选人匿名编号：${payload.candidates.map((item) => item.candidate_ref).join(", ")}`,
      `岗位匹配启用：${payload.job_context && payload.job_context.enabled ? "true" : "false"}`,
      `校验错误：${String(errorCode || "RESUME_REVIEW_RESPONSE_INVALID")}`,
      `隐私检查匿名类别：${privacyFindings.length ? privacyFindings.join(", ") : "NONE"}`,
      "原始脱敏输入：",
      JSON.stringify(payload),
      "必须返回的完整 JSON 结构示例：",
      JSON.stringify(resultExample(payload)),
      "上一次返回内容（可能为空或被截断）：",
      priorContent,
    ].join("\n");
  }

  function tokenBudget(mode, candidateCount) {
    if (mode === Core.MODES.RANK) return Math.min(8000, 3200 + Number(candidateCount || 0) * 450);
    if (mode === Core.MODES.COMPARE) return 5200;
    return 4400;
  }

  function providerContent(envelope) {
    const choice = envelope && Array.isArray(envelope.choices) ? envelope.choices[0] : null;
    const content = choice && choice.message ? choice.message.content : "";
    if (typeof content === "string") return content;
    if (Array.isArray(content)) return content.map((part) => (part && typeof part.text === "string" ? part.text : "")).join("");
    return "";
  }

  function isDeepSeekProvider(provider) {
    const source = provider && typeof provider === "object" ? provider : {};
    return String(source.provider_id || "").trim().toLowerCase() === "deepseek"
      || String(source.provider_kind || "").trim().toLowerCase() === "deepseek";
  }

  function httpErrorCode(status) {
    if (status === 401 || status === 403) return "RESUME_REVIEW_AI_AUTH_FAILED";
    if (status === 402) return "RESUME_REVIEW_AI_BALANCE_OR_QUOTA_ERROR";
    if (status === 429) return "RESUME_REVIEW_AI_RATE_LIMITED";
    return "RESUME_REVIEW_AI_HTTP_ERROR";
  }

  async function requestProvider(provider, body, fetchImpl, timeoutMs = REQUEST_TIMEOUT_MS) {
    let timeoutId = null;
    try {
      const response = await Promise.race([
        fetchImpl(provider.endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${provider.api_key}`,
          },
          body: JSON.stringify(body),
        }),
        new Promise((_resolve, reject) => {
          timeoutId = setTimeout(() => reject(codeError("RESUME_REVIEW_AI_TIMEOUT")), timeoutMs);
        }),
      ]);
      if (!response || typeof response.ok === "undefined") throw codeError("RESUME_REVIEW_AI_NETWORK_ERROR");
      if (!response.ok) throw codeError(httpErrorCode(Number(response.status || 0)));
      const responseText = typeof response.text === "function" ? await response.text() : "";
      if (!String(responseText || "").trim()) {
        throw codeError("RESUME_REVIEW_AI_EMPTY_RESPONSE", { recovery_eligible: true, invalid_content: "" });
      }
      let envelope;
      try {
        envelope = JSON.parse(responseText);
      } catch (_error) {
        throw codeError("RESUME_REVIEW_AI_INVALID_ENVELOPE");
      }
      const choice = envelope && Array.isArray(envelope.choices) ? envelope.choices[0] : null;
      const content = providerContent(envelope);
      const finishReason = String(choice && choice.finish_reason || "").trim().toLowerCase();
      if (finishReason === "content_filter") throw codeError("RESUME_REVIEW_AI_CONTENT_FILTERED");
      if (finishReason === "insufficient_system_resource") throw codeError("RESUME_REVIEW_AI_RESOURCE_UNAVAILABLE");
      if (finishReason === "tool_calls") throw codeError("RESUME_REVIEW_AI_TOOL_CALL_UNSUPPORTED");
      if (finishReason === "length") {
        throw codeError("RESUME_REVIEW_AI_RESULT_INCOMPLETE", { recovery_eligible: true, invalid_content: content });
      }
      if (!String(content || "").trim()) {
        throw codeError("RESUME_REVIEW_AI_EMPTY_RESPONSE", { recovery_eligible: true, invalid_content: "" });
      }
      return content;
    } catch (error) {
      if (error && error.code) throw error;
      throw codeError("RESUME_REVIEW_AI_NETWORK_ERROR");
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  function requestBody(provider, messages, payload, options = {}) {
    const body = {
      model: provider.model,
      messages,
      stream: false,
      temperature: 0.1,
      max_tokens: tokenBudget(payload.mode, payload.candidates.length),
    };
    if (provider.supports_json_object !== false) body.response_format = { type: "json_object" };
    if (isDeepSeekProvider(provider) && options.disable_thinking === true) body.thinking = { type: "disabled" };
    return body;
  }

  function validateRequest(payload) {
    if (!payload || typeof payload !== "object" || payload.schema_version !== Core.REQUEST_SCHEMA || payload.prompt_version !== Core.PROMPT_VERSION) {
      return { ok: false, error_code: "RESUME_REVIEW_REQUEST_SCHEMA_INVALID" };
    }
    const selectionError = Core.modeSelectionError(payload.mode, Array.isArray(payload.candidates) ? payload.candidates.length : 0);
    if (selectionError) return { ok: false, error_code: selectionError };
    for (const candidate of payload.candidates) {
      if (!candidate || !/^CANDIDATE_\d+$/.test(candidate.candidate_ref || "") || String(candidate.resume_text || "").length < 20) {
        return { ok: false, error_code: "RESUME_REVIEW_REQUEST_CANDIDATE_INVALID" };
      }
      const findings = Core.sensitiveFindings(candidate.resume_text);
      if (findings.length) return { ok: false, error_code: "RESUME_REVIEW_PRIVACY_CHECK_FAILED" };
    }
    return { ok: true };
  }

  async function runResumeReview({ payload, provider, fetchImpl, timeout_ms = REQUEST_TIMEOUT_MS } = {}) {
    const requestValidation = validateRequest(payload);
    if (!requestValidation.ok) return requestValidation;
    if (!provider || !provider.api_key || !provider.endpoint || !provider.model) return { ok: false, error_code: "RESUME_REVIEW_AI_PROVIDER_NOT_CONFIGURED" };
    if (typeof fetchImpl !== "function") return { ok: false, error_code: "RESUME_REVIEW_AI_NETWORK_ERROR" };
    try {
      const initialBody = requestBody(provider, [
        { role: "system", content: systemPrompt(payload.mode) },
        { role: "user", content: userPrompt(payload) },
      ], payload);
      let initialContent = "";
      let repairReason = "";
      let repairPrivacyFindings = [];
      try {
        initialContent = await requestProvider(provider, initialBody, fetchImpl, timeout_ms);
        const initialValidation = Core.validateResult(initialContent, payload);
        if (initialValidation.ok) return { ok: true, result: initialValidation.result, repaired: false };
        repairReason = initialValidation.error_code;
        repairPrivacyFindings = normalizedPrivacyFindings(Core.sensitiveFindings(initialContent));
        if (repairPrivacyFindings.length) {
          initialContent = "";
        }
      } catch (error) {
        if (!error || error.recovery_eligible !== true) throw error;
        initialContent = String(error.invalid_content || "");
        repairReason = String(error.code || "RESUME_REVIEW_RESPONSE_INVALID");
        repairPrivacyFindings = normalizedPrivacyFindings(initialContent ? Core.sensitiveFindings(initialContent) : []);
        if (repairPrivacyFindings.length) {
          initialContent = "";
        }
      }
      const repairKind = repairKindForReason(repairReason);
      const repairBody = requestBody(provider, [
        { role: "system", content: repairSystemPrompt() },
        { role: "user", content: repairUserPrompt(payload, initialContent, repairReason, { privacy_findings: repairPrivacyFindings }) },
      ], payload, { disable_thinking: true });
      let repairContent;
      try {
        repairContent = await requestProvider(provider, repairBody, fetchImpl, timeout_ms);
      } catch (error) {
        if (error && error.code === "RESUME_REVIEW_AI_EMPTY_RESPONSE") {
          return { ok: false, error_code: "RESUME_REVIEW_AI_EMPTY_RESPONSE_AFTER_RETRY" };
        }
        if (error && error.code === "RESUME_REVIEW_AI_RESULT_INCOMPLETE") {
          return { ok: false, error_code: "RESUME_REVIEW_AI_RESULT_INCOMPLETE_AFTER_RETRY" };
        }
        throw error;
      }
      const repairValidation = Core.validateResult(repairContent, payload);
      if (!repairValidation.ok) return { ok: false, error_code: "RESUME_REVIEW_AI_REPAIR_INCOMPLETE", validation_error: repairValidation.error_code };
      return { ok: true, result: repairValidation.result, repaired: true, repair_kind: repairKind };
    } catch (error) {
      return { ok: false, error_code: error && error.code ? error.code : "RESUME_REVIEW_AI_FAILED" };
    }
  }

  return {
    REQUEST_TIMEOUT_MS,
    systemPrompt,
    userPrompt,
    resultExample,
    repairSystemPrompt,
    repairUserPrompt,
    tokenBudget,
    validateRequest,
    runResumeReview,
    _test: { normalizedPrivacyFindings, repairKindForReason, providerContent, isDeepSeekProvider, requestBody, httpErrorCode },
  };
});
