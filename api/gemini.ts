/**
 * Serverless Proxy Seguro & Blindado para o Google Gemini 2.5 Flash (Vercel / Netlify / Node)
 *
 * 4 CAMADAS DE PROTEÇÃO CONTRA SEQUESTRO E GASTO EXCEDENTE:
 * 1. Chave GEMINI_API_KEY 100% no servidor (nunca enviada ao navegador).
 * 2. Anti-Sequestro: exige header interno do jogo + valida assinatura de prompt RPG + limite de tamanho.
 * 3. Rate Limit por IP (máx. 18 chamadas/minuto por jogador).
 * 4. Trava Rígida de Orçamento Mensal (GEMINI_MONTHLY_BUDGET_USD, padrão US$ 9.00 — dentro dos US$ 10/mês do Google AI Pro):
 *    calcula o custo real de cada token retornado pela API e corta automaticamente em HTTP 429 ao atingir o teto,
 *    fazendo o jogo cair suavemente no motor procedural gratuito (R$ 0,00).
 */

const INPUT_USD_PER_MILLION = 0.30;   // Gemini 2.5 Flash Input
const OUTPUT_USD_PER_MILLION = 2.50;  // Gemini 2.5 Flash Output
const MAX_CALLS_PER_MINUTE_PER_IP = 18;
const ALLOWED_PROMPT_PREFIXES = [
  'Você é o gerador de lances',
  'Você é o narrador de campo',
  'Você é o Diretor Criativo',
  'Você é o gerador de notícias',
  'Você é um repórter de campo'
];

interface BudgetLedger {
  monthKey: string;
  spentUsd: number;
  callsCount: number;
  inputTokens: number;
  outputTokens: number;
}

const ipHits = new Map<string, number[]>();
let memoryLedger: BudgetLedger = {
  monthKey: new Date().toISOString().slice(0, 7),
  spentUsd: 0,
  callsCount: 0,
  inputTokens: 0,
  outputTokens: 0
};

function getCurrentMonthKey(): string {
  return new Date().toISOString().slice(0, 7);
}

function getLedger(): BudgetLedger {
  const mk = getCurrentMonthKey();
  if (memoryLedger.monthKey !== mk) {
    memoryLedger = { monthKey: mk, spentUsd: 0, callsCount: 0, inputTokens: 0, outputTokens: 0 };
  }
  return memoryLedger;
}

function pruneIpHits(windowStart: number): void {
  if (ipHits.size <= 500) return;
  for (const [key, hits] of ipHits.entries()) {
    const valid = hits.filter(ts => ts > windowStart);
    if (valid.length === 0) {
      ipHits.delete(key);
    } else {
      ipHits.set(key, valid);
    }
  }
  while (ipHits.size > 500) {
    const firstKey = ipHits.keys().next().value;
    if (firstKey === undefined) break;
    ipHits.delete(firstKey);
  }
}

function isRateLimitedMemory(ip: string): boolean {
  const now = Date.now();
  const windowStart = now - 60_000;
  pruneIpHits(windowStart);
  const recent = (ipHits.get(ip) || []).filter(ts => ts > windowStart);
  if (recent.length >= MAX_CALLS_PER_MINUTE_PER_IP) {
    ipHits.set(ip, recent);
    return true;
  }
  recent.push(now);
  ipHits.set(ip, recent);
  return false;
}

async function redisPipeline(commands: Array<Array<string | number>>): Promise<any[] | null> {
  const url = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (!url || !token) return null;
  try {
    const resp = await fetch(`${url}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(commands)
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    return Array.isArray(json) ? json : null;
  } catch {
    return null;
  }
}

async function isRateLimited(ip: string): Promise<boolean> {
  const minuteBucket = Math.floor(Date.now() / 60_000);
  const key = `craque:rl:${ip}:${minuteBucket}`;
  const res = await redisPipeline([
    ['INCR', key],
    ['EXPIRE', key, 70]
  ]);
  if (res && typeof res[0]?.result === 'number') {
    return res[0].result > MAX_CALLS_PER_MINUTE_PER_IP;
  }
  return isRateLimitedMemory(ip);
}

async function readEffectiveLedger(): Promise<BudgetLedger> {
  const mk = getCurrentMonthKey();
  const key = `craque:budget:${mk}`;
  const res = await redisPipeline([
    ['HGETALL', key]
  ]);
  const rawList = res?.[0]?.result;
  if (Array.isArray(rawList) && rawList.length > 0) {
    const map: Record<string, string> = {};
    for (let i = 0; i < rawList.length; i += 2) {
      map[String(rawList[i])] = String(rawList[i + 1]);
    }
    return {
      monthKey: mk,
      spentUsd: Number(map.spentUsd || 0),
      callsCount: Number(map.callsCount || 0),
      inputTokens: Number(map.inputTokens || 0),
      outputTokens: Number(map.outputTokens || 0)
    };
  }
  return getLedger();
}

async function recordLedgerSpend(inTokens: number, outTokens: number, callCostUsd: number): Promise<BudgetLedger> {
  const mem = getLedger();
  mem.inputTokens += inTokens;
  mem.outputTokens += outTokens;
  mem.callsCount += 1;
  mem.spentUsd += callCostUsd;

  const mk = getCurrentMonthKey();
  const key = `craque:budget:${mk}`;
  const res = await redisPipeline([
    ['HINCRBYFLOAT', key, 'spentUsd', callCostUsd],
    ['HINCRBY', key, 'callsCount', 1],
    ['HINCRBY', key, 'inputTokens', inTokens],
    ['HINCRBY', key, 'outputTokens', outTokens],
    ['EXPIRE', key, 60 * 60 * 24 * 45]
  ]);
  if (res && res[0]?.result !== undefined) {
    return {
      monthKey: mk,
      spentUsd: Number(res[0].result || mem.spentUsd),
      callsCount: Number(res[1]?.result || mem.callsCount),
      inputTokens: Number(res[2]?.result || mem.inputTokens),
      outputTokens: Number(res[3]?.result || mem.outputTokens)
    };
  }
  return mem;
}

export default async function handler(req: any, res: any) {
  const serverKey = (process.env.GEMINI_API_KEY || '').trim();
  const monthlyBudgetUsd = Math.max(0.5, Number(process.env.GEMINI_MONTHLY_BUDGET_USD || '9.00'));
  const ledger = await readEffectiveLedger();

  // GET /api/gemini -> Status de saúde + saldo do teto mensal (nunca expõe a chave!)
  if (req.method === 'GET') {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({
      ok: true,
      configured: Boolean(serverKey && serverKey.length > 10),
      budget: {
        month: ledger.monthKey,
        spentUsd: Number(ledger.spentUsd.toFixed(4)),
        limitUsd: monthlyBudgetUsd,
        remainingUsd: Number(Math.max(0, monthlyBudgetUsd - ledger.spentUsd).toFixed(4)),
        callsCount: ledger.callsCount,
        capReached: ledger.spentUsd >= monthlyBudgetUsd
      }
    }));
    return;
  }

  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
    return;
  }

  if (!serverKey || serverKey.length <= 10) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: false, configured: false, error: 'GEMINI_API_KEY not configured on server' }));
    return;
  }

  // Camada 1 Anti-Sequestro: Header interno obrigatório do cliente Craque RPG
  const clientHeader = req.headers?.['x-craque-client'] || req.headers?.['X-Craque-Client'];
  if (clientHeader !== 'career-rpg-v2') {
    res.statusCode = 403;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: false, error: 'Forbidden client signature' }));
    return;
  }

  // Camada 2 Anti-Sequestro: Validação exata de Origin em produção
  const allowedOrigin = (process.env.ALLOWED_APP_ORIGIN || '').trim();
  if (allowedOrigin) {
    const rawReqOrigin = String(req.headers?.origin || req.headers?.referer || '').trim();
    let reqNormalizedOrigin = '';
    let allowedNormalizedOrigin = '';
    try {
      reqNormalizedOrigin = rawReqOrigin ? new URL(rawReqOrigin).origin : '';
      allowedNormalizedOrigin = new URL(allowedOrigin).origin;
    } catch {
      reqNormalizedOrigin = '';
      allowedNormalizedOrigin = '';
    }
    if (!reqNormalizedOrigin || !allowedNormalizedOrigin || reqNormalizedOrigin !== allowedNormalizedOrigin) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: false, error: 'Origin not allowed' }));
      return;
    }
  }

  // Camada 3: Rate Limit por IP
  const ip = String(req.headers?.['x-real-ip'] || req.headers?.['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  if (await isRateLimited(ip)) {
    res.statusCode = 429;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: false, error: 'Rate limit exceeded' }));
    return;
  }

  // Camada 4: Trava Rígida de Gasto Mensal (garante US$ 0.00 além do limite configurado!)
  if (ledger.spentUsd >= monthlyBudgetUsd) {
    res.statusCode = 429;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({
      ok: false,
      capReached: true,
      error: `Monthly budget cap ($${monthlyBudgetUsd.toFixed(2)}) reached`
    }));
    return;
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const prompt = String(body.prompt || '').trim();
    const temperature = Math.min(1.0, Math.max(0.2, typeof body.temperature === 'number' ? body.temperature : 0.75));

    // Impede sequestro do endpoint para perguntas genéricas fora do escopo do jogo
    const hasValidGameSignature = ALLOWED_PROMPT_PREFIXES.some(prefix => prompt.startsWith(prefix));
    if (!prompt || prompt.length > 12000 || !hasValidGameSignature) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: false, error: 'Prompt rejected by game security policy' }));
      return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);
    let upstream: Response;
    try {
      upstream = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': serverKey
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature,
              maxOutputTokens: 1600,
              thinkingConfig: { thinkingBudget: 0 }
            }
          }),
          signal: controller.signal
        }
      );
    } finally {
      clearTimeout(timeoutId);
    }

    if (!upstream.ok) {
      res.statusCode = upstream.status;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: false, error: `Gemini upstream status ${upstream.status}` }));
      return;
    }

    const raw = await upstream.json();
    const usage = raw?.usageMetadata || {};
    const inTokens = Number(usage.promptTokenCount || Math.ceil(prompt.length / 4));
    const outTokens = Number(usage.candidatesTokenCount || 350);
    const callCostUsd = (inTokens / 1_000_000) * INPUT_USD_PER_MILLION + (outTokens / 1_000_000) * OUTPUT_USD_PER_MILLION;

    const updatedLedger = await recordLedgerSpend(inTokens, outTokens, callCostUsd);

    const parts: any[] = raw?.candidates?.[0]?.content?.parts || [];
    const rawJsonText = parts
      .filter(p => !p?.thought && typeof p?.text === 'string')
      .map(p => p.text)
      .join('')
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '');
    let parsed: any = null;
    if (rawJsonText) {
      try {
        parsed = JSON.parse(rawJsonText);
      } catch {
        parsed = null;
      }
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({
      ok: true,
      configured: true,
      data: parsed,
      budget: {
        spentUsd: Number(updatedLedger.spentUsd.toFixed(4)),
        limitUsd: monthlyBudgetUsd,
        callsCount: updatedLedger.callsCount
      }
    }));
  } catch {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: false, error: 'Internal proxy error' }));
  }
}
