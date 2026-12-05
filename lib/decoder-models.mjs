const MODEL_PRIMARY = '@cf/qwen/qwen3.8-27b';
const MODEL_BACKUP = 'openai/gpt-oss-20b';
const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);

export function decodeReplies(value) {
  let parsed = value;
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value); } catch { return null; }
  }
  if (!Array.isArray(parsed?.replies) || parsed.replies.length !== 3) return null;
  const replies = parsed.replies.map(r => ({
    style: typeof r?.style === 'string' ? r.style.trim().slice(0, 35) : '',
    text: typeof r?.text === 'string' ? r.text.trim().slice(0, 1000) : ''
  }));
  if (replies.some(r => !r.style || !r.text) || new Set(replies.map(r => r.text)).size !== 3) return null;
  return replies;
}

export function providersConfigured(env = process.env) {
  return /^[0-9a-f]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID || '') &&
    Boolean(env.CLOUDFLARE_AI_TOKEN?.trim());
}

async function requestModel(provider, messages, env, fetcher) {
  const primary = provider === 'cloudflare';
  const model = primary ? (env.CLOUDFLARE_AI_MODEL || MODEL_PRIMARY) : (env.GROQ_MODEL || MODEL_BACKUP);
  const destination = primary
    ? 'https://api.cloudflare.com/client/v4/accounts/' + env.CLOUDFLARE_ACCOUNT_ID + '/ai/run/' + model.split('/').map(encodeURIComponent).join('/').replace(/^%40/, '@')
    : 'https://api.groq.com/openai/v1/chat/completions';
  const token = primary ? env.CLOUDFLARE_AI_TOKEN : env.GROQ_API_KEY;
  try {
    const response = await fetcher(destination, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(11500),
      headers: {Authorization: 'Bearer ' + token.trim(), 'Content-Type': 'application/json'},
      body: JSON.stringify({
        ...(!primary ? {model} : {}), messages, temperature: 0.65,
        reasoning_effort:'low', max_completion_tokens:700,
        response_format: {type:'json_object'},
      })
    });
    const data = await response.json().catch(() => null);
    if (primary && Array.isArray(data?.errors) && data.errors.some(e => Number(e?.code) === 3036)) {
      return { status: 429 };
    }
    if (!response.ok || (primary && data?.success === false)) {
      return {status: response.ok ? 422 : response.status};
    }
    const result = primary
      ? (data?.result?.choices?.[0]?.message?.content ?? data?.result?.response ?? data?.choices?.[0]?.message?.content)
      : data?.choices?.[0]?.message?.content;
    const replies = decodeReplies(result);
    return replies ? {replies, provider} : {status:502};
  } catch (e) {
    return {status: e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 504 : 502};
  }
}

export async function suggestReplies({instruction, conversation, env = process.env, fetcher = fetch}) {
  if (!providersConfigured(env)) return {status:503, reason:'not_configured'};
  const messages = [
    {role:'system', content:instruction},
    {role:'user', content:JSON.stringify({conversation})}
  ];
  const first = await requestModel('cloudflare', messages, env, fetcher);
  if (first.replies) return first;
  if (!RETRYABLE.has(first.status) || env.DECODER_GROQ_FALLBACK !== '1' || !env.GROQ_API_KEY?.trim()) {
    return first;
  }
  return requestModel('groq', messages, env, fetcher);
}
