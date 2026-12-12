require("dotenv").config();

/**
 * Amazon Bedrock provider for the Assistant, via the Converse API with a Bedrock
 * API key (bearer token). No AWS SDK or SigV4 signing needed.
 *
 * Env:
 *   AWS_BEARER_TOKEN_BEDROCK  Bedrock API key (required to enable this provider)
 *   BEDROCK_REGION            default: AWS_REGION, else us-west-2
 *   BEDROCK_MODEL             model or inference-profile id
 *                             default: us.anthropic.claude-haiku-4-5-20251001-v1:0
 *   BEDROCK_MAX_TOKENS        default: 4096
 *
 * Returns the same shapes as geminiService (planWithBedrock / streamWithBedrock)
 * so provider.js can slot it in front of Gemini.
 */

const DEFAULT_MODEL = "us.anthropic.claude-haiku-4-5-20251001-v1:0";

function haveBedrockEnv() {
  const token = (process.env.AWS_BEARER_TOKEN_BEDROCK || "").trim();
  if (!token) return { ok: false, missing: ["AWS_BEARER_TOKEN_BEDROCK"] };
  return {
    ok: true,
    token,
    region: process.env.BEDROCK_REGION || process.env.AWS_REGION || "us-west-2",
    model: process.env.BEDROCK_MODEL || DEFAULT_MODEL,
    maxTokens: parseInt(process.env.BEDROCK_MAX_TOKENS, 10) || 4096,
  };
}

function bedrockUrl(env, op) {
  return `https://bedrock-runtime.${env.region}.amazonaws.com/model/${encodeURIComponent(
    env.model,
  )}/${op}`;
}

async function converse(env, prompt) {
  const res = await fetch(bedrockUrl(env, "converse"), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${env.token}`,
    },
    body: JSON.stringify({
      messages: [{ role: "user", content: [{ text: prompt }] }],
      inferenceConfig: { maxTokens: env.maxTokens, temperature: 0.3 },
    }),
  });
  const body = await res.text();
  if (!res.ok) {
    // Never echo request headers; the body is Bedrock's own error message.
    throw new Error(`Bedrock returned status ${res.status}: ${body.slice(0, 500)}`);
  }
  let json;
  try {
    json = JSON.parse(body);
  } catch (e) {
    throw new Error(`Failed to parse Bedrock response: ${e.message}`);
  }
  const text = (json.output?.message?.content || [])
    .filter((p) => typeof p.text === "string")
    .map((p) => p.text)
    .join("")
    .trim();
  if (!text) throw new Error("Bedrock returned an empty response");
  return { text, usage: json.usage, stopReason: json.stopReason };
}

/** Parse the agent's JSON plan; plain text becomes the reply. */
function parsePlanJson(rawText) {
  let trimmed = rawText.trim();
  const codeBlock = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  if (codeBlock) trimmed = codeBlock[1].trim();
  const objMatch = trimmed.match(/\{[\s\S]*\}/);
  try {
    const parsed = JSON.parse(objMatch ? objMatch[0] : trimmed);
    if (parsed && typeof parsed === "object") return parsed;
  } catch (_) {}
  return { actions: [], reply: trimmed, citations: [] };
}

function normalizePlan(plan, rawText) {
  const actions = (Array.isArray(plan.actions) ? plan.actions : [])
    .filter((a) => a && typeof a === "object" && typeof a.tool === "string" && a.tool.trim())
    .map((a) => ({ tool: a.tool, args: a.args || {} }));
  const citations = (Array.isArray(plan.citations) ? plan.citations : [])
    .filter((c) => c && typeof c.title === "string" && typeof c.url === "string")
    .map((c) => ({ title: c.title, url: c.url }));
  const reply =
    typeof plan.reply === "string" && plan.reply.trim() ? plan.reply.trim() : rawText;
  return { actions, citations, reply };
}

async function planWithBedrock(prompt) {
  const env = haveBedrockEnv();
  if (!env.ok) {
    throw new Error(`Bedrock not configured. Missing: ${env.missing.join(", ")}`);
  }
  const { text, usage, stopReason } = await converse(env, prompt);
  const { actions, citations, reply } = normalizePlan(parsePlanJson(text), text);
  return {
    actions,
    reply,
    citations,
    threadId: null,
    debug: {
      provider: "bedrock",
      model: env.model,
      region: env.region,
      response: { status: 200, stopReason, usage },
      message: text,
      fallbackApplied: false,
    },
  };
}

/**
 * The Assistant parses one JSON plan per turn, so a single Converse call is
 * returned as one token chunk followed by the plan (as the Gemini provider does).
 */
async function* streamWithBedrock(prompt) {
  const env = haveBedrockEnv();
  if (!env.ok) {
    yield { type: "error", data: `Bedrock not configured. Missing: ${env.missing.join(", ")}` };
    return;
  }
  try {
    const { text } = await converse(env, prompt);
    yield { type: "token", data: text };
    const { actions, citations, reply } = normalizePlan(parsePlanJson(text), text);
    yield { type: "plan", data: { actions, reply, citations, threadId: null } };
    yield { type: "done", data: { threadId: null } };
  } catch (error) {
    yield { type: "error", data: error.message || "Bedrock request failed" };
  }
}

module.exports = {
  haveBedrockEnv,
  planWithBedrock,
  streamWithBedrock,
  parsePlanJson,
  normalizePlan,
};
