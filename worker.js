// CS Marketing by skayfall v2.10.0 — period report analytics and Metrika counter diagnostics
const APP_VERSION = "2.10.2";
const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const SESSION_COOKIE = 'cs_marketing_session';
const SESSION_TTL_SECONDS = 60 * 60 * 4;
const AUTH_HEADER_PREFIX = 'Bearer ';
const DEFAULT_SOCIAL_URLS = {
  vk: 'https://vk.ru/centr_santechniki',
  telegram: 'https://t.me/CS_trade_official',
  max: 'https://max.ru/id7724208038_biz',
  dzen: 'https://dzen.ru/centr_santehniki'
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) return await handleApi(request, env, ctx, url);
      const asset = await env.ASSETS.fetch(request);
      // Application shell and scripts must not stick in the browser cache after a deploy.
      if (['/', '/index.html', '/app.js', '/retail.js', '/styles.css', '/manifest.webmanifest'].includes(url.pathname)) {
        const headers = new Headers(asset.headers);
        headers.set('cache-control', 'no-store, max-age=0, must-revalidate');
        return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
      }
      return asset;
    } catch (err) {
      return json({ error: err?.message || 'Internal error' }, 500);
    }
  },
  async scheduled(event, env, ctx) {
    // One source per cron invocation: Free Workers count all outbound API calls.
    // 2-hour rotation covers connected sources about once per day without a shared budget.
    const sources = [
      ['metrika', Boolean(env.YANDEX_TOKEN && (env.METRIKA_COUNTER_ID || env.SITE_URL))],
      ['webmaster', Boolean(env.YANDEX_TOKEN && (env.WEBMASTER_HOST_ID || env.SITE_URL))],
      ['searchconsole', hasGoogleSearchConsoleCredentials(env)],
      ['ybusiness', Boolean(env.YANDEX_TOKEN)],
      ['direct', Boolean(env.YANDEX_TOKEN)],
      ['vkads', Boolean(env.VK_ADS_TOKEN || (env.VK_ADS_CLIENT_ID && env.VK_ADS_CLIENT_SECRET))],
      ['vksocial', true], ['telegram', true], ['maxsocial', true], ['dzen', true],
      ['unisender', Boolean(env.UNISENDER_API_KEY)]
    ].filter(x => x[1]).map(x => x[0]);
    if (!sources.length) return;
    const slot = Math.floor((Number(event.scheduledTime) || Date.now()) / 7200000);
    const source = sources[slot % sources.length];
    ctx.waitUntil((async () => {
      try { await syncSource(source, env); }
      catch (err) {
        const message = String(err?.message || err || 'Ошибка расписания').slice(0,700);
        await logSync(env, source, 'error', message).catch(() => {});
        console.error('Scheduled sync', source, message);
      }
    })());
  }
};

async function handleApi(request, env, ctx, url) {
  if (request.method === 'POST' && url.pathname === '/api/auth/login') return login(request, env, url);
  if (request.method === 'GET' && url.pathname === '/api/version') return json({ version: APP_VERSION });
  if (request.method === 'GET' && url.pathname === '/api/auth/session') return sessionStatus(request, env);
  if (request.method === 'POST' && url.pathname === '/api/auth/logout') return logout(url);

  const session = await verifySession(request, env);
  if (!session) return json({ error: 'Требуется авторизация' }, 401);

  await ensureExtendedSchema(env);

  if (request.method === 'GET' && url.pathname === '/api/status') return status(env);
  if (request.method === 'GET' && url.pathname === '/api/webmaster/search-diagnostics') return webmasterSearchDiagnostics(env);
  if (request.method === 'GET' && url.pathname === '/api/metrika/counters') return listMetrikaCounters(env);
  if (request.method === 'GET' && url.pathname === '/api/metrika/conversions-diagnostics') return metrikaConversionsDiagnostics(env,url);
  if (request.method === 'GET' && url.pathname === '/api/retail/traffic') return retailTrafficAnalytics(url, env);
  if (request.method === 'GET' && url.pathname === '/api/retail/reports') return retailPeriodAnalytics(url, env);
  if (request.method === 'POST' && url.pathname === '/api/retail/reports/import/start') return retailPeriodStart(request, env);
  if (request.method === 'POST' && url.pathname === '/api/retail/reports/import/chunk') return retailPeriodChunk(request, env);
  if (request.method === 'POST' && url.pathname === '/api/retail/reports/import/finish') return retailPeriodFinish(request, env);
  if (request.method === 'DELETE' && /^\/api\/retail\/reports\/import\/[0-9a-f-]{36}$/.test(url.pathname)) return retailPeriodDelete(url, env);
  if (request.method === 'GET' && url.pathname === '/api/retail') return retailAnalytics(url, env);
  if (request.method === 'POST' && url.pathname === '/api/retail/import/start') return retailImportStart(request, env);
  if (request.method === 'POST' && url.pathname === '/api/retail/import/chunk') return retailImportChunk(request, env);
  if (request.method === 'POST' && url.pathname === '/api/retail/import/finish') return retailImportFinish(request, env);
  if (request.method === 'DELETE' && /^\/api\/retail\/import\/[0-9a-f-]{36}$/.test(url.pathname)) return retailImportDelete(url, env);
  if (request.method === 'GET' && url.pathname === '/api/dashboard') return dashboard(env);
  if (request.method === 'GET' && url.pathname === '/api/range') return rangeAnalytics(url, env);
  if (request.method === 'GET' && url.pathname === '/api/workspace') return workspaceData(env);
  if (request.method === 'GET' && url.pathname === '/api/settings') return appSettingsGet(env);
  if (request.method === 'GET' && url.pathname === '/api/ybusiness/candidates') return ybusinessCandidatesResponse(env);
  if (request.method === 'POST' && url.pathname === '/api/settings') return appSettingsSave(request, env);
  if (request.method === 'POST' && url.pathname === '/api/workspace/upsert') return workspaceUpsert(request, env);
  if (request.method === 'DELETE' && url.pathname.startsWith('/api/workspace/item/')) return workspaceDelete(url, env);
  if (request.method === 'POST' && url.pathname === '/api/sync/all') return json({ error:'Массовый серверный запуск отключён, чтобы не превышать лимиты Cloudflare. Используйте обновление источников через интерфейс.' }, 409);
  if (request.method === 'POST' && url.pathname === '/api/import') return importRows(request, env);
  const m = url.pathname.match(/^\/api\/sync\/(metrika|webmaster|searchconsole|ybusiness|direct|vkads|vksocial|telegram|maxsocial|dzen|unisender)$/);
  if (request.method === 'POST' && m) {
    try {
      const result = await syncSource(m[1], env);
      const record = await env.DB.prepare('SELECT status,message FROM sync_log WHERE source=?').bind(m[1]).first().catch(() => null);
      return json({ ...result, syncStatus: record?.status || 'ok', syncMessage: record?.message || result?.message || null }, 200);
    } catch (err) {
      await logSync(env, m[1], 'error', err?.message || 'Ошибка синхронизации').catch(() => {});
      return json({ error: err?.message || 'Ошибка синхронизации' }, 500);
    }
  }
  return json({ error: 'Not found' }, 404);
}

function json(value, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(value), { status, headers: { ...JSON_HEADERS, ...extraHeaders } });
}

/* -------------------- AUTH -------------------- */

async function login(request, env, url) {
  if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) {
    return json({ error: 'Авторизация на сервере ещё не настроена. Добавьте ADMIN_PASSWORD и SESSION_SECRET в Cloudflare Secrets.' }, 503);
  }
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Некорректный запрос' }, 400); }
  const expectedUser = String(env.ADMIN_USERNAME || 'admin');
  const username = String(body?.username || '').trim();
  const password = String(body?.password || '');
  const userOk = await secureTextEqual(username, expectedUser);
  const passOk = await secureTextEqual(password, String(env.ADMIN_PASSWORD));
  if (!userOk || !passOk) return json({ error: 'Неверный логин или пароль' }, 401);

  const expires = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const token = await createSessionToken(expectedUser, expires, env.SESSION_SECRET);
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  const cookie = `${SESSION_COOKIE}=${token}; HttpOnly${secure}; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_SECONDS}`;
  return json({ authenticated: true, user: expectedUser, token }, 200, { 'set-cookie': cookie });
}

async function sessionStatus(request, env) {
  const result = await verifySessionDetailed(request, env);
  if (!result.ok) return json({ authenticated: false, reason: result.reason }, 401);
  return json({ authenticated: true, user: result.user, expires: result.exp });
}

function logout(url) {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return json({ authenticated: false }, 200, { 'set-cookie': `${SESSION_COOKIE}=; HttpOnly${secure}; SameSite=Lax; Path=/; Max-Age=0` });
}

async function verifySession(request, env) {
  const result = await verifySessionDetailed(request, env);
  return result.ok ? { user: result.user, exp: result.exp } : null;
}

async function verifySessionDetailed(request, env) {
  if (!env.SESSION_SECRET) return { ok: false, reason: 'SESSION_SECRET отсутствует' };
  const cookieToken = readCookie(request.headers.get('cookie') || '', SESSION_COOKIE);
  const auth = request.headers.get('authorization') || '';
  const bearerToken = auth.startsWith(AUTH_HEADER_PREFIX) ? auth.slice(AUTH_HEADER_PREFIX.length).trim() : '';
  const token = bearerToken || cookieToken;
  if (!token) return { ok: false, reason: 'Сессионный токен не передан' };

  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'Неверный формат сессии' };
  const [userEncoded, expRaw, signature] = parts;
  let user;
  try { user = decodeURIComponent(userEncoded); } catch { return { ok: false, reason: 'Не удалось прочитать пользователя' }; }
  const exp = Number(expRaw);
  if (!Number.isFinite(exp)) return { ok: false, reason: 'Неверный срок сессии' };
  if (exp < Math.floor(Date.now() / 1000)) return { ok: false, reason: 'Сессия истекла' };

  const expectedUser = String(env.ADMIN_USERNAME || 'admin');
  if (!(await secureTextEqual(user, expectedUser))) return { ok: false, reason: 'Пользователь сессии не совпадает' };
  const expectedSignature = await sessionSignature(user, exp, env.SESSION_SECRET);
  if (!(await secureTextEqual(signature, expectedSignature))) return { ok: false, reason: 'Подпись сессии не прошла проверку' };
  return { ok: true, user, exp };
}

async function createSessionToken(user, exp, secret) {
  const signature = await sessionSignature(user, exp, secret);
  return `${encodeURIComponent(user)}.${exp}.${signature}`;
}
async function sessionSignature(user, exp, secret) { return sha256Hex(`${String(user)}|${String(exp)}|${String(secret)}`); }
async function sha256Hex(value) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(value))));
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}
async function secureTextEqual(a, b) {
  const encoder = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(String(a))),
    crypto.subtle.digest('SHA-256', encoder.encode(String(b)))
  ]);
  const aa = new Uint8Array(ha), bb = new Uint8Array(hb);
  let diff = aa.length ^ bb.length;
  for (let i = 0; i < Math.max(aa.length, bb.length); i++) diff |= (aa[i] || 0) ^ (bb[i] || 0);
  return diff === 0;
}
function readCookie(header, name) {
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return null;
}

/* -------------------- SCHEMA -------------------- */

async function ensureExtendedSchema(env) {
  // Cloudflare request-scoped I/O promises must never be reused across requests.
  // Check the persisted schema instead of caching a promise in module scope.
  const latestSchema = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='retail_period_items'"
  ).first().catch(() => null);
  if (latestSchema) return;
  const creates = [
      `CREATE TABLE IF NOT EXISTS daily_site_metrics (date TEXT PRIMARY KEY, visits INTEGER DEFAULT 0, users INTEGER DEFAULT 0, pageviews INTEGER DEFAULT 0, bounce_rate REAL DEFAULT 0, depth REAL DEFAULT 0, duration REAL DEFAULT 0, conversions REAL DEFAULT 0, new_visitors REAL DEFAULT 0, email_clicks REAL DEFAULT 0, form_submits REAL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS site_period_summary (period_days INTEGER PRIMARY KEY, visits REAL DEFAULT 0, users REAL DEFAULT 0, pageviews REAL DEFAULT 0, bounce_rate REAL DEFAULT 0, depth REAL DEFAULT 0, duration REAL DEFAULT 0, new_visitors REAL DEFAULT 0, conversions REAL DEFAULT 0, email_clicks REAL DEFAULT 0, form_submits REAL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS traffic_sources (period_key TEXT NOT NULL, name TEXT NOT NULL, visits INTEGER DEFAULT 0, users INTEGER DEFAULT 0, bounce REAL DEFAULT 0, conversions REAL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(period_key,name))`,
      `CREATE TABLE IF NOT EXISTS landing_pages (period_key TEXT NOT NULL, page TEXT NOT NULL, title TEXT, visits INTEGER DEFAULT 0, users INTEGER DEFAULT 0, bounce REAL DEFAULT 0, depth REAL DEFAULT 0, duration REAL DEFAULT 0, conversions REAL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(period_key,page))`,
      `CREATE TABLE IF NOT EXISTS seo_queries (query TEXT PRIMARY KEY, shows REAL DEFAULT 0, clicks REAL DEFAULT 0, ctr REAL DEFAULT 0, position REAL DEFAULT 0, delta REAL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS gsc_daily (date TEXT PRIMARY KEY, clicks REAL DEFAULT 0, impressions REAL DEFAULT 0, ctr REAL DEFAULT 0, position REAL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS gsc_queries (query TEXT PRIMARY KEY, clicks REAL DEFAULT 0, impressions REAL DEFAULT 0, ctr REAL DEFAULT 0, position REAL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS gsc_pages (page TEXT PRIMARY KEY, clicks REAL DEFAULT 0, impressions REAL DEFAULT 0, ctr REAL DEFAULT 0, position REAL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS gsc_devices (device TEXT PRIMARY KEY, clicks REAL DEFAULT 0, impressions REAL DEFAULT 0, ctr REAL DEFAULT 0, position REAL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS sync_log (source TEXT PRIMARY KEY, last_sync TEXT, status TEXT, message TEXT)`,
      `CREATE TABLE IF NOT EXISTS resolved_integrations (source TEXT PRIMARY KEY, external_id TEXT, label TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS search_engines (period_key TEXT NOT NULL, name TEXT NOT NULL, visits REAL DEFAULT 0, users REAL DEFAULT 0, PRIMARY KEY(period_key,name))`,
      `CREATE TABLE IF NOT EXISTS device_stats (period_key TEXT NOT NULL, name TEXT NOT NULL, visits REAL DEFAULT 0, users REAL DEFAULT 0, PRIMARY KEY(period_key,name))`,
      `CREATE TABLE IF NOT EXISTS region_stats (period_key TEXT NOT NULL, name TEXT NOT NULL, visits REAL DEFAULT 0, users REAL DEFAULT 0, PRIMARY KEY(period_key,name))`,
      `CREATE TABLE IF NOT EXISTS metrika_goals (period_key TEXT NOT NULL, goal_id TEXT NOT NULL, name TEXT NOT NULL, type TEXT, category TEXT, reaches REAL DEFAULT 0, visits REAL DEFAULT 0, conversion_rate REAL DEFAULT 0, PRIMARY KEY(period_key,goal_id))`,
      `CREATE TABLE IF NOT EXISTS seo_summary (id INTEGER PRIMARY KEY CHECK(id=1), sqi REAL DEFAULT 0, excluded_pages REAL DEFAULT 0, searchable_pages REAL DEFAULT 0, fatal REAL DEFAULT 0, critical REAL DEFAULT 0, possible REAL DEFAULT 0, recommendation REAL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS seo_index_history (date TEXT PRIMARY KEY, pages_in_search REAL DEFAULT 0)`,
      `CREATE TABLE IF NOT EXISTS seo_problems (code TEXT PRIMARY KEY, severity TEXT, state TEXT, last_update TEXT)`,
      `CREATE TABLE IF NOT EXISTS ad_campaign_meta (channel TEXT NOT NULL, campaign_id TEXT NOT NULL, name TEXT NOT NULL, status TEXT, native_state TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(channel,campaign_id))`,
      `CREATE TABLE IF NOT EXISTS ad_campaign_daily (channel TEXT NOT NULL, campaign_id TEXT NOT NULL, name TEXT NOT NULL, date TEXT NOT NULL, impressions REAL DEFAULT 0, clicks REAL DEFAULT 0, spend REAL DEFAULT 0, conversions REAL DEFAULT 0, PRIMARY KEY(channel,campaign_id,date))`,
      `CREATE TABLE IF NOT EXISTS social_posts (channel TEXT NOT NULL, title TEXT NOT NULL, date TEXT NOT NULL, reach REAL DEFAULT 0, views REAL DEFAULT 0, reactions REAL DEFAULT 0, comments REAL DEFAULT 0, shares REAL DEFAULT 0, clicks REAL DEFAULT 0, followers REAL DEFAULT 0, followers_delta REAL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(channel,title,date))`,
      `CREATE TABLE IF NOT EXISTS social_channel_daily (channel TEXT NOT NULL, date TEXT NOT NULL, views REAL DEFAULT 0, visitors REAL DEFAULT 0, reach REAL DEFAULT 0, subscribers_reach REAL DEFAULT 0, subscribed REAL DEFAULT 0, unsubscribed REAL DEFAULT 0, likes REAL DEFAULT 0, comments REAL DEFAULT 0, shares REAL DEFAULT 0, PRIMARY KEY(channel,date))`,
      `CREATE TABLE IF NOT EXISTS email_campaigns (id TEXT PRIMARY KEY, name TEXT NOT NULL, date TEXT, status TEXT, sent REAL DEFAULT 0, delivered REAL DEFAULT 0, opened REAL DEFAULT 0, opened_all REAL DEFAULT 0, clicked REAL DEFAULT 0, clicked_all REAL DEFAULT 0, unsub REAL DEFAULT 0, spam REAL DEFAULT 0, errors REAL DEFAULT 0, report_url TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS email_links (campaign_id TEXT NOT NULL, url TEXT NOT NULL, clicks REAL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(campaign_id,url))`,
      `CREATE TABLE IF NOT EXISTS utm_stats (period_key TEXT NOT NULL, source TEXT NOT NULL, medium TEXT NOT NULL, campaign TEXT NOT NULL, visits REAL DEFAULT 0, users REAL DEFAULT 0, bounce REAL DEFAULT 0, depth REAL DEFAULT 0, duration REAL DEFAULT 0, conversions REAL DEFAULT 0, PRIMARY KEY(period_key,source,medium,campaign))`,
      `CREATE TABLE IF NOT EXISTS search_phrases (period_key TEXT NOT NULL, engine TEXT NOT NULL, phrase TEXT NOT NULL, visits REAL DEFAULT 0, users REAL DEFAULT 0, bounce REAL DEFAULT 0, depth REAL DEFAULT 0, duration REAL DEFAULT 0, PRIMARY KEY(period_key,engine,phrase))`,
      `CREATE TABLE IF NOT EXISTS yandex_business_daily (date TEXT PRIMARY KEY, profile_views REAL DEFAULT 0, target_clients REAL DEFAULT 0, target_actions REAL DEFAULT 0, routes REAL DEFAULT 0, calls REAL DEFAULT 0, website_clicks REAL DEFAULT 0, direct_visits REAL DEFAULT 0, discovery_visits REAL DEFAULT 0, photo_views REAL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS yandex_business_queries (query TEXT NOT NULL, service TEXT NOT NULL DEFAULT '', visits REAL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(query,service))`,
      `CREATE TABLE IF NOT EXISTS workspace_items (id TEXT PRIMARY KEY, kind TEXT NOT NULL, parent_id TEXT, status TEXT, title TEXT NOT NULL, body TEXT, priority TEXT DEFAULT 'medium', due_date TEXT, checked INTEGER DEFAULT 0, pinned INTEGER DEFAULT 0, sort_order INTEGER DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS integration_cache (cache_key TEXT PRIMARY KEY, value_json TEXT NOT NULL, expires_at INTEGER DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS app_settings (setting_key TEXT PRIMARY KEY, setting_value TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS retail_imports (id TEXT PRIMARY KEY, file_hash TEXT NOT NULL UNIQUE, filename TEXT NOT NULL, sheet TEXT, declared_rows INTEGER NOT NULL, row_count INTEGER DEFAULT 0, date_from TEXT, date_to TEXT, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, completed_at TEXT)`,
      `CREATE TABLE IF NOT EXISTS retail_sales (import_id TEXT NOT NULL, row_index INTEGER NOT NULL, sale_date TEXT NOT NULL, sku TEXT, product_name TEXT NOT NULL, order_id TEXT, quantity REAL DEFAULT 0, revenue REAL DEFAULT 0, commission REAL DEFAULT 0, logistics REAL DEFAULT 0, cost REAL DEFAULT 0, operation TEXT, PRIMARY KEY(import_id,row_index), FOREIGN KEY(import_id) REFERENCES retail_imports(id))`,
      `CREATE INDEX IF NOT EXISTS idx_retail_sales_date ON retail_sales(sale_date)`,
      `CREATE INDEX IF NOT EXISTS idx_retail_sales_sku ON retail_sales(sku)`,
      `CREATE TABLE IF NOT EXISTS retail_period_imports (id TEXT PRIMARY KEY, file_hash TEXT NOT NULL UNIQUE, filename TEXT NOT NULL, sheet TEXT, period_from TEXT NOT NULL, period_to TEXT NOT NULL, report_date TEXT, declared_rows INTEGER NOT NULL, row_count INTEGER DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, completed_at TEXT)`,
      `CREATE INDEX IF NOT EXISTS idx_retail_period_dates ON retail_period_imports(period_from,period_to,status)`,
      `CREATE TABLE IF NOT EXISTS retail_period_items (import_id TEXT NOT NULL, row_index INTEGER NOT NULL, brand TEXT, sku TEXT, product_name TEXT NOT NULL, revenue REAL NOT NULL DEFAULT 0, quantity REAL NOT NULL DEFAULT 0, margin_pct REAL, PRIMARY KEY(import_id,row_index), FOREIGN KEY(import_id) REFERENCES retail_period_imports(id))`,
      `CREATE INDEX IF NOT EXISTS idx_retail_period_items_sku ON retail_period_items(sku)`
    ];
    for (const sql of creates) await env.DB.prepare(sql).run();
    const alters = [
      `ALTER TABLE daily_site_metrics ADD COLUMN new_visitors REAL DEFAULT 0`,
      `ALTER TABLE daily_site_metrics ADD COLUMN email_clicks REAL DEFAULT 0`,
      `ALTER TABLE daily_site_metrics ADD COLUMN form_submits REAL DEFAULT 0`,
      `ALTER TABLE traffic_sources ADD COLUMN users INTEGER DEFAULT 0`,
      `ALTER TABLE traffic_sources ADD COLUMN bounce REAL DEFAULT 0`,
      `ALTER TABLE landing_pages ADD COLUMN users INTEGER DEFAULT 0`,
      `ALTER TABLE landing_pages ADD COLUMN duration REAL DEFAULT 0`,
      `ALTER TABLE seo_queries ADD COLUMN click_position REAL DEFAULT 0`,
      `ALTER TABLE ad_campaign_daily ADD COLUMN bounce_rate REAL DEFAULT 0`,
      `ALTER TABLE ad_campaign_daily ADD COLUMN avg_pageviews REAL DEFAULT 0`,
      `ALTER TABLE email_campaigns ADD COLUMN opened_all REAL DEFAULT 0`,
      `ALTER TABLE email_campaigns ADD COLUMN clicked_all REAL DEFAULT 0`,
      `ALTER TABLE social_posts ADD COLUMN post_id TEXT`,
      `ALTER TABLE social_posts ADD COLUMN post_url TEXT`,
      `ALTER TABLE social_posts ADD COLUMN media_type TEXT`,
      `ALTER TABLE social_posts ADD COLUMN text_length REAL DEFAULT 0`
    ];
    for (const sql of alters) await env.DB.prepare(sql).run().catch(() => {});
}

/* -------------------- API DATA -------------------- */

async function status(env) {
  const [logs, resolvedRows] = await Promise.all([
    env.DB.prepare('SELECT source,last_sync,status,message FROM sync_log').all().catch(() => ({ results: [] })),
    env.DB.prepare('SELECT source,external_id,label,updated_at FROM resolved_integrations').all().catch(() => ({ results: [] }))
  ]);
  const map = Object.fromEntries((logs.results || []).map(x => [x.source, x]));
  const resolved = Object.fromEntries((resolvedRows.results || []).map(x => [x.source, x]));
  const item = (source, configured, missing, mode = 'api', extra = {}) => ({
    connected: Boolean(configured),
    configured: Boolean(configured),
    missing,
    mode,
    lastSync: map[source]?.last_sync || null,
    status: map[source]?.status || null,
    message: map[source]?.message || null,
    resolvedId: resolved[source]?.external_id || null,
    resolvedLabel: resolved[source]?.label || null,
    ...extra
  });

  const yandexBase = Boolean(env.YANDEX_TOKEN);
  const metrikaTarget = Boolean(env.METRIKA_COUNTER_ID || env.SITE_URL);
  const webmasterTarget = Boolean(env.WEBMASTER_HOST_ID || env.SITE_URL);
  const vkAdsReady = Boolean(env.VK_ADS_TOKEN || (env.VK_ADS_CLIENT_ID && env.VK_ADS_CLIENT_SECRET));
  const vkAdsPartial = Boolean(env.VK_ADS_CLIENT_SECRET && !env.VK_ADS_CLIENT_ID && !env.VK_ADS_TOKEN);
  const vkSocialReady = true; // публичный URL задан по умолчанию; API-токены лишь расширяют статистику
  const telegramReady = true;
  const maxReady = true;
  const dzenReady = true;
  const googleReady = Boolean(env.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_JSON || (env.GOOGLE_SEARCH_CONSOLE_EMAIL && env.GOOGLE_SEARCH_CONSOLE_PRIVATE_KEY));

  const integrations = {
    metrika: item('metrika', yandexBase && metrikaTarget,
      [!env.YANDEX_TOKEN && 'YANDEX_TOKEN', !metrikaTarget && 'SITE_URL или METRIKA_COUNTER_ID'].filter(Boolean)),
    webmaster: item('webmaster', yandexBase && webmasterTarget,
      [!env.YANDEX_TOKEN && 'YANDEX_TOKEN', !webmasterTarget && 'SITE_URL или WEBMASTER_HOST_ID'].filter(Boolean)),
    searchconsole: item('searchconsole', googleReady,
      [!googleReady && 'GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_JSON или EMAIL + PRIVATE_KEY'].filter(Boolean), 'api',
      { note: googleReady ? 'Google Search Console: клики, показы, CTR, позиции, запросы, страницы и устройства. Свойство определяется автоматически по SITE_URL либо через GOOGLE_SEARCH_CONSOLE_PROPERTY.' : 'Интеграция уже встроена и начнёт работать после выдачи сервисному аккаунту доступа к ресурсу Search Console.' }),
    direct: item('direct', yandexBase,
      [!env.YANDEX_TOKEN && 'YANDEX_TOKEN'].filter(Boolean), 'api',
      { note: yandexBase ? 'Используется тот же YANDEX_TOKEN. Если Direct API ещё не одобрен, приложение автоматически берёт кампании, клики и расходы из отчёта «Директ, расходы» Яндекс Метрики.' : null }),
    vkads: item('vkads', vkAdsReady,
      [
        !env.VK_ADS_TOKEN && !env.VK_ADS_CLIENT_ID && 'VK_ADS_CLIENT_ID',
        !env.VK_ADS_TOKEN && !env.VK_ADS_CLIENT_SECRET && 'VK_ADS_CLIENT_SECRET'
      ].filter(Boolean), 'api',
      { partial: vkAdsPartial, note: vkAdsPartial ? 'VK_ADS_CLIENT_SECRET уже есть; нужен только VK_ADS_CLIENT_ID как обычная Variable.' : null }),
    vksocial: item('vksocial', vkSocialReady, [], (env.VK_SERVICE_TOKEN || env.VK_CLIENT_TOKEN || env.VK_USER_TOKEN || (env.VK_APP_ID && env.VK_APP_SECRET)) ? 'api+public' : 'public-web',
      { note: (env.VK_SERVICE_TOKEN || env.VK_CLIENT_TOKEN || env.VK_USER_TOKEN || (env.VK_APP_ID && env.VK_APP_SECRET)) ? 'Посты читаются отдельным read-токеном VK через wall.get. VK_COMMUNITY_TOKEN используется только для методов, где разрешена group authorization.' : `Публичная страница ${env.VK_COMMUNITY_URL || DEFAULT_SOCIAL_URLS.vk} часто не отдаёт стену серверным запросам. Для надёжной ленты добавьте VK_SERVICE_TOKEN (или VK_CLIENT_TOKEN / VK_USER_TOKEN).` }),
    telegram: item('telegram', telegramReady, [], 'public-web',
      { note: `Посты и просмотры проверяются по публичной web-ленте ${env.TELEGRAM_CHANNEL_URL || DEFAULT_SOCIAL_URLS.telegram}.` }),
    maxsocial: item('maxsocial', maxReady, [], env.MAX_BOT_TOKEN && env.MAX_CHANNEL_ID ? 'api' : 'public-web',
      { note: env.MAX_BOT_TOKEN && env.MAX_CHANNEL_ID ? 'Посты читаются через официальный MAX Bot API.' : `Публичная страница ${env.MAX_CHANNEL_URL || DEFAULT_SOCIAL_URLS.max} отдаёт браузеру динамический интерфейс, но обычно не отдаёт серверу историю постов. Для надёжной ленты нужен MAX_BOT_TOKEN + MAX_CHANNEL_ID и бот-администратор канала.` }),
    dzen: item('dzen', dzenReady, [], 'public-web',
      { note: `Публикации проверяются по публичной странице ${env.DZEN_CHANNEL_URL || DEFAULT_SOCIAL_URLS.dzen}. Сохраняются только метрики, которые Дзен реально отдаёт в публичной странице.` }),
    ybusiness: item('ybusiness', yandexBase, [!env.YANDEX_TOKEN && 'YANDEX_TOKEN'].filter(Boolean), 'metrika-business',
      { note: yandexBase ? 'Автоматически ищется специальный счётчик Яндекс Бизнеса в Метрике и его системные цели: звонки, маршруты, призывы к действию и просмотры контента.' : null }),
    unisender: item('unisender', Boolean(env.UNISENDER_API_KEY),
      [!env.UNISENDER_API_KEY && 'UNISENDER_API_KEY'].filter(Boolean))
  };

  const runtime = {
    ADMIN_PASSWORD: Boolean(env.ADMIN_PASSWORD),
    ADMIN_USERNAME: Boolean(env.ADMIN_USERNAME),
    SESSION_SECRET: Boolean(env.SESSION_SECRET),
    SITE_URL: Boolean(env.SITE_URL),
    YANDEX_TOKEN: Boolean(env.YANDEX_TOKEN),
    GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_JSON: Boolean(env.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_JSON),
    GOOGLE_SEARCH_CONSOLE_EMAIL: Boolean(env.GOOGLE_SEARCH_CONSOLE_EMAIL),
    GOOGLE_SEARCH_CONSOLE_PRIVATE_KEY: Boolean(env.GOOGLE_SEARCH_CONSOLE_PRIVATE_KEY),
    GOOGLE_SEARCH_CONSOLE_PROPERTY: Boolean(env.GOOGLE_SEARCH_CONSOLE_PROPERTY),
    UNISENDER_API_KEY: Boolean(env.UNISENDER_API_KEY),
    VK_ADS_CLIENT_ID: Boolean(env.VK_ADS_CLIENT_ID),
    VK_ADS_CLIENT_SECRET: Boolean(env.VK_ADS_CLIENT_SECRET),
    VK_ADS_TOKEN: Boolean(env.VK_ADS_TOKEN),
    VK_COMMUNITY_TOKEN: Boolean(env.VK_COMMUNITY_TOKEN),
    VK_SERVICE_TOKEN: Boolean(env.VK_SERVICE_TOKEN),
    VK_CLIENT_TOKEN: Boolean(env.VK_CLIENT_TOKEN),
    VK_APP_ID: Boolean(env.VK_APP_ID),
    VK_APP_SECRET: Boolean(env.VK_APP_SECRET),
    VK_USER_TOKEN: Boolean(env.VK_USER_TOKEN),
    VK_COMMUNITY_URL: Boolean(env.VK_COMMUNITY_URL),
    VK_GROUP_ID: Boolean(env.VK_GROUP_ID),
    TELEGRAM_CHANNEL_URL: Boolean(env.TELEGRAM_CHANNEL_URL),
    TELEGRAM_CHANNEL_USERNAME: Boolean(env.TELEGRAM_CHANNEL_USERNAME),
    MAX_BOT_TOKEN: Boolean(env.MAX_BOT_TOKEN),
    MAX_CHANNEL_ID: Boolean(env.MAX_CHANNEL_ID),
    METRIKA_COUNTER_ID: Boolean(env.METRIKA_COUNTER_ID),
    METRIKA_RETAIL_COUNTER_IDS: Boolean(env.METRIKA_RETAIL_COUNTER_IDS),
    WEBMASTER_HOST_ID: Boolean(env.WEBMASTER_HOST_ID),
    MAX_CHANNEL_URL: Boolean(env.MAX_CHANNEL_URL),
    DZEN_CHANNEL_URL: Boolean(env.DZEN_CHANNEL_URL)
  };

  return json({
    mode: Object.values(integrations).some(x => x.connected) ? 'live' : 'empty',
    integrations,
    runtime,
    siteUrl: env.SITE_URL || null,
    metrikaCounterId: env.METRIKA_COUNTER_ID || resolved.metrika?.external_id || null,
    metrikaRetailCounterIds: String(env.METRIKA_RETAIL_COUNTER_IDS || '').split(',').map(s=>s.trim()).filter(Boolean),
    webmasterHostId: env.WEBMASTER_HOST_ID || resolved.webmaster?.external_id || null,
    vkGroupId: env.VK_GROUP_ID || resolved.vksocial?.external_id || null
  });
}

async function dashboard(env) {
  const q = async (sql) => (await env.DB.prepare(sql).all()).results || [];
  const [site, sitePeriodRows, sources, pages, searchEngines, searchPhrases, utm, devices, regions, goals, seo, seoSummaryRows, seoIndex, seoProblems, gscDaily, gscQueries, gscPages, gscDevices, adsMeta, adsDaily, social, socialDaily, email, emailLinks, businessDaily, businessQueries, workspace, syncLog, resolvedRows, settingsRows] = await Promise.all([
    q(`SELECT date,visits,users,pageviews,bounce_rate AS bounceRate,depth,duration,conversions,new_visitors AS newVisitors,email_clicks AS emailClicks,form_submits AS formSubmits FROM daily_site_metrics ORDER BY date`),
    q(`SELECT period_days AS periodDays,visits,users,pageviews,bounce_rate AS bounceRate,depth,duration,new_visitors AS newVisitors,conversions,email_clicks AS emailClicks,form_submits AS formSubmits FROM site_period_summary ORDER BY period_days`),
    q(`SELECT name,visits,users,bounce,conversions FROM traffic_sources WHERE period_key=(SELECT MAX(period_key) FROM traffic_sources) ORDER BY visits DESC`),
    q(`SELECT page,title,visits,users,bounce,depth,duration,conversions FROM landing_pages WHERE period_key=(SELECT MAX(period_key) FROM landing_pages) ORDER BY visits DESC LIMIT 1000`),
    q(`SELECT name,visits,users FROM search_engines WHERE period_key=(SELECT MAX(period_key) FROM search_engines) ORDER BY visits DESC`),
    q(`SELECT engine,phrase,visits,users,bounce,depth,duration FROM search_phrases WHERE period_key=(SELECT MAX(period_key) FROM search_phrases) ORDER BY visits DESC LIMIT 200`),
    q(`SELECT source,medium,campaign,visits,users,bounce,depth,duration,conversions FROM utm_stats WHERE period_key=(SELECT MAX(period_key) FROM utm_stats) ORDER BY visits DESC LIMIT 300`),
    q(`SELECT name,visits,users FROM device_stats WHERE period_key=(SELECT MAX(period_key) FROM device_stats) ORDER BY visits DESC`),
    q(`SELECT name,visits,users FROM region_stats WHERE period_key=(SELECT MAX(period_key) FROM region_stats) ORDER BY visits DESC LIMIT 50`),
    q(`SELECT goal_id AS goalId,name,type,category,reaches,visits,conversion_rate AS conversionRate FROM metrika_goals WHERE period_key=(SELECT MAX(period_key) FROM metrika_goals) ORDER BY reaches DESC`),
    q(`SELECT query,shows,clicks,ctr,position,click_position AS clickPosition,delta FROM seo_queries ORDER BY shows DESC LIMIT 1000`),
    q(`SELECT sqi,excluded_pages AS excludedPages,searchable_pages AS searchablePages,fatal,critical,possible,recommendation,updated_at AS updatedAt FROM seo_summary WHERE id=1`),
    q(`SELECT date,pages_in_search AS pagesInSearch FROM seo_index_history ORDER BY date`),
    q(`SELECT code,severity,state,last_update AS lastUpdate FROM seo_problems ORDER BY CASE severity WHEN 'FATAL' THEN 1 WHEN 'CRITICAL' THEN 2 WHEN 'POSSIBLE_PROBLEM' THEN 3 ELSE 4 END, code`),
    q(`SELECT date,clicks,impressions,ctr,position FROM gsc_daily ORDER BY date`),
    q(`SELECT query,clicks,impressions,ctr,position FROM gsc_queries ORDER BY impressions DESC LIMIT 1000`),
    q(`SELECT page,clicks,impressions,ctr,position FROM gsc_pages ORDER BY impressions DESC LIMIT 1000`),
    q(`SELECT device,clicks,impressions,ctr,position FROM gsc_devices ORDER BY impressions DESC`),
    q(`SELECT channel,campaign_id AS campaignId,name,status,native_state AS nativeState,updated_at AS updatedAt FROM ad_campaign_meta ORDER BY channel,name`),
    q(`SELECT channel,campaign_id AS campaignId,name,date,impressions,clicks,spend,conversions,bounce_rate AS bounceRate,avg_pageviews AS avgPageviews FROM ad_campaign_daily ORDER BY date,channel,name`),
    q(`SELECT channel,title,date,reach,views,reactions,comments,shares,clicks,followers,followers_delta AS followersDelta,post_id AS postId,post_url AS postUrl,media_type AS mediaType,text_length AS textLength FROM social_posts ORDER BY date DESC`),
    q(`SELECT channel,date,views,visitors,reach,subscribers_reach AS subscribersReach,subscribed,unsubscribed,likes,comments,shares FROM social_channel_daily ORDER BY date`),
    q(`SELECT id,name,date,status,sent,delivered,opened,opened_all AS openedAll,clicked,clicked_all AS clickedAll,unsub,spam,errors,report_url AS reportUrl FROM email_campaigns ORDER BY date DESC`),
    q(`SELECT campaign_id AS campaignId,url,clicks FROM email_links ORDER BY clicks DESC LIMIT 500`),
    q(`SELECT date,profile_views AS profileViews,target_clients AS targetClients,target_actions AS targetActions,routes,calls,website_clicks AS websiteClicks,direct_visits AS directVisits,discovery_visits AS discoveryVisits,photo_views AS photoViews FROM yandex_business_daily ORDER BY date`),
    q(`SELECT query,service,visits FROM yandex_business_queries ORDER BY visits DESC LIMIT 200`),
    q(`SELECT id,kind,parent_id AS parentId,status,title,body,priority,due_date AS dueDate,checked,pinned,sort_order AS sortOrder,created_at AS createdAt,updated_at AS updatedAt FROM workspace_items ORDER BY pinned DESC, sort_order, updated_at DESC`),
    q(`SELECT source,last_sync AS lastSync,status,message FROM sync_log ORDER BY source`),
    q(`SELECT source,external_id AS externalId,label FROM resolved_integrations`),
    q(`SELECT setting_key AS settingKey,setting_value AS settingValue FROM app_settings`)
  ]);
  const settings = Object.fromEntries((settingsRows || []).map(x => [x.settingKey, x.settingValue]));
  const goalCoverage=await readIntegrationCache(env,'metrika_goal_coverage').catch(()=>null);
  const goalMapping = {
    email: goals.filter(x => x.category === 'email').map(x => ({id:String(x.goalId),name:x.name,selected:String(x.goalId)===String(settings.primary_email_goal_id||'')})),
    forms: goals.filter(x => x.category === 'form').map(x => ({id:String(x.goalId),name:x.name,selected:String(x.goalId)===String(settings.primary_form_goal_id||'')})),
    primaryEmailGoalId: settings.primary_email_goal_id || null,
    primaryFormGoalId: settings.primary_form_goal_id || null
  };
  const sitePeriods = Object.fromEntries(sitePeriodRows.map(x => [String(x.periodDays), x]));
  const resolved = Object.fromEntries((resolvedRows || []).map(x => [x.source, x]));
  return json({
    site, sitePeriods, sources, pages, searchEngines, searchPhrases, utm, devices, regions, goals, seo,
    seoSummary: seoSummaryRows[0] || null, seoIndex, seoProblems, gscDaily, gscQueries, gscPages, gscDevices,
    adsMeta, adsDaily, social, socialDaily, email, emailLinks, businessDaily, businessQueries, workspace, syncLog,
    meta: { metrikaCounterId: env.METRIKA_COUNTER_ID || resolved.metrika?.externalId || null, webmasterHostId: env.WEBMASTER_HOST_ID || resolved.webmaster?.externalId || null, gscProperty: env.GOOGLE_SEARCH_CONSOLE_PROPERTY || resolved.searchconsole?.externalId || null, vkGroupId: env.VK_GROUP_ID || resolved.vksocial?.externalId || null, siteUrl: env.SITE_URL || null, goalMapping, goalCoverage, ybusinessCounterId: settings.ybusiness_profile_url ? (settings.ybusiness_counter_id || resolved.ybusiness?.externalId || null) : null, ybusinessProfileUrl: settings.ybusiness_profile_url || 'https://yandex.ru/sprav/173574593150/' }
  });
}


async function rangeAnalytics(url, env) {
  const { from, to, days } = validateRange(url.searchParams.get('from'), url.searchParams.get('to'));
  const result = { from, to, days, metrika: null, webmaster: null, searchConsole: null, warnings: [] };

  if (env.YANDEX_TOKEN && (env.METRIKA_COUNTER_ID || env.SITE_URL)) {
    try {
      result.metrika = await metrikaRangeData(env, from, to);
      if (Array.isArray(result.metrika?.warnings)) result.warnings.push(...result.metrika.warnings.map(x => `Метрика: ${x}`));
    } catch (err) { result.warnings.push(`Метрика: ${err?.message || err}`); }
  } else result.warnings.push('Метрика: нет YANDEX_TOKEN или SITE_URL/METRIKA_COUNTER_ID');

  if (env.YANDEX_TOKEN && (env.WEBMASTER_HOST_ID || env.SITE_URL)) {
    try { result.webmaster = await webmasterRangeData(env, from, to); }
    catch (err) { result.warnings.push(`Вебмастер: ${err?.message || err}`); }
  }
  if (hasGoogleSearchConsoleCredentials(env)) {
    try { result.searchConsole = await searchConsoleRangeData(env, from, to); }
    catch (err) { result.warnings.push(`Google Search Console: ${err?.message || err}`); }
  }
  return json(result, 200);
}

function validateRange(fromRaw, toRaw) {
  const today = dateOnly(new Date());
  const to = /^\d{4}-\d{2}-\d{2}$/.test(String(toRaw || '')) ? String(toRaw) : today;
  const fallback = new Date(`${to}T12:00:00Z`); fallback.setUTCDate(fallback.getUTCDate() - 29);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(String(fromRaw || '')) ? String(fromRaw) : dateOnly(fallback);
  const a = new Date(`${from}T12:00:00Z`), b = new Date(`${to}T12:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()) || a > b) throw new Error('Некорректный период');
  const days = Math.floor((b - a) / 86400000) + 1;
  if (days < 1 || days > 366) throw new Error('Период должен быть от 1 до 366 дней');
  return { from, to, days };
}

async function metrikaRangeData(env, from, to) {
  const headers = { Authorization: `OAuth ${env.YANDEX_TOKEN}` };
  const counterId = await resolveMetrikaCounterId(env, headers);
  const base = 'https://api-metrika.yandex.net/stat/v1/data';
  const common = { ids: counterId, date1: from, date2: to, accuracy: 'full', lang: 'ru' };
  const defs = [
    ['sources', { dimensions:'ym:s:trafficSourceName', metrics:'ym:s:visits,ym:s:users,ym:s:bounceRate,ym:s:anyGoalReaches', sort:'-ym:s:visits', limit:'100' }],
    ['pages', { dimensions:'ym:s:startURL', metrics:'ym:s:visits,ym:s:users,ym:s:bounceRate,ym:s:pageDepth,ym:s:avgVisitDurationSeconds,ym:s:anyGoalReaches', sort:'-ym:s:visits', limit:'1000' }],
    ['devices', { dimensions:'ym:s:deviceCategory', metrics:'ym:s:visits,ym:s:users', sort:'-ym:s:visits', limit:'30' }],
    ['regions', { dimensions:'ym:s:regionArea', metrics:'ym:s:visits,ym:s:users', sort:'-ym:s:visits', limit:'50' }],
    ['searchEngines', { dimensions:'ym:s:searchEngineName', metrics:'ym:s:visits,ym:s:users', sort:'-ym:s:visits', limit:'50' }],
    ['utm', { dimensions:'ym:s:lastSignUTMSource,ym:s:lastSignUTMMedium,ym:s:lastSignUTMCampaign', metrics:'ym:s:visits,ym:s:users,ym:s:bounceRate,ym:s:pageDepth,ym:s:avgVisitDurationSeconds,ym:s:anyGoalReaches', sort:'-ym:s:visits', limit:'300' }],
    ['searchPhrases', { dimensions:'ym:s:lastSignSearchEngineRootName,ym:s:lastSignSearchPhrase', metrics:'ym:s:visits,ym:s:users,ym:s:bounceRate,ym:s:pageDepth,ym:s:avgVisitDurationSeconds', sort:'-ym:s:visits', limit:'250' }]
  ];
  const settled = await Promise.allSettled(defs.map(([,params]) => apiGet(withParams(base, { ...common, ...params }), headers)));
  const labels = { sources:'источники', pages:'страницы входа', devices:'устройства', regions:'регионы', searchEngines:'поисковики', utm:'UTM', searchPhrases:'поисковые фразы' };
  const warnings = [];
  const raw = Object.fromEntries(defs.map(([name],i) => {
    if (settled[i].status === 'fulfilled') return [name, settled[i].value];
    const reason = settled[i].reason?.message || String(settled[i].reason || 'ошибка запроса');
    warnings.push(`${labels[name] || name}: ${reason}`);
    return [name, { data: [] }];
  }));

  const sources = (raw.sources.data || []).map(r => { const m=r.metrics||[]; return { name:dimensionName(r.dimensions?.[0])||'Прочее', visits:num(m[0]), users:num(m[1]), bounce:num(m[2]), conversions:num(m[3]) }; });
  const pages = (raw.pages.data || []).map(r => { const m=r.metrics||[], page=dimensionName(r.dimensions?.[0])||''; return { page, title:page, visits:num(m[0]), users:num(m[1]), bounce:num(m[2]), depth:num(m[3]), duration:num(m[4]), conversions:num(m[5]) }; }).filter(x=>x.page);
  const simple = key => (raw[key].data || []).map(r => ({ name:dimensionName(r.dimensions?.[0])||'Прочее', visits:num(r.metrics?.[0]), users:num(r.metrics?.[1]) }));
  const utm = (raw.utm.data || []).map(r => { const m=r.metrics||[]; return { source:dimensionName(r.dimensions?.[0])||'(не задано)', medium:dimensionName(r.dimensions?.[1])||'(не задано)', campaign:dimensionName(r.dimensions?.[2])||'(не задано)', visits:num(m[0]), users:num(m[1]), bounce:num(m[2]), depth:num(m[3]), duration:num(m[4]), conversions:num(m[5]) }; }).filter(x=>!(x.source==='(не задано)'&&x.medium==='(не задано)'&&x.campaign==='(не задано)'));
  const searchPhrases = (raw.searchPhrases.data || []).map(r => { const m=r.metrics||[]; return { engine:dimensionName(r.dimensions?.[0])||'Поиск', phrase:dimensionName(r.dimensions?.[1])||'', visits:num(m[0]), users:num(m[1]), bounce:num(m[2]), depth:num(m[3]), duration:num(m[4]) }; }).filter(x=>x.phrase);

  const goalsInfo = await apiGet(`https://api-metrika.yandex.net/management/v1/counter/${encodeURIComponent(counterId)}/goals`, headers).catch(() => ({ goals: [] }));
  const goalsDef = (goalsInfo.goals || []).filter(g=>g?.status!=='DELETED').map(g=>({...g,category:classifyGoal(g)}));
  const totalVisits = sources.reduce((a,x)=>a+num(x.visits),0) || num((await apiGet(withParams(base,{...common,metrics:'ym:s:visits'}),headers).catch(()=>({totals:[0]}))).totals?.[0]);
  const goals=[];
  for (const group of chunks(goalsDef,20)) {
    if(!group.length) continue;
    const metrics=group.map(g=>`ym:s:goal${g.id}reaches`).join(',');
    const report=await apiGet(withParams(base,{...common,metrics}),headers).catch(()=>({totals:[]}));
    group.forEach((g,i)=>{const reaches=num(report.totals?.[i]);goals.push({goalId:String(g.id),name:String(g.name||`Цель ${g.id}`),type:String(g.type||''),category:g.category||'other',reaches,visits:totalVisits,conversionRate:totalVisits?reaches/totalVisits*100:0});});
  }
  return { counterId, sources, pages, devices:simple('devices'), regions:simple('regions'), searchEngines:simple('searchEngines'), utm, searchPhrases, goals, warnings };
}

function yandexWeightedPosition(positionSeries, weightSeries) {
  // Each daily average position is weighted by its actual impressions (or clicks).
  const weights=new Map((weightSeries||[]).map(row=>[row.date,Number(row.value)]));
  let numerator=0,denominator=0;
  for(const item of positionSeries||[]){
    const position=Number(item.value),weight=weights.get(item.date);
    if(!Number.isFinite(position)||position<=0||!Number.isFinite(weight)||weight<=0)continue;
    numerator+=position*weight;
    denominator+=weight;
  }
  return denominator>0 ? numerator/denominator : null;
}

// Modern Webmaster Query Analytics (last two weeks), used when legacy popular queries are empty.
async function webmasterRecentQuerySample(root,headers,from,to) {
  const cutoff=dateOnly(new Date(Date.now()-13*86400000));
  const effectiveFrom=from>cutoff?from:cutoff;
  if(to<effectiveFrom) return {seo:[],meta:{source:'unavailable',from:effectiveFrom,to,comparisonAvailable:false,reason:'Выбранный период не пересекается с последними 14 днями мониторинга'}};
  const endpoint=`${root}/query-analytics/list`;
  const requestBody={offset:0,limit:300,device_type_indicator:'ALL',search_location:'WEB_LOCATION',text_indicator:'QUERY'};
  const response=await fetch(endpoint,{method:'POST',
    headers:{...headers,'Content-Type':'application/json; charset=UTF-8'},
    body:JSON.stringify(requestBody),signal:AbortSignal.timeout(15000)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(`Query Analytics HTTP ${response.status}: ${data.error_message||data.error||'нет описания ошибки'}`);
  const all=Array.isArray(data.text_indicator_to_statistics)?data.text_indicator_to_statistics:[];
  const seo=[];
  let firstDay=null,lastDay=null;
  for(const item of all){
    if(String(item?.text_indicator?.type||'').toUpperCase()!=='QUERY')continue;
    const query=String(item?.text_indicator?.value||'').trim();
    if(!query)continue;
    const dayMap=new Map();
    for(const row of item.statistics||[]){
      const date=String(row?.date||'').slice(0,10);
      if(date<effectiveFrom||date>to)continue;
      const field=String(row?.field||'').toUpperCase(),val=Number(row?.value);
      if(!Number.isFinite(val))continue;
      let day=dayMap.get(date);
      if(!day){day={shows:0,clicks:0,position:null};dayMap.set(date,day);}
      if(field==='IMPRESSIONS')day.shows+=Math.max(0,val);
      else if(field==='CLICKS')day.clicks+=Math.max(0,val);
      else if(field==='POSITION' && val>0)day.position=val;
    }
    const dates=[...dayMap.keys()].sort();
    if(!dates.length)continue;
    const shows=dates.reduce((a,d)=>a+dayMap.get(d).shows,0),clicks=dates.reduce((a,d)=>a+dayMap.get(d).clicks,0);
    if(shows<=0 && clicks<=0)continue;
    let weighted=0,weight=0;
    for(const day of dayMap.values()) if(Number.isFinite(day.position)&&day.shows>0){weighted+=day.position*day.shows;weight+=day.shows;}
    if(firstDay===null||dates[0]<firstDay)firstDay=dates[0];
    if(lastDay===null||dates[dates.length-1]>lastDay)lastDay=dates[dates.length-1];
    seo.push({query,shows,clicks,ctr:shows?clicks/shows*100:0,
      position:weight?weighted/weight:0,clickPosition:0,delta:null});
  }
  seo.sort((a,b)=>b.shows-a.shows||b.clicks-a.clicks);
  return {seo,meta:{source:'query-analytics',from:firstDay||effectiveFrom,to:lastDay||to,
    comparisonAvailable:false,returnedQueries:seo.length,totalCount:Number.isFinite(Number(data.count))?Number(data.count):null,
    note:'Выборка запросов мониторинга за последние 14 дней; сравнение с предыдущим месячным периодом недоступно'}};
}

async function webmasterRangeData(env, from, to) {
  const headers = { Authorization: `OAuth ${env.YANDEX_TOKEN}` };
  const user = await apiGet('https://api.webmaster.yandex.net/v4/user', headers);
  const uid = user.user_id || user.userId;
  if (!uid) throw new Error('Вебмастер не вернул user_id');
  const hostId = await resolveWebmasterHostId(env, headers, uid);
  const root = `https://api.webmaster.yandex.net/v4/user/${uid}/hosts/${encodeURIComponent(hostId)}`;
  const a=new Date(`${from}T12:00:00Z`), b=new Date(`${to}T12:00:00Z`), days=Math.floor((b-a)/86400000)+1;
  const prevTo=new Date(a); prevTo.setUTCDate(prevTo.getUTCDate()-1);
  const prevFrom=new Date(prevTo); prevFrom.setUTCDate(prevFrom.getUTCDate()-(days-1));
  const params={order_by:'TOTAL_SHOWS',query_indicator:['TOTAL_SHOWS','TOTAL_CLICKS','AVG_SHOW_POSITION','AVG_CLICK_POSITION'],date_from:from,date_to:to,limit:'500'};
  const [cur, prev, allHistory] = await Promise.all([
    apiGet(withParams(`${root}/search-queries/popular`,params),headers),
    apiGet(withParams(`${root}/search-queries/popular`,{...params,date_from:dateOnly(prevFrom),date_to:dateOnly(prevTo)}),headers).catch(()=>({queries:[]})),
    // Official aggregate history is independent of the popular-query sample.
    apiGet(withParams(`${root}/search-queries/all/history`,{query_indicator:['TOTAL_SHOWS','TOTAL_CLICKS','AVG_SHOW_POSITION','AVG_CLICK_POSITION'],date_from:from,date_to:to}),headers).catch(()=>null)
  ]);
  const prevMap=new Map((prev.queries||[]).map(q=>[q.query_text,q]));
  let seo=(cur.queries||[]).map(q=>{const ind=q.indicators||{},shows=num(ind.TOTAL_SHOWS),clicks=num(ind.TOTAL_CLICKS),position=num(ind.AVG_SHOW_POSITION),clickPosition=num(ind.AVG_CLICK_POSITION),prevPos=num(prevMap.get(q.query_text)?.indicators?.AVG_SHOW_POSITION);return {query:q.query_text,shows,clicks,ctr:shows?clicks/shows*100:0,position,clickPosition,delta:prevPos&&position?prevPos-position:null};});
  let seoMeta={source:'popular',from,to,comparisonAvailable:true,returnedQueries:seo.length};
  if(!seo.length){
    try {
      const fallback=await webmasterRecentQuerySample(root,headers,from,to);
      seo=fallback.seo;
      seoMeta=fallback.meta;
    }catch(e){
      seoMeta={source:'unavailable',from,to,comparisonAvailable:false,reason:String(e?.message||e).slice(0,240)};
    }
  }
  const searchIndicators=allHistory?.indicators||{};
  const seriesFor=key=>(Array.isArray(searchIndicators[key])?searchIndicators[key]:[])
    .filter(row=>typeof row?.date==='string'&&row.date.slice(0,10)>=from&&row.date.slice(0,10)<=to)
    .map(row=>({date:row.date.slice(0,10),value:num(row.value)}));
  const showsSeries=seriesFor('TOTAL_SHOWS'),clicksSeries=seriesFor('TOTAL_CLICKS');
  const positionSeries=seriesFor('AVG_SHOW_POSITION'),clickPositionSeries=seriesFor('AVG_CLICK_POSITION');
  const totals={
    available:showsSeries.length>0||clicksSeries.length>0,
    shows:showsSeries.reduce((sum,row)=>sum+row.value,0),
    clicks:clicksSeries.reduce((sum,row)=>sum+row.value,0),
    averagePosition:yandexWeightedPosition(positionSeries,showsSeries),
    averageClickPosition:yandexWeightedPosition(clickPositionSeries,clicksSeries),
    averagePositionDays:positionSeries.length,averageClickPositionDays:clickPositionSeries.length,
    from,to,showDays:showsSeries.length,clickDays:clicksSeries.length,
    lastDay:showsSeries.at(-1)?.date||clicksSeries.at(-1)?.date||null,
    source:'search-queries/all/history',
    daily:[...new Set([...showsSeries.map(r=>r.date),...clicksSeries.map(r=>r.date),...positionSeries.map(r=>r.date)])].sort()
      .map(date=>({date,shows:showsSeries.find(r=>r.date===date)?.value??0,
        clicks:clicksSeries.find(r=>r.date===date)?.value??0,
        position:positionSeries.find(r=>r.date===date)?.value??null}))
  };
  return { hostId, seo, seoMeta, popularCount:Number.isFinite(Number(cur.count))?Number(cur.count):seo.length, totals };
}


/* -------------------- GOOGLE SEARCH CONSOLE -------------------- */

function hasGoogleSearchConsoleCredentials(env) {
  return Boolean(env.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_JSON || (env.GOOGLE_SEARCH_CONSOLE_EMAIL && env.GOOGLE_SEARCH_CONSOLE_PRIVATE_KEY));
}

function googleServiceAccount(env) {
  if (env.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_JSON) {
    try {
      const parsed = JSON.parse(env.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_JSON);
      if (!parsed.client_email || !parsed.private_key) throw new Error('В JSON нет client_email/private_key');
      return { email: parsed.client_email, privateKey: parsed.private_key };
    } catch (e) { throw new Error(`Некорректный GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_JSON: ${e.message}`); }
  }
  if (env.GOOGLE_SEARCH_CONSOLE_EMAIL && env.GOOGLE_SEARCH_CONSOLE_PRIVATE_KEY) {
    return { email: env.GOOGLE_SEARCH_CONSOLE_EMAIL, privateKey: env.GOOGLE_SEARCH_CONSOLE_PRIVATE_KEY };
  }
  throw new Error('Не настроены учётные данные Google Search Console');
}

function base64UrlFromBytes(bytes) {
  let bin = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i=0;i<arr.length;i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function base64UrlJson(value) { return base64UrlFromBytes(new TextEncoder().encode(JSON.stringify(value))); }
function pemPkcs8ToArrayBuffer(pem) {
  const clean = String(pem||'').replace(/\\n/g,'\n').replace(/-----BEGIN PRIVATE KEY-----/g,'').replace(/-----END PRIVATE KEY-----/g,'').replace(/\s+/g,'');
  const bin = atob(clean); const bytes = new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i); return bytes.buffer;
}

async function getGoogleAccessToken(env) {
  const cacheKey='google_search_console_access_token';
  const cached=await readIntegrationCache(env,cacheKey).catch(()=>null);
  if(cached?.accessToken && num(cached.expiresAt)>Date.now()+60000) return cached.accessToken;
  const sa=googleServiceAccount(env), now=Math.floor(Date.now()/1000);
  const unsigned=`${base64UrlJson({alg:'RS256',typ:'JWT'})}.${base64UrlJson({iss:sa.email,scope:'https://www.googleapis.com/auth/webmasters.readonly',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600})}`;
  const key=await crypto.subtle.importKey('pkcs8',pemPkcs8ToArrayBuffer(sa.privateKey),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  const sig=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,new TextEncoder().encode(unsigned));
  const assertion=`${unsigned}.${base64UrlFromBytes(sig)}`;
  const res=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})});
  const data=await res.json().catch(()=>({}));
  if(!res.ok||!data.access_token) throw new Error(`OAuth Google ${res.status}: ${data.error_description||data.error||'не удалось получить access token'}`);
  await writeIntegrationCache(env,cacheKey,{accessToken:data.access_token},Date.now()+Math.max(60,Number(data.expires_in||3600)-120)*1000);
  return data.access_token;
}

async function resolveGoogleSearchConsoleProperty(env, token) {
  if (env.GOOGLE_SEARCH_CONSOLE_PROPERTY) return String(env.GOOGLE_SEARCH_CONSOLE_PROPERTY);
  const saved=await env.DB.prepare(`SELECT external_id AS externalId FROM resolved_integrations WHERE source='searchconsole'`).first().catch(()=>null);
  if(saved?.externalId) return saved.externalId;
  const data=await apiGet('https://www.googleapis.com/webmasters/v3/sites',{Authorization:`Bearer ${token}`});
  const entries=Array.isArray(data?.siteEntry)?data.siteEntry:[];
  if(!entries.length) throw new Error('Сервисному аккаунту не выдан доступ ни к одному ресурсу Search Console');
  const site=String(env.SITE_URL||'').trim(); let host='';
  try{host=new URL(site).hostname.replace(/^www\./,'');}catch{}
  const score=e=>{const u=String(e.siteUrl||'');if(host&&u===`sc-domain:${host}`)return 100;if(site&&u===site)return 95;if(host&&u.includes(host))return 80;return 0;};
  const best=entries.slice().sort((a,b)=>score(b)-score(a))[0];
  if(!best?.siteUrl||score(best)===0) throw new Error(`Не удалось автоматически выбрать ресурс Search Console. Доступны: ${entries.map(x=>x.siteUrl).slice(0,5).join(', ')}`);
  await saveResolved(env,'searchconsole',best.siteUrl,best.siteUrl);
  return best.siteUrl;
}

async function gscQuery(env, token, property, body) {
  const url=`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(property)}/searchAnalytics/query`;
  const res=await fetch(url,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(`Search Console ${res.status}: ${data?.error?.message||'ошибка запроса'}`);
  return data;
}

async function searchConsoleRangeData(env, from, to) {
  const token=await getGoogleAccessToken(env), property=await resolveGoogleSearchConsoleProperty(env,token);
  const common={startDate:from,endDate:to,rowLimit:25000};
  const [dailyRaw,queryRaw,pageRaw,deviceRaw]=await Promise.all([
    gscQuery(env,token,property,{...common,dimensions:['date']}),
    gscQuery(env,token,property,{...common,dimensions:['query']}),
    gscQuery(env,token,property,{...common,dimensions:['page']}),
    gscQuery(env,token,property,{...common,dimensions:['device']})
  ]);
  const mapRows=(raw,key)=> (raw.rows||[]).map(r=>({[key]:String(r.keys?.[0]||''),clicks:num(r.clicks),impressions:num(r.impressions),ctr:num(r.ctr)*100,position:num(r.position)})).filter(x=>x[key]);
  const daily=mapRows(dailyRaw,'date'), queries=mapRows(queryRaw,'query'), pages=mapRows(pageRaw,'page'), devices=mapRows(deviceRaw,'device');
  const clicks=sumSimple(daily,'clicks'), impressions=sumSimple(daily,'impressions');
  const weightedPosition=impressions?daily.reduce((a,x)=>a+num(x.position)*num(x.impressions),0)/impressions:0;
  return {property,daily,queries,pages,devices,summary:{clicks,impressions,ctr:impressions?clicks/impressions*100:0,position:weightedPosition}};
}
function sumSimple(arr,key){return (arr||[]).reduce((a,x)=>a+num(x?.[key]),0);}

async function syncSearchConsole(env) {
  const end=new Date(); end.setUTCDate(end.getUTCDate()-1); const start=new Date(end); start.setUTCDate(start.getUTCDate()-89);
  try{
    const data=await searchConsoleRangeData(env,dateOnly(start),dateOnly(end));
    await env.DB.prepare('DELETE FROM gsc_daily').run();
    for(const x of data.daily) await env.DB.prepare(`INSERT INTO gsc_daily(date,clicks,impressions,ctr,position,updated_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)`).bind(x.date,x.clicks,x.impressions,x.ctr,x.position).run();
    await env.DB.prepare('DELETE FROM gsc_queries').run();
    for(const x of data.queries.slice(0,5000)) await env.DB.prepare(`INSERT INTO gsc_queries(query,clicks,impressions,ctr,position,updated_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)`).bind(x.query,x.clicks,x.impressions,x.ctr,x.position).run();
    await env.DB.prepare('DELETE FROM gsc_pages').run();
    for(const x of data.pages.slice(0,5000)) await env.DB.prepare(`INSERT INTO gsc_pages(page,clicks,impressions,ctr,position,updated_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)`).bind(x.page,x.clicks,x.impressions,x.ctr,x.position).run();
    await env.DB.prepare('DELETE FROM gsc_devices').run();
    for(const x of data.devices) await env.DB.prepare(`INSERT INTO gsc_devices(device,clicks,impressions,ctr,position,updated_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)`).bind(x.device,x.clicks,x.impressions,x.ctr,x.position).run();
    await saveResolved(env,'searchconsole',data.property,data.property);
    const msg=`Google Search Console: ${data.queries.length} запросов, ${Math.round(data.summary.clicks)} кликов, ${Math.round(data.summary.impressions)} показов`;
    await logSync(env,'searchconsole','ok',msg); return {ok:true,message:msg};
  }catch(e){await logSync(env,'searchconsole','error',String(e.message||e).slice(0,700));throw e;}
}

async function syncConfigured(env) {
  await ensureExtendedSchema(env);
  const jobs = [];
  const add = (source, fn) => jobs.push([source, fn]);
  if (env.YANDEX_TOKEN && (env.METRIKA_COUNTER_ID || env.SITE_URL)) add('metrika', () => syncMetrika(env));
  if (env.YANDEX_TOKEN && (env.WEBMASTER_HOST_ID || env.SITE_URL)) add('webmaster', () => syncWebmaster(env));
  if (hasGoogleSearchConsoleCredentials(env)) add('searchconsole', () => syncSearchConsole(env));
  if (env.YANDEX_TOKEN) add('ybusiness', () => syncYandexBusiness(env));
  if (env.YANDEX_TOKEN) add('direct', () => syncDirect(env));
  if (env.VK_ADS_TOKEN || (env.VK_ADS_CLIENT_ID && env.VK_ADS_CLIENT_SECRET)) add('vkads', () => syncVkAds(env));
  add('vksocial', () => syncVkCommunity(env));
  add('telegram', () => syncTelegram(env));
  add('maxsocial', () => syncMax(env));
  add('dzen', () => syncDzen(env));
  if (env.UNISENDER_API_KEY) add('unisender', () => syncUnisender(env));
  // Limit external API concurrency to prevent rate limiting and long subrequest bursts.
  const results = Array(jobs.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(3, jobs.length) }, async () => {
    while (cursor < jobs.length) {
      const i = cursor++;
      const [source, fn] = jobs[i];
      try {
        const value = await fn();
        const record = await env.DB.prepare('SELECT status,message FROM sync_log WHERE source=?').bind(source).first().catch(() => null);
        const syncStatus = record?.status || 'ok';
        results[i] = { source, ok: syncStatus === 'ok', status: syncStatus, message: record?.message || value?.message || 'Обновлено' };
      } catch (err) {
        const message = String(err?.message || err || 'Ошибка').slice(0, 700);
        await logSync(env, source, 'error', message).catch(() => {});
        results[i] = { source, ok: false, message };
      }
    }
  }));
  const ok = results.filter(x => x.ok).length;
  const failed = results.length - ok;
  return { message: `Синхронизация завершена: ${ok} источников обновлено${failed ? `, ${failed} с ошибкой/ограничением` : ''}.`, results };
}

async function syncSource(source, env) {
  await ensureExtendedSchema(env);
  if (source === 'metrika') return syncMetrika(env);
  if (source === 'webmaster') return syncWebmaster(env);
  if (source === 'searchconsole') return syncSearchConsole(env);
  if (source === 'ybusiness') return syncYandexBusiness(env);
  if (source === 'direct') return syncDirect(env);
  if (source === 'vkads') return syncVkAds(env);
  if (source === 'vksocial') return syncVkCommunity(env);
  if (source === 'telegram') return syncTelegram(env);
  if (source === 'maxsocial') return syncMax(env);
  if (source === 'dzen') return syncDzen(env);
  if (source === 'unisender') return syncUnisender(env);
  throw new Error('Unknown source');
}


/* -------------------- YANDEX METRIKA -------------------- */

// Read-only audit for an exact local Metriка date: distinguishes goal reaches from target visits.
// Returns only IDs and descriptive names, never the OAuth token.
async function metrikaConversionsDiagnostics(env,url){
  if(!env.YANDEX_TOKEN)return json({error:'Не настроен YANDEX_TOKEN'},400);
  const date=String(url.searchParams.get('date')||dateOnly(new Date()));
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return json({error:'Укажите date=YYYY-MM-DD'},400);
  const headers={Authorization:'OAuth '+env.YANDEX_TOKEN};
  const counterId=await resolveMetrikaCounterId(env,headers);
  const settings=await getAppSettings(env);
  const info=await apiGet('https://api-metrika.yandex.net/management/v1/counter/'+encodeURIComponent(counterId)+'/goals',headers);
  const goals=(info.goals||[]).filter(g=>g?.status!=='DELETED');
  const results=[];
  for(const group of chunks(goals,6)){
    // 12 metrics per request, below the Statistics API's 20-metric ceiling.
    const metrics=group.flatMap(g=>['ym:s:goal'+g.id+'visits','ym:s:goal'+g.id+'reaches']);
    try{
      const data=await apiGet(withParams('https://api-metrika.yandex.net/stat/v1/data',{
        ids:counterId,date1:date,date2:date,metrics:metrics.join(','),accuracy:'full'
      }),headers);
      for(let i=0;i<group.length;i++){
        const g=group[i],visits=data.totals?.[2*i],reaches=data.totals?.[2*i+1];
        results.push({id:String(g.id),name:String(g.name||''),category:classifyGoal(g),
          targetVisits:visits==null?null:num(visits),reaches:reaches==null?null:num(reaches),
          selectedForm:String(g.id)===String(settings.primary_form_goal_id||''),
          selectedEmail:String(g.id)===String(settings.primary_email_goal_id||''),
          dataLagSeconds:Number.isFinite(Number(data.data_lag))?Number(data.data_lag):null});
      }
    }catch(e){
      for(const g of group)results.push({id:String(g.id),name:String(g.name||''),error:String(e?.message||e).slice(0,200)});
    }
  }
  // Compare API facts with stored site goals and campaign-report conversions, by the same dates.
  // Read only: no data correction is attempted before identifying the discrepancy.
  const day=new Date(date+'T12:00:00Z');
  day.setUTCDate(day.getUTCDate()-6);
  const from=dateOnly(day);
  const goalId=String(settings.primary_form_goal_id||'');
  const primaryGoal=goals.find(g=>String(g.id)===goalId);
  let liveError=null,liveRows=[];
  try{
    const metrics=['ym:s:visits','ym:s:anyGoalReaches'];
    if(primaryGoal)metrics.push('ym:s:goal'+goalId+'reaches');
    const live=await apiGet(withParams('https://api-metrika.yandex.net/stat/v1/data',{
      ids:counterId,date1:from,date2:date,dimensions:'ym:s:date',
      metrics:metrics.join(','),sort:'ym:s:date',limit:'30',accuracy:'full'
    }),headers);
    liveRows=(live.data||[]).map(row=>({
      date:String(dimensionName(row.dimensions?.[0])||'').slice(0,10),
      visits:row.metrics?.[0]==null?null:Number(row.metrics[0]),
      allGoalReaches:row.metrics?.[1]==null?null:Number(row.metrics[1]),
      selectedFormReaches:primaryGoal?(row.metrics?.[2]==null?null:Number(row.metrics[2])):null
    })).filter(r=>/^\d{4}-\d{2}-\d{2}$/.test(r.date)&&r.date>=from&&r.date<=date);
  }catch(e){liveError=String(e?.message||e).slice(0,240);}
  const [stored,adRows,syncRows]=await Promise.all([
    env.DB.prepare('SELECT date,visits,conversions AS allGoalReaches,form_submits AS selectedFormReaches,updated_at AS updatedAt FROM daily_site_metrics WHERE date BETWEEN ? AND ? ORDER BY date')
      .bind(from,date).all(),
    env.DB.prepare("SELECT date,campaign_id AS campaignId,name,SUM(conversions) AS conversions FROM ad_campaign_daily WHERE channel='Яндекс Директ' AND date BETWEEN ? AND ? GROUP BY date,campaign_id,name ORDER BY date,campaign_id")
      .bind(from,date).all(),
    env.DB.prepare("SELECT source,last_sync AS lastSync,status,message FROM sync_log WHERE source IN ('metrika','direct')")
      .all()
  ]);
  const liveMap=new Map(liveRows.map(row=>[row.date,row]));
  const storedMap=new Map((stored.results||[]).map(row=>[row.date,row]));
  const campaignMap=new Map();
  for(const r of adRows.results||[]){
    const list=campaignMap.get(r.date)||[];
    list.push({campaignId:r.campaignId,name:r.name,conversions:Number(r.conversions||0)});
    campaignMap.set(r.date,list);
  }
  const comparison=[];
  for(let offset=0;offset<7;offset++){
    const d=new Date(from+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);
    const key=dateOnly(d);
    const api=liveMap.get(key)||null,db=storedMap.get(key)||null;
    const campaigns=campaignMap.get(key)||[];
    comparison.push({
      date:key,
      metrikaLive:api,
      storedInApp:db,
      directReport:{conversions:campaigns.reduce((sum,c)=>sum+c.conversions,0),campaigns},
      verdict:liveError?'Ошибка запроса Метрики':
        !api?'Метрика не вернула дневную строку':
        !db?'В D1 нет строки за день':
        primaryGoal&&api.selectedFormReaches!==null&&Number(db.selectedFormReaches)!==api.selectedFormReaches?
          'РАСХОЖДЕНИЕ: значение выбранной цели в D1 отличается от API':
        'Сравните разные цели Директа и сайта отдельно'
    });
  }
  return json({date,from,counterId:String(counterId),checkedAt:new Date().toISOString(),
    selectedSiteFormGoal:{id:goalId||null,name:primaryGoal?.name||null},
    explanation:'Директ: конверсии кампаний по их рекламным целям и атрибуции. Метрика: достижения выбранной цели формы сайта. Совпадение этих метрик не предполагается.',
    liveError,comparison,
    sourceSyncLog:syncRows.results||[],
    definitions:{targetVisits:'Целевые визиты (ym:s:goal<ID>visits)',reaches:'Достижения цели (ym:s:goal<ID>reaches)'},
    goals:results});
}

async function syncMetrika(env) {
  if (!env.YANDEX_TOKEN) throw new Error('Добавьте YANDEX_TOKEN в Cloudflare Runtime Secrets.');
  const headers = { Authorization: `OAuth ${env.YANDEX_TOKEN}` };
  const flushD1 = async statements => {
    for(let i=0;i<statements.length;i+=60) await env.DB.batch(statements.slice(i,i+60));
  };
  const counterId = await resolveMetrikaCounterId(env, headers);
  await saveResolved(env, 'metrika', counterId, env.SITE_URL || `Счётчик ${counterId}`);
  const base = 'https://api-metrika.yandex.net/stat/v1/data';
  const common = { ids: counterId, date1: '364daysAgo', date2: 'today', accuracy: 'full', lang: 'ru' };

  let goalsInfoError=null;
  const goalsInfo = await apiGet(`https://api-metrika.yandex.net/management/v1/counter/${encodeURIComponent(counterId)}/goals`, headers).catch(e=>{goalsInfoError=String(e?.message||e);return {goals:[]};});
  const goals = (goalsInfo.goals || []).filter(g => g?.status !== 'DELETED');
  const classified = goals.map(g => ({ ...g, category: classifyGoal(g) }));
  const primaryGoals = await resolvePrimaryGoals(env, classified);
  const selected = [primaryGoals.email, primaryGoals.form].filter(Boolean);

  const dailyMetrics = ['ym:s:visits','ym:s:users','ym:s:pageviews','ym:s:bounceRate','ym:s:pageDepth','ym:s:avgVisitDurationSeconds','ym:s:percentNewVisitors','ym:s:anyGoalReaches'];
  const dailyUrl = withParams(base, { ...common, dimensions: 'ym:s:date', metrics: dailyMetrics.join(','),limit:'400' });
  const sourceUrl = withParams(base, { ...common, date1: '29daysAgo', dimensions: 'ym:s:trafficSourceName', metrics: 'ym:s:visits,ym:s:users,ym:s:bounceRate,ym:s:anyGoalReaches', sort: '-ym:s:visits', limit: '100' });
  const pageUrl = withParams(base, { ...common, date1: '29daysAgo', dimensions: 'ym:s:startURL', metrics: 'ym:s:visits,ym:s:users,ym:s:bounceRate,ym:s:pageDepth,ym:s:avgVisitDurationSeconds,ym:s:anyGoalReaches', sort: '-ym:s:visits', limit: '1000' });
  const deviceUrl = withParams(base, { ...common, date1: '29daysAgo', dimensions: 'ym:s:deviceCategory', metrics: 'ym:s:visits,ym:s:users', sort: '-ym:s:visits', limit: '30' });
  const regionUrl = withParams(base, { ...common, date1: '29daysAgo', dimensions: 'ym:s:regionArea', metrics: 'ym:s:visits,ym:s:users', sort: '-ym:s:visits', limit: '50' });
  const engineUrl = withParams(base, { ...common, date1: '29daysAgo', dimensions: 'ym:s:searchEngineName', metrics: 'ym:s:visits,ym:s:users', sort: '-ym:s:visits', limit: '50' });
  const utmUrl = withParams(base, { ...common, date1: '29daysAgo', dimensions: 'ym:s:lastSignUTMSource,ym:s:lastSignUTMMedium,ym:s:lastSignUTMCampaign', metrics: 'ym:s:visits,ym:s:users,ym:s:bounceRate,ym:s:pageDepth,ym:s:avgVisitDurationSeconds,ym:s:anyGoalReaches', sort: '-ym:s:visits', limit: '300' });
  const phraseUrl = withParams(base, { ...common, date1: '29daysAgo', dimensions: 'ym:s:lastSignSearchEngineRootName,ym:s:lastSignSearchPhrase', metrics: 'ym:s:visits,ym:s:users,ym:s:bounceRate,ym:s:pageDepth,ym:s:avgVisitDurationSeconds', sort: '-ym:s:visits', limit: '200' });

  const results = await Promise.allSettled([
    apiGet(dailyUrl, headers), apiGet(sourceUrl, headers), apiGet(pageUrl, headers),
    apiGet(deviceUrl, headers), apiGet(regionUrl, headers), apiGet(engineUrl, headers), apiGet(utmUrl, headers), apiGet(phraseUrl, headers)
  ]);
  const dailyRes = requiredResult(results[0], 'дневная статистика Метрики');
  const sourceRes = optionalResult(results[1]);
  const pageRes = optionalResult(results[2]);
  const deviceRes = optionalResult(results[3]);
  const regionRes = optionalResult(results[4]);
  const engineRes = optionalResult(results[5]);
  const utmRes = optionalResult(results[6]);
  const phraseRes = optionalResult(results[7]);

  // Preserve confirmed zeros and distinguish them from unavailable goal reporting.
  const dailyGoalMap=new Map(),formDates=[],emailDates=[];
  let goalDailyError=null;
  if(selected.length){
    const goalMetrics=selected.map(g=>`ym:s:goal${g.id}reaches`);
    const report=await apiGet(withParams(base,{...common,dimensions:'ym:s:date',metrics:goalMetrics.join(','),limit:'400'}),headers)
      .catch(e=>{goalDailyError=String(e?.message||e);return null;});
    if(report&&Array.isArray(report.data)&&report.data.length){
      for(const row of report.data){
        const date=String(dimensionName(row.dimensions?.[0])||'').slice(0,10);
        if(!/^\d{4}-\d{2}-\d{2}$/.test(date))continue;
        const extra={formSubmits:null,emailClicks:null};
        selected.forEach((g,i)=>{
          const raw=row.metrics?.[i],value=raw===null||raw===undefined?NaN:Number(raw);
          if(!Number.isFinite(value))return;
          if(primaryGoals.form&&String(g.id)===String(primaryGoals.form.id)){extra.formSubmits=value;formDates.push(date);}
          if(primaryGoals.email&&String(g.id)===String(primaryGoals.email.id)){extra.emailClicks=value;emailDates.push(date);}
        });
        dailyGoalMap.set(date,extra);
      }
      await writeIntegrationCache(env,'metrika_goal_coverage',{
        counterId:String(counterId),
        formGoalId:primaryGoals.form?String(primaryGoals.form.id):null,
        emailGoalId:primaryGoals.email?String(primaryGoals.email.id):null,
        fetchedAt:new Date().toISOString(),
        dataLagSeconds:Number.isFinite(Number(report.data_lag))?Number(report.data_lag):null,
        formDates:[...new Set(formDates)],emailDates:[...new Set(emailDates)]
      },0);
    }else if(!goalDailyError)goalDailyError='API не вернул статистику выбранных целей';
  }else goalDailyError=goalsInfoError||'Нет выбранных целей';
  // Re-fetch the most recent 14 calendar days separately. A year-long grouped
  // report may omit recent dates when the API limits or sorts returned rows.
  // Never treat a missing metric/day as zero.
  let recentGoalError=null,recentGoalDays=0;
  if(selected.length){
    const recentMetrics=selected.map(g=>`ym:s:goal${g.id}reaches`);
    try{
      const latest=await apiGet(withParams(base,{
        ids:counterId,date1:'13daysAgo',date2:'today',accuracy:'full',lang:'ru',
        dimensions:'ym:s:date',metrics:recentMetrics.join(','),sort:'ym:s:date',limit:'100'
      }),headers);
      if(!Array.isArray(latest.data)) throw new Error('В коротком отчёте отсутствует массив data');
      for(const row of latest.data){
        const date=String(dimensionName(row.dimensions?.[0])||'').slice(0,10);
        if(!/^\d{4}-\d{2}-\d{2}$/.test(date))continue;
        const previous=dailyGoalMap.get(date)||{formSubmits:null,emailClicks:null};
        let updated=false;
        selected.forEach((g,i)=>{
          const raw=row.metrics?.[i],value=raw===null||raw===undefined?NaN:Number(raw);
          if(!Number.isFinite(value))return;
          if(primaryGoals.form&&String(g.id)===String(primaryGoals.form.id)){
            previous.formSubmits=value;formDates.push(date);updated=true;
          }
          if(primaryGoals.email&&String(g.id)===String(primaryGoals.email.id)){
            previous.emailClicks=value;emailDates.push(date);updated=true;
          }
        });
        if(updated){dailyGoalMap.set(date,previous);recentGoalDays++;}
      }
      if(!latest.data.length)recentGoalError='За последние 14 дней API не вернул ни одной строки целей';
    }catch(error){recentGoalError=String(error?.message||error).slice(0,220);}
  }
  const batchdaily=[];
  for (const row of dailyRes.data || []) {
    const date = dimensionName(row.dimensions?.[0]);
    const m = row.metrics || [];
    if (!date) continue;
    const extra = dailyGoalMap.get(String(date).slice(0,10)) || { emailClicks: null, formSubmits: null };
    batchdaily.push(env.DB.prepare(`INSERT INTO daily_site_metrics(date,visits,users,pageviews,bounce_rate,depth,duration,conversions,new_visitors,email_clicks,form_submits,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(date) DO UPDATE SET visits=excluded.visits,users=excluded.users,pageviews=excluded.pageviews,bounce_rate=excluded.bounce_rate,depth=excluded.depth,duration=excluded.duration,conversions=excluded.conversions,new_visitors=excluded.new_visitors,email_clicks=COALESCE(excluded.email_clicks,daily_site_metrics.email_clicks),form_submits=COALESCE(excluded.form_submits,daily_site_metrics.form_submits),updated_at=CURRENT_TIMESTAMP`)
      .bind(date,num(m[0]),num(m[1]),num(m[2]),num(m[3]),num(m[4]),num(m[5]),num(m[7]),num(m[6]),extra.emailClicks,extra.formSubmits));
  }

  await flushD1(batchdaily);
  // Update recent days even if they were absent from the year-long traffic result.
  // This changes only goal columns of existing daily rows.
  const goalUpdates=[];
  const now=new Date(),earliest=new Date(now);earliest.setUTCDate(earliest.getUTCDate()-13);
  const earliestDate=dateOnly(earliest);
  for(const [date,metrics] of dailyGoalMap.entries()){
    if(date<earliestDate||date>dateOnly(now))continue;
    if(metrics.formSubmits==null&&metrics.emailClicks==null)continue;
    goalUpdates.push(env.DB.prepare(
      'UPDATE daily_site_metrics SET form_submits=COALESCE(?,form_submits),email_clicks=COALESCE(?,email_clicks) WHERE date=?'
    ).bind(metrics.formSubmits,metrics.emailClicks,date));
  }
  await flushD1(goalUpdates);
  const periodKey = dateOnly(new Date());
  if ((sourceRes.data || []).length) await replaceDimensionTable(env, 'traffic_sources', periodKey, sourceRes.data || [], async (row) => {
    const m = row.metrics || []; return [dimensionName(row.dimensions?.[0]) || 'Прочее', num(m[0]), num(m[1]), num(m[2]), num(m[3])];
  });
  const batchpages=[];
  if ((pageRes.data || []).length) batchpages.push(env.DB.prepare('DELETE FROM landing_pages WHERE period_key=?').bind(periodKey));
  for (const row of pageRes.data || []) {
    const page = dimensionName(row.dimensions?.[0]); const m = row.metrics || []; if (!page) continue;
    batchpages.push(env.DB.prepare(`INSERT INTO landing_pages(period_key,page,title,visits,users,bounce,depth,duration,conversions,updated_at) VALUES(?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)`)
      .bind(periodKey,page,page,num(m[0]),num(m[1]),num(m[2]),num(m[3]),num(m[4]),num(m[5])));
  }

  await flushD1(batchpages);
  // Частичный сбой одного среза Метрики не должен стирать последний успешный результат из D1.
  if ((deviceRes.data || []).length) await replaceSimpleDimension(env, 'device_stats', periodKey, deviceRes.data || []);
  if ((regionRes.data || []).length) await replaceSimpleDimension(env, 'region_stats', periodKey, regionRes.data || []);
  if ((engineRes.data || []).length) await replaceSimpleDimension(env, 'search_engines', periodKey, engineRes.data || []);

  const batchutm=[];
  if ((utmRes.data || []).length) batchutm.push(env.DB.prepare('DELETE FROM utm_stats WHERE period_key=?').bind(periodKey));
  for (const row of utmRes.data || []) {
    const source = dimensionName(row.dimensions?.[0]) || '(не задано)';
    const medium = dimensionName(row.dimensions?.[1]) || '(не задано)';
    const campaign = dimensionName(row.dimensions?.[2]) || '(не задано)';
    const m = row.metrics || [];
    if (source === '(не задано)' && medium === '(не задано)' && campaign === '(не задано)') continue;
    batchutm.push(env.DB.prepare(`INSERT INTO utm_stats(period_key,source,medium,campaign,visits,users,bounce,depth,duration,conversions) VALUES(?,?,?,?,?,?,?,?,?,?)`)
      .bind(periodKey,source,medium,campaign,num(m[0]),num(m[1]),num(m[2]),num(m[3]),num(m[4]),num(m[5])));
  }

  await flushD1(batchutm);
  const batchphrases=[];
  if ((phraseRes.data || []).length) batchphrases.push(env.DB.prepare('DELETE FROM search_phrases WHERE period_key=?').bind(periodKey));
  for (const row of phraseRes.data || []) {
    const engine = dimensionName(row.dimensions?.[0]) || 'Поиск';
    const phrase = dimensionName(row.dimensions?.[1]) || '';
    const m = row.metrics || [];
    if (!phrase) continue;
    batchphrases.push(env.DB.prepare(`INSERT INTO search_phrases(period_key,engine,phrase,visits,users,bounce,depth,duration) VALUES(?,?,?,?,?,?,?,?)`)
      .bind(periodKey,engine,phrase,num(m[0]),num(m[1]),num(m[2]),num(m[3]),num(m[4])));
  }

  await flushD1(batchphrases);
  const batchGoals=[];
  if (classified.length) batchGoals.push(env.DB.prepare('DELETE FROM metrika_goals WHERE period_key=?').bind(periodKey));
  const cutoff30 = new Date(); cutoff30.setHours(0,0,0,0); cutoff30.setDate(cutoff30.getDate()-29);
  const totalVisits = num(sourceRes.totals?.[0]) || (dailyRes.data || []).filter(r => { const d=dimensionName(r.dimensions?.[0]); return d && new Date(`${d}T12:00:00`) >= cutoff30; }).reduce((a,r)=>a+num(r.metrics?.[0]),0);
  for (const chunk of chunks(classified, 20)) {
    if (!chunk.length) continue;
    const metrics = chunk.map(g => `ym:s:goal${g.id}reaches`).join(',');
    const report = await apiGet(withParams(base, { ids: counterId, date1: '29daysAgo', date2: 'today', accuracy: 'full', metrics }), headers).catch(() => ({ totals: [] }));
    for (let i = 0; i < chunk.length; i++) {
      const g = chunk[i]; const reaches = num(report.totals?.[i]); const conv = totalVisits ? reaches / totalVisits * 100 : 0;
      batchGoals.push(env.DB.prepare(`INSERT INTO metrika_goals(period_key,goal_id,name,type,category,reaches,visits,conversion_rate) VALUES(?,?,?,?,?,?,?,?)`)
        .bind(periodKey,String(g.id),String(g.name || `Цель ${g.id}`),String(g.type || ''),g.category || 'other',reaches,totalVisits,conv));
    }
  }

  await flushD1(batchGoals);

  for (const periodDays of [7,30,90]) {
    const aggregate = await apiGet(withParams(base, { ids: counterId, date1: `${periodDays-1}daysAgo`, date2: 'today', accuracy: 'full', metrics: dailyMetrics.join(',') }), headers).catch(() => null);
    if (!aggregate) continue;
    const t = aggregate.totals || [];
    const cutoff = new Date(); cutoff.setHours(0,0,0,0); cutoff.setDate(cutoff.getDate()-(periodDays-1));
    let emailClicks=0, formSubmits=0;
    for (const [date, extra] of dailyGoalMap.entries()) { const d=new Date(`${date}T12:00:00`); if(d>=cutoff){emailClicks+=num(extra.emailClicks);formSubmits+=num(extra.formSubmits);} }
    await env.DB.prepare(`INSERT INTO site_period_summary(period_days,visits,users,pageviews,bounce_rate,depth,duration,new_visitors,conversions,email_clicks,form_submits,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(period_days) DO UPDATE SET visits=excluded.visits,users=excluded.users,pageviews=excluded.pageviews,bounce_rate=excluded.bounce_rate,depth=excluded.depth,duration=excluded.duration,new_visitors=excluded.new_visitors,conversions=excluded.conversions,email_clicks=excluded.email_clicks,form_submits=excluded.form_submits,updated_at=CURRENT_TIMESTAMP`)
      .bind(periodDays,num(t[0]),num(t[1]),num(t[2]),num(t[3]),num(t[4]),num(t[5]),num(t[6]),num(t[7]),emailClicks,formSubmits).run();
  }

  const trafficDates=[...new Set((dailyRes.data||[]).map(r=>String(dimensionName(r.dimensions?.[0])||'').slice(0,10)).filter(Boolean))];
  const knownFormDates=new Set(formDates);
  const knownFormDays=trafficDates.filter(date=>knownFormDates.has(date)).length;
  const partial=Boolean(goalsInfoError||goalDailyError||recentGoalError||!primaryGoals.form||knownFormDays<trafficDates.length);
  const note=`Метрика: ${trafficDates.length} дней трафика, ${goals.length} целей, достоверная статистика формы за ${knownFormDays}/${trafficDates.length} дней. Основная цель: ${primaryGoals.form?.name||'не выбрана'} (ID ${primaryGoals.form?.id||'—'}).`+
     ` Последние 14 дней: ${recentGoalDays} дат с данными целей.`+
     (goalDailyError?` Ошибка годового отчёта целей: ${goalDailyError.slice(0,160)}`:'')+
     (recentGoalError?` Ошибка короткого отчёта: ${recentGoalError}`:'');
  await logSync(env,'metrika',partial?'partial':'ok',note);
  return {message:note,partial};
}

function classifyGoal(goal) {
  const type = String(goal?.type || '').toLowerCase();
  const name = String(goal?.name || '').toLowerCase();
  if (type === 'email' || /(e-?mail|почт|mailto)/i.test(name)) return 'email';
  if (/(отправ|заяв|форм|обратн.{0,8}связ|request|application|lead|заказ.{0,8}звон)/i.test(name)) return 'form';
  return 'other';
}


async function resolvePrimaryGoals(env, goals) {
  const settings = await getAppSettings(env);
  const byId = new Map((goals || []).map(g => [String(g.id), g]));
  const scoreForm = g => {
    const n=String(g?.name||'').toLowerCase(),t=String(g?.type||'').toLowerCase(); let s=0;
    if (g?.category==='form') s+=20;
    if (/отправка формы|форма отправлена|успешн.{0,10}форм/i.test(n)) s+=100;
    if (/заявк|обратн.{0,8}связ|lead/i.test(n)) s+=55;
    if (/автоцель/i.test(n)) s+=15;
    if (t==='form') s+=30;
    if (/заказ звон|клик|телефон|email|почт/i.test(n)) s-=50;
    return s;
  };
  const scoreEmail = g => {
    const n=String(g?.name||'').toLowerCase(),t=String(g?.type||'').toLowerCase(); let s=0;
    if (g?.category==='email') s+=30;
    if (/клик.{0,10}(по )?e-?mail|mailto|электронн.{0,10}почт/i.test(n)) s+=100;
    if (t==='email') s+=70;
    if (/отправ|заяв|форм/i.test(n)) s-=40;
    return s;
  };
  const pick=(category,settingKey,scoreFn)=>{
    const configured=String(settings[settingKey]||'');
    if(configured&&byId.has(configured)) return byId.get(configured);
    const candidates=(goals||[]).filter(g=>g.category===category).map(g=>({g,s:scoreFn(g)})).filter(x=>x.s>0).sort((a,b)=>b.s-a.s);
    return candidates[0]?.g || null;
  };
  const form=pick('form','primary_form_goal_id',scoreForm);
  const email=pick('email','primary_email_goal_id',scoreEmail);
  if(!settings.primary_form_goal_id&&form) await setAppSetting(env,'primary_form_goal_id',String(form.id));
  if(!settings.primary_email_goal_id&&email) await setAppSetting(env,'primary_email_goal_id',String(email.id));
  return {form,email};
}

async function replaceDimensionTable(env, table, periodKey, rows, mapper) {
  const statements=[env.DB.prepare(`DELETE FROM ${table} WHERE period_key=?`).bind(periodKey)];
  for (const row of rows) {
    const x = await mapper(row); if (!x?.[0]) continue;
    statements.push(env.DB.prepare(`INSERT INTO ${table}(period_key,name,visits,users,bounce,conversions) VALUES(?,?,?,?,?,?)`).bind(periodKey,...x));
  }
  for(const group of chunks(statements,60)) await env.DB.batch(group);
}
async function replaceSimpleDimension(env, table, periodKey, rows) {
  const statements=[env.DB.prepare(`DELETE FROM ${table} WHERE period_key=?`).bind(periodKey)];
  for (const row of rows) {
    const name = dimensionName(row.dimensions?.[0]); if (!name) continue;
    statements.push(env.DB.prepare(`INSERT INTO ${table}(period_key,name,visits,users) VALUES(?,?,?,?)`).bind(periodKey,name,num(row.metrics?.[0]),num(row.metrics?.[1])));
  }
  for(const group of chunks(statements,60)) await env.DB.batch(group);
}

/* -------------------- YANDEX WEBMASTER -------------------- */

// Read-only diagnostic; returns aggregate counts and time ranges, never credentials or query text.
async function webmasterSearchDiagnostics(env) {
  if (!env.YANDEX_TOKEN) return json({error:'YANDEX_TOKEN не настроен'},400);
  const headers={Authorization:`OAuth ${env.YANDEX_TOKEN}`};
  const user=await apiGet('https://api.webmaster.yandex.net/v4/user',headers);
  const uid=user.user_id||user.userId;
  if(!uid) return json({error:'Вебмастер не вернул user_id'},502);
  const hostId=await resolveWebmasterHostId(env,headers,uid);
  const root=`https://api.webmaster.yandex.net/v4/user/${uid}/hosts/${encodeURIComponent(hostId)}`;
  const end=new Date(),start=new Date(end);start.setUTCDate(start.getUTCDate()-29);
  const from=dateOnly(start),to=dateOnly(end);
  const popular=`${root}/search-queries/popular`;
  const indicators=['TOTAL_SHOWS','TOTAL_CLICKS','AVG_SHOW_POSITION','AVG_CLICK_POSITION'];
  const checks=[
    {name:'popular_30_days',url:withParams(popular,{order_by:'TOTAL_SHOWS',query_indicator:indicators,date_from:from,date_to:to,limit:500})},
    {name:'popular_default_week',url:withParams(popular,{order_by:'TOTAL_SHOWS',query_indicator:indicators,limit:500})},
    {name:'all_history_30_days',url:withParams(`${root}/search-queries/all/history`,{query_indicator:['TOTAL_SHOWS','TOTAL_CLICKS','AVG_SHOW_POSITION','AVG_CLICK_POSITION'],date_from:from,date_to:to})}
  ];
  const results=await Promise.all(checks.map(async ({name,url})=>{
    try{
      const data=await apiGet(url,headers);
      if(name.startsWith('popular'))return {name,ok:true,rows:Array.isArray(data.queries)?data.queries.length:null,
        count:Number.isFinite(Number(data.count))?Number(data.count):null,
        actualFrom:data.date_from||null,actualTo:data.date_to||null,
        sampleIndicatorKeys:Array.isArray(data.queries)&&data.queries[0]?Object.keys(data.queries[0].indicators||{}):[]};
      const indicators=data.indicators||{},shows=Array.isArray(indicators.TOTAL_SHOWS)?indicators.TOTAL_SHOWS:[],
        clicks=Array.isArray(indicators.TOTAL_CLICKS)?indicators.TOTAL_CLICKS:[];
      const toSeries=arr=>arr.map(x=>({date:String(x.date||'').slice(0,10),value:Number(x.value)}));
      const positionSeries=Array.isArray(indicators.AVG_SHOW_POSITION)?indicators.AVG_SHOW_POSITION:[];
      const clickPositionSeries=Array.isArray(indicators.AVG_CLICK_POSITION)?indicators.AVG_CLICK_POSITION:[];
      return {name,ok:true,daysWithShows:shows.length,daysWithClicks:clicks.length,
        impressions:shows.reduce((a,x)=>a+num(x.value),0),clicks:clicks.reduce((a,x)=>a+num(x.value),0),
        averagePosition:yandexWeightedPosition(toSeries(positionSeries),toSeries(shows)),
        averageClickPosition:yandexWeightedPosition(toSeries(clickPositionSeries),toSeries(clicks)),
        positionDays:positionSeries.length,clickPositionDays:clickPositionSeries.length,
        firstDay:shows[0]?.date||null,lastDay:shows[shows.length-1]?.date||null};
    }catch(e){return {name,ok:false,error:String(e?.message||e).slice(0,350)};}
  }));
  return json({site:env.SITE_URL||null,hostId,requestedFrom:from,requestedTo:to,checks:results});
}

async function syncWebmaster(env) {
  if (!env.YANDEX_TOKEN) throw new Error('Добавьте YANDEX_TOKEN в Cloudflare Runtime Secrets.');
  const headers = { Authorization: `OAuth ${env.YANDEX_TOKEN}` };
  const user = await apiGet('https://api.webmaster.yandex.net/v4/user', headers);
  const uid = user.user_id || user.userId;
  if (!uid) throw new Error('Вебмастер не вернул user_id. Проверьте OAuth-доступ webmaster:hostinfo.');
  const hostId = await resolveWebmasterHostId(env, headers, uid);
  await saveResolved(env, 'webmaster', hostId, env.SITE_URL || hostId);
  const host = encodeURIComponent(hostId);
  const root = `https://api.webmaster.yandex.net/v4/user/${uid}/hosts/${host}`;
  const end = new Date(), start = new Date(); start.setDate(start.getDate() - 29);
  const prevStart = new Date(); prevStart.setDate(prevStart.getDate() - 59);
  const prevEnd = new Date(); prevEnd.setDate(prevEnd.getDate() - 30);
  const historyStart = new Date(); historyStart.setDate(historyStart.getDate() - 364);
  const params = { order_by: 'TOTAL_SHOWS', query_indicator: ['TOTAL_SHOWS','TOTAL_CLICKS','AVG_SHOW_POSITION','AVG_CLICK_POSITION'], date_from: dateOnly(start), date_to: dateOnly(end), limit: '500' };

  const [current, prev, summary, diagnostics, indexHistory] = await Promise.all([
    apiGet(withParams(`${root}/search-queries/popular`, params), headers),
    apiGet(withParams(`${root}/search-queries/popular`, { ...params, date_from: dateOnly(prevStart), date_to: dateOnly(prevEnd) }), headers).catch(() => ({ queries: [] })),
    apiGet(`${root}/summary`, headers).catch(() => null),
    apiGet(`${root}/diagnostics`, headers).catch(() => ({ problems: {} })),
    apiGet(withParams(`${root}/search-urls/in-search/history`, { date_from: dateOnly(historyStart), date_to: dateOnly(end) }), headers).catch(() => ({ history: [] }))
  ]);

  // URL-level search visibility for product/catalog pages. This recreates the useful part of
  // Yandex Products «Видимость в Поиске» without a second token: impressions/clicks/CTR/position
  // come from Webmaster; post-click behaviour is joined with Metrica in the UI.
  // Product URL analytics is an optional extension; do not block core Webmaster synchronization
  // when the extension has not been implemented in this Worker build.
  const productUrlsAvailable = typeof fetchProductUrlAnalytics === 'function';
  const productUrlAnalytics = productUrlsAvailable ? await fetchProductUrlAnalytics(root, headers).catch(() => []) : [];
  await env.DB.prepare(`DELETE FROM product_search_daily WHERE date < date('now','-180 day')`).run().catch(()=>{});
  for (const row of productUrlAnalytics) {
    await env.DB.prepare(`INSERT INTO product_search_daily(url,date,popular_query,impressions,clicks,ctr,position,demand,updated_at) VALUES(?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(url,date) DO UPDATE SET popular_query=excluded.popular_query,impressions=excluded.impressions,clicks=excluded.clicks,ctr=excluded.ctr,position=excluded.position,demand=excluded.demand,updated_at=CURRENT_TIMESTAMP`)
      .bind(row.url,row.date,row.popularQuery||'',num(row.impressions),num(row.clicks),num(row.ctr),num(row.position),num(row.demand)).run();
  }

  const prevByText = new Map((prev.queries || []).map(q => [q.query_text, q]));
  // Empty popular-query responses must not erase the last known SEO search terms.
  if (Array.isArray(current.queries) && current.queries.length) {
    await env.DB.prepare('DELETE FROM seo_queries').run();
  }
  for (const q of current.queries || []) {
    const ind = q.indicators || {};
    const shows = num(ind.TOTAL_SHOWS), clicks = num(ind.TOTAL_CLICKS), position = num(ind.AVG_SHOW_POSITION), clickPosition = num(ind.AVG_CLICK_POSITION);
    const prevQ = prevByText.get(q.query_text), prevPos = num(prevQ?.indicators?.AVG_SHOW_POSITION);
    const delta = prevPos && position ? prevPos - position : 0;
    const ctr = shows ? clicks / shows * 100 : 0;
    await env.DB.prepare(`INSERT INTO seo_queries(query,shows,clicks,ctr,position,click_position,delta,updated_at) VALUES(?,?,?,?,?,?,?,CURRENT_TIMESTAMP)`)
      .bind(q.query_text,shows,clicks,ctr,position,clickPosition,delta).run();
  }

  if (summary) {
    const p = summary.site_problems || {};
    await env.DB.prepare(`INSERT INTO seo_summary(id,sqi,excluded_pages,searchable_pages,fatal,critical,possible,recommendation,updated_at) VALUES(1,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(id) DO UPDATE SET sqi=excluded.sqi,excluded_pages=excluded.excluded_pages,searchable_pages=excluded.searchable_pages,fatal=excluded.fatal,critical=excluded.critical,possible=excluded.possible,recommendation=excluded.recommendation,updated_at=CURRENT_TIMESTAMP`)
      .bind(num(summary.sqi),num(summary.excluded_pages_count),num(summary.searchable_pages_count),num(p.FATAL),num(p.CRITICAL),num(p.POSSIBLE_PROBLEM),num(p.RECOMMENDATION)).run();
  }

  await env.DB.prepare('DELETE FROM seo_problems').run();
  for (const [code, p] of Object.entries(diagnostics.problems || {})) {
    await env.DB.prepare(`INSERT INTO seo_problems(code,severity,state,last_update) VALUES(?,?,?,?)`)
      .bind(code,String(p?.severity || ''),String(p?.state || ''),String(p?.last_state_update || '')).run();
  }

  await env.DB.prepare('DELETE FROM seo_index_history').run();
  for (const item of indexHistory.history || []) {
    const date = String(item.date || '').slice(0,10); if (!date) continue;
    await env.DB.prepare(`INSERT INTO seo_index_history(date,pages_in_search) VALUES(?,?) ON CONFLICT(date) DO UPDATE SET pages_in_search=excluded.pages_in_search`)
      .bind(date,num(item.value)).run();
  }

  if (!(current.queries || []).length) {
    const rawCount=Number.isFinite(Number(current.count))?Number(current.count):'не указан';
    const dateInfo=[current.date_from||dateOnly(start),current.date_to||dateOnly(end)].join('–');
    const message=`Вебмастер: индексация и диагностика обновлены, но API popular вернул 0 запросов (count=${rawCount}; период=${dateInfo}). Ранее сохранённые запросы не удалены. Проверка: /api/webmaster/search-diagnostics`;
    await logSync(env,'webmaster','partial',message);
    return {message,partial:true};
  }

  await logSync(env, 'webmaster', 'ok', `Вебмастер: ${current.queries?.length || 0} запросов, ${Object.keys(diagnostics.problems || {}).length} диагностик; товарные URL: ${productUrlsAvailable ? productUrlAnalytics.length + ' дневных строк' : 'дополнительная аналитика пока недоступна'}`);
  return { message: `Вебмастер обновлён: ${current.queries?.length || 0} запросов, индексация и диагностика загружены. ${productUrlsAvailable ? new Set(productUrlAnalytics.map(x=>x.url)).size + ' товарных URL.' : 'Дополнительная статистика товарных URL пока недоступна.'}` };
}


/* -------------------- YANDEX DIRECT -------------------- */

async function syncDirect(env) {
  if (!env.YANDEX_TOKEN) throw new Error('Добавьте YANDEX_TOKEN. Для Директа у этого OAuth-приложения также должен быть одобрен полный доступ к Direct API.');
  const headers = { 'Authorization': `Bearer ${env.YANDEX_TOKEN}`, 'Accept-Language': 'ru', 'Content-Type': 'application/json' };

  const campaignResponse = await fetch('https://api.direct.yandex.com/json/v501/campaigns', {
    method: 'POST', headers,
    body: JSON.stringify({ method: 'get', params: { SelectionCriteria: {}, FieldNames: ['Id','Name','State','Status','StatusPayment','Type'] } })
  });
  if (!campaignResponse.ok) {
    const detail = (await campaignResponse.text()).slice(0,700);
    if ([401,403].includes(campaignResponse.status)) {
      return syncDirectFromMetrika(env, `Direct API ${campaignResponse.status}: заявка на API ещё не одобрена или доступ не активирован`);
    }
    throw new Error(`Direct campaigns API ${campaignResponse.status}: ${detail}`);
  }
  const campaignJson = await campaignResponse.json();
  if (campaignJson.error) {
    const detail = campaignJson.error.error_detail || campaignJson.error.error_string || 'ошибка';
    if (/доступ|access|permission|authorization|авториза/i.test(String(detail))) return syncDirectFromMetrika(env, `Direct API: ${detail}`);
    throw new Error(`Direct campaigns: ${detail}`);
  }
  const campaigns = campaignJson.result?.Campaigns || [];

  await env.DB.prepare(`DELETE FROM ad_campaign_meta WHERE channel='Яндекс Директ'`).run();
  for (const c of campaigns) {
    await env.DB.prepare(`INSERT INTO ad_campaign_meta(channel,campaign_id,name,status,native_state,updated_at) VALUES('Яндекс Директ',?,?,?,?,CURRENT_TIMESTAMP)`)
      .bind(String(c.Id),String(c.Name || `Кампания ${c.Id}`),directStateRu(c.State),String(c.State || c.Status || '')).run();
  }

  const end = new Date(), start = new Date(); start.setDate(start.getDate() - 179);
  const dateFrom=dateOnly(start),dateTo=dateOnly(end);
  const reportBody = { params: {
    SelectionCriteria: { DateFrom: dateFrom, DateTo: dateTo },
    FieldNames: ['Date','CampaignId','CampaignName','Impressions','Clicks','Ctr','Cost','AvgCpc','Conversions','ConversionRate','CostPerConversion','BounceRate','AvgPageviews'],
    ReportName: `CSMarketing-CampaignPerformance-${dateFrom}-${dateTo}`,
    ReportType: 'CAMPAIGN_PERFORMANCE_REPORT', DateRangeType: 'CUSTOM_DATE', Format: 'TSV', IncludeVAT: 'YES', IncludeDiscount: 'YES'
  }};
  const reportHeaders = { ...headers, 'returnMoneyInMicros': 'false', 'processingMode':'auto', 'skipReportHeader':'true', 'skipReportSummary':'true' };
  let res=null;
  for(let attempt=0;attempt<4;attempt++){
    res=await fetch('https://api.direct.yandex.com/json/v501/reports',{method:'POST',headers:reportHeaders,body:JSON.stringify(reportBody)});
    if(res.status!==201&&res.status!==202) break;
    const retryIn=Math.max(1,Number(res.headers.get('retryIn')||60));
    if(retryIn>4||attempt===3){
      await logSync(env,'direct','pending',`Директ: ${campaigns.length} кампаний найдены. Офлайн-отчёт формируется, повтор через ${retryIn} с.`);
      return {message:`Яндекс Директ подключён: ${campaigns.length} кампаний и их статусы уже получены. Статистический отчёт поставлен в очередь; при следующем обновлении приложение повторит ТОТ ЖЕ запрос и заберёт готовый отчёт автоматически.`,pending:true,campaigns:campaigns.length,retryIn};
    }
    await new Promise(r=>setTimeout(r,retryIn*1000));
  }
  if (!res?.ok) { const detail=(await res.text()).slice(0,500); if([401,403].includes(res.status)) return syncDirectFromMetrika(env, `Direct Reports API ${res.status}`); throw new Error(`Direct Reports API ${res.status}: ${detail}`); }
  const rows = parseDirectTsv(await res.text());
  await env.DB.prepare(`DELETE FROM ad_campaign_daily WHERE channel='Яндекс Директ'`).run();
  const metaById = new Map(campaigns.map(c => [String(c.Id), c]));
  for (const r of rows) {
    const id = String(r.CampaignId || ''); if (!id || !r.Date) continue;
    const c = metaById.get(id);
    const name = r.CampaignName || c?.Name || `Кампания ${id}`;
    await env.DB.prepare(`INSERT INTO ad_campaign_daily(channel,campaign_id,name,date,impressions,clicks,spend,conversions,bounce_rate,avg_pageviews) VALUES('Яндекс Директ',?,?,?,?,?,?,?,?,?)
      ON CONFLICT(channel,campaign_id,date) DO UPDATE SET name=excluded.name,impressions=excluded.impressions,clicks=excluded.clicks,spend=excluded.spend,conversions=excluded.conversions,bounce_rate=excluded.bounce_rate,avg_pageviews=excluded.avg_pageviews`)
      .bind(id,name,r.Date,num(r.Impressions),num(r.Clicks),num(r.Cost),num(r.Conversions),num(r.BounceRate),num(r.AvgPageviews)).run();
  }
  await logSync(env,'direct','ok',`Директ: ${campaigns.length} кампаний, ${rows.length} строк статистики`);
  return { message: `Яндекс Директ обновлён: ${campaigns.length} кампаний, ${rows.length} дневных строк. Расходы берутся только из API.` };
}


async function syncDirectFromMetrika(env, reason='Direct API недоступен') {
  const headers = { Authorization: `OAuth ${env.YANDEX_TOKEN}` };
  const counterId = await resolveMetrikaCounterId(env, headers);
  const goalsInfo = await apiGet(`https://api-metrika.yandex.net/management/v1/counter/${encodeURIComponent(counterId)}/goals`, headers).catch(()=>({goals:[]}));
  const classified=(goalsInfo.goals||[]).filter(g=>g?.status!=='DELETED').map(g=>({...g,category:classifyGoal(g)}));
  const primary=await resolvePrimaryGoals(env,classified);
  const goalMetric=primary.form ? `ym:ad:goal${primary.form.id}reaches` : 'ym:ad:anyGoalReaches';
  const clientsData = await apiGet(withParams('https://api-metrika.yandex.net/management/v1/clients',{counters:counterId}),headers).catch(()=>({clients:[]}));
  const directLogins = (clientsData.clients||[]).map(x=>String(x.chief_login||'').trim()).filter(Boolean);
  if (!directLogins.length) throw new Error(`${reason}. Метрика не вернула ни одного доступного логина Директа для счётчика ${counterId}. Проверьте связь Метрики с рекламным кабинетом.`);
  const url=withParams('https://api-metrika.yandex.net/stat/v1/data/bytime',{
    ids:counterId,date1:'364daysAgo',date2:'today',group:'day',accuracy:'full',lang:'ru',currency:'RUB',top_keys:'30',
    direct_client_logins:directLogins.join(','),
    dimensions:'ym:ad:lastSignDirectOrder',
    metrics:`ym:ad:clicks,ym:ad:RUBConvertedAdCost,${goalMetric},ym:ad:bounceRate,ym:ad:pageDepth`
  });
  const report=await apiGet(url,headers);
  const intervals=Array.isArray(report.time_intervals)?report.time_intervals:[];
  await env.DB.prepare(`DELETE FROM ad_campaign_meta WHERE channel='Яндекс Директ'`).run();
  await env.DB.prepare(`DELETE FROM ad_campaign_daily WHERE channel='Яндекс Директ'`).run();
  let rows=0;
  for(const item of report.data||[]){
    const dim=item.dimensions?.[0]||{}; const id=String(dim.id||await shortHash(dim.name||'direct')); const name=String(dim.name||`Кампания ${id}`);
    const metrics=item.metrics||[]; const clicks=metrics[0]||[], costs=metrics[1]||[], convs=metrics[2]||[], bounce=metrics[3]||[], depth=metrics[4]||[];
    let recent=false;
    for(let i=0;i<Math.max(clicks.length,costs.length,convs.length);i++){
      const date=String(intervals[i]?.[0]||'').slice(0,10); if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const c=num(clicks[i]),sp=num(costs[i]),cv=num(convs[i]); if(c||sp||cv) rows++;
      const age=(Date.now()-new Date(`${date}T12:00:00Z`).getTime())/86400000; if(age<=7&&(c||sp))recent=true;
      await env.DB.prepare(`INSERT INTO ad_campaign_daily(channel,campaign_id,name,date,impressions,clicks,spend,conversions,bounce_rate,avg_pageviews) VALUES('Яндекс Директ',?,?,?,?,?,?,?,?,?)
        ON CONFLICT(channel,campaign_id,date) DO UPDATE SET name=excluded.name,clicks=excluded.clicks,spend=excluded.spend,conversions=excluded.conversions,bounce_rate=excluded.bounce_rate,avg_pageviews=excluded.avg_pageviews`)
        .bind(id,name,date,0,c,sp,cv,num(bounce[i]),num(depth[i])).run();
    }
    await env.DB.prepare(`INSERT INTO ad_campaign_meta(channel,campaign_id,name,status,native_state,updated_at) VALUES('Яндекс Директ',?,?,?,?,CURRENT_TIMESTAMP)`)
      .bind(id,name,recent?'active':'unknown','METRIKA_FALLBACK').run();
  }
  const msg=`Яндекс Директ: прямой API пока недоступен (${reason}). Через Метрику (${directLogins.join(', ')}) загружены реальные клики, расходы и цели из отчёта «Директ, расходы»: ${report.data?.length||0} кампаний, ${rows} дневных строк. Показы и нативный статус появятся после одобрения Direct API.`;
  await logSync(env,'direct','partial',msg);
  return {message:msg,fallback:true};
}

function directStateRu(state) {
  const s = String(state || '').toUpperCase();
  if (s === 'ON') return 'active';
  if (s === 'SUSPENDED') return 'suspended';
  if (s === 'OFF') return 'inactive';
  if (['ENDED','ARCHIVED','CONVERTED'].includes(s)) return 'ended';
  return String(state || 'unknown');
}

/* -------------------- VK ADS -------------------- */

async function syncVkAds(env) {
  if (!env.VK_ADS_TOKEN && !(env.VK_ADS_CLIENT_ID && env.VK_ADS_CLIENT_SECRET)) {
    throw new Error('Добавьте VK_ADS_CLIENT_ID и VK_ADS_CLIENT_SECRET в Cloudflare Runtime Variables/Secrets. Access token приложение получает само.');
  }
  // Проверяем именно рекламный OAuth отдельно от VK-сообщества.
  const accountInfo = await vkAdsGet(env, 'https://ads.vk.com/api/v3/user.json').catch(() => null);
  const budgetInfo = await vkAdsGet(env, 'https://ads.vk.com/api/v2/budget.json').catch(() => null);

  const campaigns = [];
  for (let offset = 0; offset < 1000; offset += 50) {
    const page = await vkAdsGet(env, withParams('https://ads.vk.com/api/v2/ad_plans.json', { limit: 50, offset, fields: 'id,name,status' }));
    const items = Array.isArray(page?.items) ? page.items : Array.isArray(page) ? page : [];
    campaigns.push(...items);
    if (items.length < 50 || (Number(page?.count) && campaigns.length >= Number(page.count))) break;
  }

  await env.DB.prepare(`DELETE FROM ad_campaign_meta WHERE channel='VK Реклама'`).run();
  for (const c of campaigns) {
    if (!c?.id) continue;
    await env.DB.prepare(`INSERT INTO ad_campaign_meta(channel,campaign_id,name,status,native_state,updated_at) VALUES('VK Реклама',?,?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(channel,campaign_id) DO UPDATE SET name=excluded.name,status=excluded.status,native_state=excluded.native_state,updated_at=CURRENT_TIMESTAMP`)
      .bind(String(c.id), String(c.name || `Кампания ${c.id}`), vkAdsState(c.status), String(c.status || '')).run();
  }

  const end = new Date(), start = new Date(); start.setDate(start.getDate() - 364);
  const ids = campaigns.map(c => c?.id).filter(Boolean).map(String);
  const allRows = [];
  for (const group of chunks(ids, 200)) {
    if (!group.length) continue;
    const url = withParams('https://ads.vk.com/api/v2/statistics/ad_plans/day.json', {
      id: group.join(','), date_from: dateOnly(start), date_to: dateOnly(end), metrics: 'base'
    });
    const payload = await vkAdsGet(env, url).catch(err => ({ __error: err.message }));
    if (payload?.__error) {
      await logSync(env, 'vkads', 'partial', `Кампании загружены, статистика VK Ads недоступна: ${payload.__error.slice(0,350)}`);
      return { message: `VK Реклама: загружено ${campaigns.length} кампаний. Статистика пока не загрузилась; статусы кампаний уже сохранены.` };
    }
    allRows.push(...extractVkStatsRows(payload));
  }

  await env.DB.prepare(`DELETE FROM ad_campaign_daily WHERE channel='VK Реклама'`).run();
  const names = new Map(campaigns.map(c => [String(c.id), String(c.name || `Кампания ${c.id}`)]));
  for (const r of allRows) {
    if (!r.id || !r.date) continue;
    await env.DB.prepare(`INSERT INTO ad_campaign_daily(channel,campaign_id,name,date,impressions,clicks,spend,conversions) VALUES('VK Реклама',?,?,?,?,?,?,?)
      ON CONFLICT(channel,campaign_id,date) DO UPDATE SET name=excluded.name,impressions=excluded.impressions,clicks=excluded.clicks,spend=excluded.spend,conversions=excluded.conversions`)
      .bind(String(r.id), names.get(String(r.id)) || `Кампания ${r.id}`, r.date, num(r.impressions), num(r.clicks), num(r.spend), num(r.conversions)).run();
  }
  const accountLabel = String(accountInfo?.username || accountInfo?.email || accountInfo?.id || '').trim();
  const budgetValue = num(budgetInfo?.balance ?? budgetInfo?.budget ?? budgetInfo?.available ?? budgetInfo?.amount);
  const extra = [accountLabel && `кабинет ${accountLabel}`, budgetValue ? `доступный бюджет ${budgetValue.toFixed(2)} ₽` : ''].filter(Boolean).join(', ');
  await logSync(env, 'vkads', 'ok', `VK Реклама: ${campaigns.length} кампаний, ${allRows.length} дневных строк${extra ? `, ${extra}` : ''}. OAuth-токен обновляется автоматически.`);
  return { message: `VK Реклама обновлена отдельно от сообщества: ${campaigns.length} кампаний, ${allRows.length} строк статистики${extra ? `; ${extra}` : ''}. Временный access token управляется приложением автоматически.` };
}

async function getVkAdsToken(env, force = false) {
  if (!(env.VK_ADS_CLIENT_ID && env.VK_ADS_CLIENT_SECRET)) {
    if (env.VK_ADS_TOKEN) return String(env.VK_ADS_TOKEN);
    throw new Error('VK Ads OAuth: отсутствуют VK_ADS_CLIENT_ID/VK_ADS_CLIENT_SECRET.');
  }
  if (!force) {
    const cached = await readIntegrationCache(env, 'vkads_oauth').catch(() => null);
    if (cached?.accessToken && num(cached.expiresAt) > Date.now() + 60_000) return String(cached.accessToken);
  }
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: String(env.VK_ADS_CLIENT_ID),
    client_secret: String(env.VK_ADS_CLIENT_SECRET)
  });
  const res = await fetch('https://ads.vk.com/api/v2/oauth2/token.json', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString()
  });
  const text = await res.text();
  let data = {}; try { data = JSON.parse(text); } catch {}
  if (!res.ok || !data.access_token) throw new Error(`VK Ads OAuth ${res.status}: ${data?.error?.message || data?.error_description || text.slice(0,400)}`);
  const ttl = Math.max(300, num(data.expires_in) || 86400);
  const record = { accessToken: String(data.access_token), expiresAt: Date.now() + ttl * 1000 };
  await writeIntegrationCache(env, 'vkads_oauth', record, record.expiresAt).catch(() => {});
  return record.accessToken;
}

async function vkAdsGet(env, url) {
  const run = async (force = false) => {
    const token = await getVkAdsToken(env, force);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, 'Accept-Language': 'ru' } });
    const text = await res.text();
    let data = {}; try { data = JSON.parse(text); } catch {}
    return { res, text, data };
  };
  let result = await run(false);
  if (result.res.status === 401 && env.VK_ADS_CLIENT_ID && env.VK_ADS_CLIENT_SECRET) {
    await deleteIntegrationCache(env, 'vkads_oauth').catch(() => {});
    result = await run(true);
  }
  if (!result.res.ok) throw new Error(`VK Ads API ${result.res.status}: ${result.data?.error?.message || result.data?.error_description || result.text.slice(0,400)}`);
  return result.data;
}

async function readIntegrationCache(env, key) {
  const row = await env.DB.prepare(`SELECT value_json AS valueJson,expires_at AS expiresAt FROM integration_cache WHERE cache_key=?`).bind(key).first();
  if (!row?.valueJson) return null;
  const value = JSON.parse(row.valueJson);
  if (row.expiresAt && !value.expiresAt) value.expiresAt = row.expiresAt;
  return value;
}
async function writeIntegrationCache(env, key, value, expiresAt = 0) {
  return env.DB.prepare(`INSERT INTO integration_cache(cache_key,value_json,expires_at,updated_at) VALUES(?,?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(cache_key) DO UPDATE SET value_json=excluded.value_json,expires_at=excluded.expires_at,updated_at=CURRENT_TIMESTAMP`)
    .bind(key, JSON.stringify(value), Math.round(num(expiresAt))).run();
}
async function deleteIntegrationCache(env, key) { return env.DB.prepare(`DELETE FROM integration_cache WHERE cache_key=?`).bind(key).run(); }

function vkAdsState(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'active') return 'active';
  if (s === 'blocked') return 'suspended';
  if (s === 'deleted') return 'ended';
  return s || 'unknown';
}

function extractVkStatsRows(payload) {
  const out = [];
  const items = Array.isArray(payload) ? payload : Array.isArray(payload?.items) ? payload.items : Array.isArray(payload?.data) ? payload.data : [];
  const pushRow = (parent, row) => {
    const id = row?.id ?? row?.object_id ?? row?.ad_plan_id ?? parent?.id ?? parent?.object_id ?? parent?.ad_plan_id;
    const date = String(row?.date ?? row?.day ?? row?.period ?? parent?.date ?? '').slice(0,10);
    const base = row?.base || row?.metrics?.base || row?.metrics || row || {};
    if (!id || !date) return;
    out.push({
      id: String(id), date,
      impressions: num(base.shows ?? base.impressions),
      clicks: num(base.clicks),
      spend: num(base.spent ?? base.spend ?? base.cost),
      conversions: num(base.conversions ?? base.goals ?? base.goal_reaches)
    });
  };
  for (const item of items) {
    const rows = item?.rows || item?.items || item?.data || item?.periods;
    if (Array.isArray(rows)) rows.forEach(r => pushRow(item, r)); else pushRow(item, item);
  }
  return out;
}


/* -------------------- VK COMMUNITY -------------------- */

async function getVkAppToken(env) {
  const clientId=String(env.VK_APP_ID||'').trim(), secret=String(env.VK_APP_SECRET||'').trim();
  if(!clientId||!secret) return '';
  const body=new URLSearchParams({client_id:clientId,client_secret:secret,v:'5.199',grant_type:'client_credentials'});
  const res=await fetch('https://oauth.vk.ru/access_token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:body.toString()});
  const text=await res.text(); let data={}; try{data=JSON.parse(text)}catch{}
  if(!res.ok||data?.error) throw new Error(data?.error_description||data?.error||`VK OAuth ${res.status}`);
  return String(data?.access_token||'').trim();
}

async function getVkReadCredential(env) {
  const direct = [
    ['VK_SERVICE_TOKEN', env.VK_SERVICE_TOKEN],
    ['VK_CLIENT_TOKEN', env.VK_CLIENT_TOKEN],
    ['VK_USER_TOKEN', env.VK_USER_TOKEN]
  ];
  for (const [source, value] of direct) {
    const token = String(value || '').trim();
    if (token) return { token, source };
  }
  if (env.VK_APP_ID && env.VK_APP_SECRET) {
    const token = await getVkAppToken(env).catch(() => '');
    if (token) return { token, source: 'VK_APP_ID + VK_APP_SECRET' };
  }
  return { token: '', source: '' };
}

function explainVkReadError(err) {
  const text = String(err?.message || err || '');
  if (/Group authorization failed|group auth|method is unavailable with group/i.test(text)) {
    return 'VK распознал переданный ключ как токен сообщества. Для wall.get нужен сервисный/клиентский либо пользовательский read-токен; VK_COMMUNITY_TOKEN здесь использовать нельзя.';
  }
  if (/User authorization failed|invalid access_token|access token|authorization failed|error 5/i.test(text)) {
    return `VK отклонил read-токен: ${text}`;
  }
  return `VK API для постов недоступен: ${text}`;
}

async function syncVkCommunity(env) {
  const communityToken = String(env.VK_COMMUNITY_TOKEN || '').trim();
  const readCredential = await getVkReadCredential(env);
  const readToken = readCredential.token;
  // Сообщество определяем read-токеном в первую очередь: сервисный токен умеет читать публичную группу,
  // а токен сообщества оставляем только как запасной вариант для идентификации и stats.get.
  const group = await resolveVkCommunityHybrid(env, readToken || communityToken);
  const groupId = group?.id ? String(group.id) : '';
  const groupScreen = String(group?.screen_name || vkScreenNameFromUrl(env.VK_COMMUNITY_URL || DEFAULT_SOCIAL_URLS.vk) || '').trim();
  const groupName = String(group?.name || groupScreen || 'VK-сообщество');
  if (groupId) await saveResolved(env, 'vksocial', groupId, groupName);

  // ВАЖНО: wall.get не вызывается с VK_COMMUNITY_TOKEN (group auth).
  // Читаем стену read-токеном. Если ID группы не удалось определить, используем domain.
  let posts = [];
  let postsSource = 'none';
  let postsNote = '';
  if (!readToken) postsNote = 'Read-токен VK не найден. Добавьте VK_SERVICE_TOKEN (поддерживается также VK_CLIENT_TOKEN или VK_USER_TOKEN). Публичный HTML остаётся только резервным источником.';
  if (readToken && (groupId || groupScreen)) {
    try {
      const params = groupId
        ? { owner_id: `-${groupId}`, count: 100, filter: 'owner', extended: 0 }
        : { domain: groupScreen, count: 100, filter: 'owner', extended: 0 };
      const wall = await vkApi('wall.get', params, readToken);
      posts = normalizeVkApiPosts(wall, { groupId, screen: groupScreen, followers: group?.members_count });
      postsSource = `vk-api:${readCredential.source || 'read-token'}`;
    } catch (err) {
      // Иногда groups.getById режется конкретным типом токена, а wall.get по domain работает.
      // Поэтому при наличии screen-name пробуем один дополнительный запрос именно по domain.
      if (groupScreen && groupId) {
        try {
          const wall = await vkApi('wall.get', { domain: groupScreen, count: 100, filter: 'owner', extended: 0 }, readToken);
          posts = normalizeVkApiPosts(wall, { groupId, screen: groupScreen, followers: group?.members_count });
          postsSource = `vk-api:${readCredential.source || 'read-token'}`;
        } catch (err2) {
          postsNote = explainVkReadError(err2);
        }
      } else {
        postsNote = explainVkReadError(err);
      }
    }
  }

  if (!posts.length) {
    try {
      posts = await fetchVkPublicPosts(env, group);
      if (posts.length) postsSource = 'public-web';
    } catch (err) {
      postsNote = postsNote || `Публичная страница VK не отдала посты: ${err?.message || err}`;
    }
  }

  if (posts.length) {
    await env.DB.prepare(`DELETE FROM social_posts WHERE channel='VK'`).run();
    for (const post of posts) {
      await env.DB.prepare(`INSERT INTO social_posts(channel,title,date,reach,views,reactions,comments,shares,clicks,followers,followers_delta,post_id,post_url,media_type,text_length,updated_at)
        VALUES('VK',?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
        ON CONFLICT(channel,title,date) DO UPDATE SET reach=excluded.reach,views=excluded.views,reactions=excluded.reactions,comments=excluded.comments,shares=excluded.shares,clicks=excluded.clicks,followers=excluded.followers,followers_delta=excluded.followers_delta,post_id=excluded.post_id,post_url=excluded.post_url,media_type=excluded.media_type,text_length=excluded.text_length,updated_at=CURRENT_TIMESTAMP`)
        .bind(post.title,post.date,num(post.reach),num(post.views),num(post.reactions),num(post.comments),num(post.shares),num(post.clicks),num(post.followers),num(post.followersDelta),String(post.postId||''),String(post.postUrl||''),String(post.mediaType||'text'),num(post.textLength)).run();
    }
  }

  // Group-level stats are independent from wall.get. If group auth allows stats.get, keep them.
  let statsRows = 0;
  let statsNote = '';
  if (communityToken && groupId) {
    const end = new Date();
    const start = new Date(); start.setDate(start.getDate() - 364);
    try {
      const stats = await vkApi('stats.get', {
        group_id: groupId,
        timestamp_from: Math.floor(start.getTime()/1000),
        timestamp_to: Math.floor((end.getTime()+86399000)/1000),
        interval: 'day',
        stats_groups: 'visitors,reach,activity'
      }, communityToken);
      await env.DB.prepare(`DELETE FROM social_channel_daily WHERE channel='VK'`).run();
      if (Array.isArray(stats)) {
        for (const row of stats) {
          const rawDate = row?.period_from ?? row?.timestamp_from ?? row?.date;
          const stamp = num(rawDate);
          const date = stamp > 1000000000 ? dateOnly(new Date(stamp * 1000)) : String(rawDate || '').slice(0,10);
          if (!date) continue;
          const visitorsBlock = row?.visitors || {};
          const reachBlock = row?.reach || {};
          const activity = row?.activity || {};
          const views = num(visitorsBlock.views ?? row?.views);
          const visitors = num(visitorsBlock.visitors ?? row?.visitors_count);
          const reach = num(reachBlock.reach ?? reachBlock.total_reach ?? row?.reach_count ?? (typeof row?.reach === 'number' ? row.reach : 0));
          const subscribersReach = num(reachBlock.reach_subscribers ?? reachBlock.subscribers_reach);
          const subscribed = num(activity.subscribed ?? visitorsBlock.subscribed ?? row?.subscribed);
          const unsubscribed = num(activity.unsubscribed ?? visitorsBlock.unsubscribed ?? row?.unsubscribed);
          const likes = num(activity.likes ?? row?.likes);
          const comments = num(activity.comments ?? row?.comments);
          const shares = num(activity.copies ?? activity.reposts ?? row?.shares);
          await env.DB.prepare(`INSERT INTO social_channel_daily(channel,date,views,visitors,reach,subscribers_reach,subscribed,unsubscribed,likes,comments,shares)
            VALUES('VK',?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(channel,date) DO UPDATE SET views=excluded.views,visitors=excluded.visitors,reach=excluded.reach,subscribers_reach=excluded.subscribers_reach,subscribed=excluded.subscribed,unsubscribed=excluded.unsubscribed,likes=excluded.likes,comments=excluded.comments,shares=excluded.shares`)
            .bind(date,views,visitors,reach,subscribersReach,subscribed,unsubscribed,likes,comments,shares).run();
          statsRows++;
        }
      }
    } catch (err) {
      statsNote = `Статистика сообщества недоступна: ${err?.message || err}`;
    }
  }

  const parts = [];
  if (posts.length) parts.push(`${posts.length} постов (${postsSource.startsWith('vk-api') ? `VK API · ${postsSource.split(':')[1] || 'read-token'}` : 'публичная страница'})`);
  else parts.push('посты не загружены');
  if (statsRows) parts.push(`${statsRows} дней статистики сообщества`);
  const details = [postsNote, statsNote].filter(Boolean).join(' ');
  const status = (posts.length || statsRows) ? (posts.length && statsRows ? 'ok' : 'partial') : 'partial';
  const message = `VK Контент: ${parts.join(', ')}.${details ? ` ${details}` : ''} VK Реклама синхронизируется отдельно и от этого блока не зависит.`;
  await logSync(env, 'vksocial', status, message);
  return { message };
}

function normalizeVkApiPosts(wall, ref = {}) {
  const items = Array.isArray(wall?.items) ? wall.items : [];
  const groupId = String(ref?.groupId || '').replace(/^-/,'');
  const screen = String(ref?.screen || '').trim();
  const followers = num(ref?.followers);
  return items.map(post => {
    const d = new Date(num(post?.date) * 1000);
    if (Number.isNaN(d.getTime())) return null;
    const text = String(post?.text || '').replace(/\s+/g, ' ').trim();
    const title = text ? text.slice(0, 140) : `Пост VK ${post?.id || post?.date}`;
    const attachments = Array.isArray(post?.attachments) ? post.attachments : [];
    const mediaType = attachments.some(a=>a?.type==='video') ? 'video' : attachments.some(a=>a?.type==='photo') ? 'image' : attachments.some(a=>a?.type==='poll') ? 'poll' : 'text';
    const ownerId = String(Math.abs(num(post?.owner_id || groupId)) || groupId || '');
    const postUrl = ownerId
      ? `https://vk.com/wall-${ownerId}_${post?.id}`
      : (screen ? `https://vk.com/${screen}?w=wall-${screen}_${post?.id}` : 'https://vk.com/');
    return {
      title, date: dateOnly(d), reach: 0, views: num(post?.views?.count), reactions: num(post?.likes?.count), comments: num(post?.comments?.count), shares: num(post?.reposts?.count), clicks: 0,
      followers, followersDelta: 0, postId: String(post?.id || ''), postUrl, mediaType, textLength: text.length
    };
  }).filter(Boolean);
}

async function resolveVkCommunityHybrid(env, token) {
  const explicitId = String(env.VK_GROUP_ID || '').replace(/^-/,'').trim();
  const explicitUrl = String(env.VK_COMMUNITY_URL || DEFAULT_SOCIAL_URLS.vk).trim();
  const screenFromUrl = vkScreenNameFromUrl(explicitUrl);

  if (token) {
    const candidates = [explicitId, screenFromUrl].filter(Boolean);
    for (const candidate of candidates) {
      const response = await vkApi('groups.getById', { group_ids: candidate, fields: 'members_count,screen_name' }, token).catch(() => null);
      const items = Array.isArray(response?.groups) ? response.groups : Array.isArray(response) ? response : [];
      if (items[0]?.id) return items[0];
    }
  }

  // Даже если groups.getById не прошёл, screen-name из публичного URL достаточно для wall.get?domain=...
  if (explicitId || screenFromUrl) return { id: explicitId || null, name: screenFromUrl || `VK ${explicitId}`, screen_name: screenFromUrl || '' };
  throw new Error('Не удалось определить VK-сообщество. Добавьте VK_GROUP_ID или VK_COMMUNITY_URL. Это не влияет на VK Рекламу.');
}

function vkScreenNameFromUrl(value) {
  if (!value) return '';
  try {
    const u = new URL(value.startsWith('http') ? value : `https://vk.com/${value.replace(/^\/+/, '')}`);
    return u.pathname.replace(/^\/+|\/+$/g,'').split('/')[0] || '';
  } catch { return String(value).replace(/^@|^https?:\/\/(?:m\.)?vk\.com\//i,'').split(/[/?#]/)[0]; }
}

async function fetchVkPublicPosts(env, group) {
  const screen = vkScreenNameFromUrl(env.VK_COMMUNITY_URL || DEFAULT_SOCIAL_URLS.vk) || String(group?.screen_name || '').trim();
  const groupId = String(group?.id || env.VK_GROUP_ID || '').replace(/^-/,'');
  const targets = [];
  if (screen) targets.push(`https://m.vk.com/${encodeURIComponent(screen)}`,`https://vk.com/${encodeURIComponent(screen)}`,`https://vk.ru/${encodeURIComponent(screen)}`);
  else if (groupId) targets.push(`https://m.vk.com/club${encodeURIComponent(groupId)}`,`https://vk.com/club${encodeURIComponent(groupId)}`);
  let lastError = '';
  for (const target of targets) {
    try {
      const res = await fetch(target, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36', 'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.6', Accept:'text/html,application/xhtml+xml' }, redirect: 'follow' });
      const html = await res.text();
      if (!res.ok) { lastError=`HTTP ${res.status}`; continue; }
      const structured = parseStructuredPublicPosts(html,{channel:'VK',baseUrl:res.url||target,maxPosts:100});
      const classic = parseVkPublicHtml(html, groupId, num(group?.members_count));
      const posts = classic.length ? classic : structured;
      if (posts.length) return posts.map(x=>({...x,followers:num(x.followers)||num(group?.members_count)}));
      if (/captcha|security check|login_form|blocked|войдите/i.test(html)) lastError='VK запросил авторизацию/проверку вместо публичной стены';
      else lastError='публичная страница открылась, но лента не распознана';
    } catch (e) { lastError=String(e?.message||e); }
  }
  throw new Error(lastError || 'VK не отдал публичную ленту');
}

function parseVkPublicHtml(html, knownGroupId = '', followers = 0) {
  // Best-effort parser. We only save values explicitly present in public HTML; missing metrics stay 0.
  const decoded = decodeHtmlEntities(String(html || ''));
  const postRe = /(?:wall|data-post-id=["']?)(-?\d+)_([0-9]+)/ig;
  const hits = [];
  let m;
  while ((m = postRe.exec(decoded)) && hits.length < 120) {
    const owner = String(m[1]).replace(/^-/,'');
    const postId = String(m[2]);
    if (knownGroupId && owner !== String(knownGroupId)) continue;
    if (!hits.some(x=>x.postId===postId)) hits.push({ owner, postId, index:m.index });
  }
  const out = [];
  for (let i=0;i<hits.length && out.length<100;i++) {
    const h=hits[i];
    const from=Math.max(0,h.index-2500), to=Math.min(decoded.length,(hits[i+1]?.index||h.index+12000));
    const chunk=decoded.slice(from,to);
    const unix = firstRegexNumber(chunk, /(?:data-time|data-date|unixtime)[=:\"'\s]+(\d{10})/i);
    const isoDate = firstRegexText(chunk, /datetime=["'](\d{4}-\d{2}-\d{2})/i);
    const d = unix ? new Date(unix*1000) : isoDate ? new Date(`${isoDate}T12:00:00`) : null;
    if (!d || Number.isNaN(d.getTime())) continue;
    const textHtml = firstRegexText(chunk, /(?:wall_post_text|pi_text|post__text)[^>]*>([\s\S]*?)(?:<\/div>|<\/p>)/i) || '';
    const text = stripTags(textHtml).replace(/\s+/g,' ').trim();
    const title = text ? text.slice(0,140) : `Пост VK ${h.postId}`;
    const views = parseCompactNumber(firstRegexText(chunk, /(?:like_views|views_count|post_views)[^>]*>\s*([^<]+)/i));
    const reactions = parseCompactNumber(firstRegexText(chunk, /(?:like_count|likes_count|_like_count)[^>]*>\s*([^<]+)/i));
    const comments = parseCompactNumber(firstRegexText(chunk, /(?:comment_count|comments_count)[^>]*>\s*([^<]+)/i));
    const shares = parseCompactNumber(firstRegexText(chunk, /(?:repost_count|share_count|reposts_count)[^>]*>\s*([^<]+)/i));
    const mediaType = /video/i.test(chunk) ? 'video' : /photo|image/i.test(chunk) ? 'image' : /poll/i.test(chunk) ? 'poll' : 'text';
    out.push({ title,date:dateOnly(d),reach:0,views,reactions,comments,shares,clicks:0,followers,followersDelta:0,postId:h.postId,postUrl:`https://vk.com/wall-${h.owner}_${h.postId}`,mediaType,textLength:text.length });
  }
  return out;
}

function firstRegexText(value, re) { const m=String(value||'').match(re); return m ? String(m[1]||'').trim() : ''; }
function firstRegexNumber(value, re) { const x=Number(firstRegexText(value,re)); return Number.isFinite(x) ? x : 0; }
function stripTags(value) { return decodeHtmlEntities(String(value||'').replace(/<br\s*\/?\s*>/gi,' ').replace(/<[^>]+>/g,' ')); }
function decodeHtmlEntities(value) { return String(value||'').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&lt;/gi,'<').replace(/&gt;/gi,'>'); }

async function resolveVkCommunity(env, token) {
  return resolveVkCommunityHybrid(env, token);
}

async function vkApi(method, params, token) {
  const body = new URLSearchParams();
  for (const [k,v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') body.set(k, String(v));
  body.set('access_token', token);
  body.set('v', '5.199');
  const res = await fetch(`https://api.vk.com/method/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: body.toString()
  });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch {}
  if (!res.ok) throw new Error(`VK API ${method} ${res.status}: ${text.slice(0,400)}`);
  if (data?.error) throw new Error(`VK API ${method}: ${data.error.error_msg || data.error.error_code || 'ошибка'}`);
  return data?.response;
}


/* -------------------- TELEGRAM PUBLIC CHANNEL -------------------- */

async function syncTelegram(env) {
  const source = String(env.TELEGRAM_CHANNEL_URL || env.TELEGRAM_CHANNEL_USERNAME || DEFAULT_SOCIAL_URLS.telegram).trim();
  const info = telegramChannelInfo(source);
  const posts = new Map();
  let before = null;
  let followers = 0;
  for (let page = 0; page < 5; page++) {
    const url = `${info.previewUrl}${before ? `?before=${encodeURIComponent(before)}` : ''}`;
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CSMarketing/1.1)', 'Accept-Language': 'ru,en;q=0.8' } });
    const html = await res.text();
    if (!res.ok) throw new Error(`Telegram web-preview ${res.status}: ${html.slice(0,220)}`);
    if (!followers) followers = parseCompactNumber(firstMatch(html, /counter_value[^>]*>([^<]+)/i) || firstMatch(html, /([\d.,]+\s*[KMB]?)\s+subscribers/i));
    const batch = parseTelegramHtml(html, info.username, followers);
    if (!batch.length) break;
    batch.forEach(x => posts.set(x.postId || `${x.date}|${x.title}`, x));
    const ids = batch.map(x => Number(String(x.postId || '').split('/').pop())).filter(Number.isFinite);
    if (!ids.length) break;
    const next = String(Math.min(...ids));
    if (before === next) break;
    before = next;
    if (batch.length < 10) break;
  }

  if (!posts.size) {
    const message = 'Telegram: публичная страница не отдала распознаваемые посты. Последняя успешная история сохранена без изменений.';
    await logSync(env,'telegram','partial',message);
    return { message };
  }
  await env.DB.prepare(`DELETE FROM social_posts WHERE channel='Telegram'`).run();
  await env.DB.prepare(`DELETE FROM social_channel_daily WHERE channel='Telegram'`).run();
  const daily = new Map();
  for (const post of [...posts.values()]) {
    await env.DB.prepare(`INSERT INTO social_posts(channel,title,date,reach,views,reactions,comments,shares,clicks,followers,followers_delta,post_id,post_url,media_type,text_length,updated_at)
      VALUES('Telegram',?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(channel,title,date) DO UPDATE SET views=excluded.views,reactions=excluded.reactions,comments=excluded.comments,shares=excluded.shares,followers=excluded.followers,post_id=excluded.post_id,post_url=excluded.post_url,media_type=excluded.media_type,text_length=excluded.text_length,updated_at=CURRENT_TIMESTAMP`)
      .bind(post.title,post.date,0,post.views,post.reactions,post.comments,post.shares,0,followers,0,post.postId,post.postUrl,post.mediaType,post.textLength).run();
    const d = daily.get(post.date) || { views: 0, likes: 0, comments: 0, shares: 0 };
    d.views += post.views; d.likes += post.reactions; d.comments += post.comments; d.shares += post.shares; daily.set(post.date,d);
  }
  for (const [date,d] of daily) await env.DB.prepare(`INSERT INTO social_channel_daily(channel,date,views,visitors,reach,subscribers_reach,subscribed,unsubscribed,likes,comments,shares)
      VALUES('Telegram',?, ?,0,0,0,0,0,?,?,?) ON CONFLICT(channel,date) DO UPDATE SET views=excluded.views,likes=excluded.likes,comments=excluded.comments,shares=excluded.shares`)
      .bind(date,d.views,d.likes,d.comments,d.shares).run();
  await saveResolved(env, 'telegram', info.username, `@${info.username}`);
  const message = `Telegram: загружено ${posts.size} публичных постов${followers ? `, подписчиков ${followers}` : ''}. Просмотры берутся из публичной web-версии; часть реакций/комментариев Telegram публично не показывает.`;
  await logSync(env,'telegram',posts.size?'ok':'partial',message);
  return { message };
}

function telegramChannelInfo(raw) {
  let value = String(raw || '').trim();
  value = value.replace(/^@/, '');
  let username = value;
  try {
    if (/^https?:\/\//i.test(value)) {
      const u = new URL(value);
      const parts = u.pathname.split('/').filter(Boolean);
      username = parts[0] === 's' ? parts[1] : parts[0];
    }
  } catch {}
  username = String(username || '').replace(/^@/,'').replace(/[^A-Za-z0-9_]/g,'');
  if (!username) throw new Error('TELEGRAM_CHANNEL_URL не похож на публичный Telegram-канал.');
  return { username, previewUrl: `https://t.me/s/${username}` };
}

function parseTelegramHtml(html, username, followers = 0) {
  const matches = [...String(html).matchAll(/data-post="([^"]+)"/g)];
  const out = [];
  for (let i=0;i<matches.length;i++) {
    const m=matches[i], next=matches[i+1];
    const block=html.slice(m.index, next ? next.index : Math.min(html.length, m.index+30000));
    const postId=String(m[1]||'');
    const dateRaw=firstMatch(block, /<time[^>]+datetime="([^"]+)"/i);
    const date=dateRaw ? String(dateRaw).slice(0,10) : '';
    if (!date) continue;
    const rawText=firstMatch(block, /tgme_widget_message_text[^>]*>([\s\S]*?)(?:<\/div>\s*<div class="tgme_widget_message_footer|<\/div>\s*<a class="tgme_widget_message_date)/i) || '';
    const text=stripHtml(rawText).replace(/\s+/g,' ').trim();
    const views=parseCompactNumber(firstMatch(block, /tgme_widget_message_views[^>]*>([^<]+)/i));
    const comments=parseCompactNumber(firstMatch(block, /tgme_widget_message_comments[^>]*>[\s\S]*?<span[^>]*>([^<]+)/i));
    const reactionParts=[...block.matchAll(/tgme_widget_message_reaction[^>]*>[\s\S]*?(?:count|counter)[^>]*>([^<]+)/gi)].map(x=>parseCompactNumber(x[1]));
    const reactions=reactionParts.reduce((a,b)=>a+b,0);
    const mediaType=/tgme_widget_message_video|video_player/i.test(block)?'video':/tgme_widget_message_photo|background-image/i.test(block)?'image':/tgme_widget_message_poll/i.test(block)?'poll':'text';
    const title=text ? text.slice(0,180) : `Пост Telegram ${postId.split('/').pop()}`;
    out.push({ postId, postUrl:`https://t.me/${postId}`, title, date, views, reactions, comments, shares:0, followers, mediaType, textLength:text.length });
  }
  return out;
}

/* -------------------- MAX CHANNEL -------------------- */

async function syncMax(env) {
  // If Bot API is configured, prefer it. Otherwise use the public business-channel page.
  if (env.MAX_BOT_TOKEN && env.MAX_CHANNEL_ID) {
    try { return await syncMaxApi(env); }
    catch (err) {
      const fallback = await syncMaxPublic(env).catch(() => null);
      if (fallback) return fallback;
      throw err;
    }
  }
  return syncMaxPublic(env);
}

async function syncMaxApi(env) {
  const url = withParams('https://platform-api2.max.ru/messages', { chat_id: String(env.MAX_CHANNEL_ID), count: 100 });
  const res = await fetch(url, { headers: { Authorization: String(env.MAX_BOT_TOKEN), Accept: 'application/json' } });
  const text = await res.text(); let data = {}; try { data=JSON.parse(text); } catch {}
  if (!res.ok) throw new Error(`MAX API ${res.status}: ${data?.message || data?.error || text.slice(0,350)}`);
  const messages = Array.isArray(data?.messages) ? data.messages : Array.isArray(data) ? data : [];
  const posts = [];
  for (const m of messages) {
    const stamp=num(m?.timestamp); if(!stamp) continue;
    const date=dateOnly(new Date(stamp));
    const textBody=String(m?.body?.text || '').replace(/\s+/g,' ').trim();
    const mid=String(m?.body?.mid || m?.mid || m?.message_id || m?.id || `${stamp}`);
    const stat=m?.stat || {};
    const views=num(stat.views ?? stat.view_count ?? stat.views_count ?? stat.viewers);
    const shares=num(stat.reposts ?? stat.repost_count ?? stat.reposts_count ?? stat.shares);
    const attachments=Array.isArray(m?.body?.attachments)?m.body.attachments:[];
    const mediaType=attachments.some(a=>String(a?.type).toLowerCase().includes('video'))?'video':attachments.some(a=>['image','photo'].includes(String(a?.type).toLowerCase()))?'image':attachments.length?'attachment':'text';
    posts.push({ title:textBody ? textBody.slice(0,180) : `Пост MAX ${mid}`, date, reach:0, views, reactions:0, comments:0, shares, clicks:0, followers:0, followersDelta:0, postId:mid, postUrl:String(m?.url||''), mediaType, textLength:textBody.length });
  }
  await replaceSocialPosts(env,'MAX',posts);
  await saveResolved(env,'maxsocial',String(env.MAX_CHANNEL_ID),'MAX channel');
  const message=`MAX: загружено ${posts.length} постов через Bot API. Просмотры и репосты обновляются автоматически.`;
  await logSync(env,'maxsocial',posts.length?'ok':'partial',message);
  return { message };
}

async function syncMaxPublic(env) {
  const url = String(env.MAX_CHANNEL_URL || DEFAULT_SOCIAL_URLS.max).trim();
  const { html, finalUrl } = await fetchPublicHtml(url, 'MAX');
  const posts = parseStructuredPublicPosts(html, { channel:'MAX', baseUrl:finalUrl || url, hostPattern:/max\.ru/i, maxPosts:100 });
  await replaceSocialPosts(env,'MAX',posts);
  const message = posts.length
    ? `MAX: публичная проверка загрузила ${posts.length} публикаций. Метрики берутся только из значений, реально присутствующих на публичной странице.`
    : 'MAX: публичная страница открылась, но не отдала распознаваемую ленту постов. Другие соцсети продолжают синхронизироваться.';
  await logSync(env,'maxsocial',posts.length?'ok':'partial',message);
  return { message };
}

/* -------------------- DZEN PUBLIC CHANNEL -------------------- */

async function syncDzen(env) {
  const url = String(env.DZEN_CHANNEL_URL || DEFAULT_SOCIAL_URLS.dzen).trim();
  const { html, finalUrl } = await fetchPublicHtml(url, 'Дзен');
  let posts = parseStructuredPublicPosts(html, { channel:'Дзен', baseUrl:finalUrl || url, hostPattern:/dzen\.ru/i, maxPosts:120 });
  let source = posts.length ? 'публичная страница' : '';
  if (!posts.length) {
    const channelId = extractDzenChannelId(html, finalUrl || url);
    if (channelId) {
      const apiPosts = await fetchDzenLauncherPosts(channelId, finalUrl || url).catch(()=>[]);
      if (apiPosts.length) { posts = apiPosts; source='публичный JSON Дзена'; }
    }
  }
  await replaceSocialPosts(env,'Дзен',posts);
  const message = posts.length
    ? `Дзен: загружено ${posts.length} публикаций (${source}). Просмотры/реакции сохраняются только когда они реально присутствуют в публичном ответе.`
    : 'Дзен: канал открыт, но текущая публичная разметка не отдала распознаваемую ленту. Последняя успешная история сохранена и не заменяется нулями.';
  await logSync(env,'dzen',posts.length?'ok':'partial',message);
  return { message };
}

function extractDzenChannelId(html, url='') {
  const text=String(html||'');
  const patterns=[/"channel[_-]?id"\s*:\s*"([a-f0-9]{16,40})"/i,/"publisher[_-]?id"\s*:\s*"([a-f0-9]{16,40})"/i,/\/id\/([a-f0-9]{16,40})/i];
  for(const re of patterns){const m=text.match(re);if(m?.[1])return m[1];}
  const u=String(url||'').match(/\/id\/([a-f0-9]{16,40})/i);return u?.[1]||'';
}

async function fetchDzenLauncherPosts(channelId, referer) {
  const endpoint=withParams('https://dzen.ru/api/v3/launcher/more',{channel_id:channelId});
  const res=await fetch(endpoint,{headers:{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36','Accept':'application/json,text/plain,*/*','Accept-Language':'ru-RU,ru;q=0.9','Referer':referer||`https://dzen.ru/id/${channelId}`},redirect:'follow'});
  if(!res.ok)return [];
  const data=await res.json().catch(()=>null);if(!data)return [];
  const roots=Array.isArray(data?.items)?data.items:Array.isArray(data?.publications)?data.publications:[];
  const out=[];
  for(const item of roots){
    const text=cleanPublicText(firstNonEmpty(item.title,item.name,item.text,item.description,item.snippet,item.content?.title));
    const date=normalizePublicDate(firstNonEmpty(item.publish_time,item.publication_time,item.publicationTime,item.date,item.created_at,item.createdAt,item.time));
    const postUrl=absolutizePublicUrl(String(firstNonEmpty(item.link,item.url,item.canonical_url,item.canonicalUrl,item.publication_url)||''),'https://dzen.ru');
    const views=metricFromObject(item,['views','viewsCount','viewCount','statistics.views','stat.views','countViews']);
    const reactions=metricFromObject(item,['likes','likesCount','likeCount','statistics.likes','feedback_info.likes','countLikes']);
    const comments=metricFromObject(item,['comments','commentsCount','commentCount','statistics.comments','countComments']);
    if(!text||(!date&&!postUrl))continue;
    out.push({title:text.slice(0,180),date,reach:0,views,reactions,comments,shares:0,clicks:0,followers:0,followersDelta:0,postId:String(firstNonEmpty(item.id,item.publication_id,item.publicationId,postUrl)),postUrl,mediaType:/video/i.test(JSON.stringify(item).slice(0,4000))?'video':/image|photo|cover/i.test(JSON.stringify(item).slice(0,4000))?'image':'text',textLength:text.length});
  }
  return out.slice(0,120);
}

async function fetchPublicHtml(url, label) {
  const res = await fetch(url, { headers: { 'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36', 'Accept-Language':'ru-RU,ru;q=0.9,en;q=0.6', Accept:'text/html,application/xhtml+xml' }, redirect:'follow' });
  const html = await res.text();
  if (!res.ok) throw new Error(`${label}: HTTP ${res.status}`);
  if (!html || html.length < 300) throw new Error(`${label}: публичная страница вернула пустой ответ`);
  return { html, finalUrl: res.url };
}

async function replaceSocialPosts(env, channel, posts) {
  if (!Array.isArray(posts) || !posts.length) return; // временный блок/изменение HTML не стирает последнюю успешную историю
  await env.DB.prepare(`DELETE FROM social_posts WHERE channel=?`).bind(channel).run();
  await env.DB.prepare(`DELETE FROM social_channel_daily WHERE channel=?`).bind(channel).run();
  const daily = new Map();
  for (const post of posts.slice(0,150)) {
    if (!post?.date || !post?.title) continue;
    await env.DB.prepare(`INSERT INTO social_posts(channel,title,date,reach,views,reactions,comments,shares,clicks,followers,followers_delta,post_id,post_url,media_type,text_length,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(channel,title,date) DO UPDATE SET reach=excluded.reach,views=excluded.views,reactions=excluded.reactions,comments=excluded.comments,shares=excluded.shares,clicks=excluded.clicks,followers=excluded.followers,followers_delta=excluded.followers_delta,post_id=excluded.post_id,post_url=excluded.post_url,media_type=excluded.media_type,text_length=excluded.text_length,updated_at=CURRENT_TIMESTAMP`)
      .bind(channel,post.title,post.date,num(post.reach),num(post.views),num(post.reactions),num(post.comments),num(post.shares),num(post.clicks),num(post.followers),num(post.followersDelta),String(post.postId||''),String(post.postUrl||''),String(post.mediaType||'text'),num(post.textLength)).run();
    const d=daily.get(post.date)||{views:0,likes:0,comments:0,shares:0,reach:0};
    d.views+=num(post.views);d.likes+=num(post.reactions);d.comments+=num(post.comments);d.shares+=num(post.shares);d.reach+=num(post.reach);daily.set(post.date,d);
  }
  for (const [date,d] of daily) await env.DB.prepare(`INSERT INTO social_channel_daily(channel,date,views,visitors,reach,subscribers_reach,subscribed,unsubscribed,likes,comments,shares)
    VALUES(?,?,?,0,?,0,0,0,?,?,?) ON CONFLICT(channel,date) DO UPDATE SET views=excluded.views,reach=excluded.reach,likes=excluded.likes,comments=excluded.comments,shares=excluded.shares`)
    .bind(channel,date,d.views,d.reach,d.likes,d.comments,d.shares).run();
}

function parseStructuredPublicPosts(html, options={}) {
  const channel=options.channel||'Соцсеть', maxPosts=options.maxPosts||100, baseUrl=options.baseUrl||'';
  const objects=[];
  // JSON script blocks / hydration state are the most reliable public source on modern social pages.
  for (const m of String(html).matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)) {
    let raw=String(m[1]||'').trim();
    if (!raw || raw.length<2 || raw.length>8_000_000) continue;
    raw=decodeHtml(raw);
    const candidates=[];
    if ((raw.startsWith('{')&&raw.endsWith('}'))||(raw.startsWith('[')&&raw.endsWith(']'))) candidates.push(raw);
    const assign=raw.match(/(?:__INITIAL_STATE__|__NEXT_DATA__|__PRELOADED_STATE__|initialState)\s*=\s*({[\s\S]+})\s*;?$/i);
    if (assign) candidates.push(assign[1]);
    for (const c of candidates) { try { objects.push(JSON.parse(c)); } catch {} }
  }
  const found=[];
  const seen=new Set();
  const visit=(node,depth=0)=>{
    if(depth>18||found.length>maxPosts*5||node==null)return;
    if(Array.isArray(node)){for(const x of node)visit(x,depth+1);return;}
    if(typeof node!=='object')return;
    const p=structuredObjectToPost(node,channel,baseUrl);
    if(p){const key=p.postId||p.postUrl||`${p.date}|${p.title}`;if(!seen.has(key)){seen.add(key);found.push(p);}}
    for(const v of Object.values(node)) if(v&&typeof v==='object')visit(v,depth+1);
  };
  objects.forEach(o=>visit(o));
  if (!found.length) found.push(...parsePublicHtmlFallback(html,channel,baseUrl));
  return found.filter(x=>x.date&&x.title).sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,maxPosts);
}

function structuredObjectToPost(o, channel, baseUrl) {
  const text=cleanPublicText(firstNonEmpty(o.text,o.title,o.name,o.description,o.caption,o.message?.text,o.body?.text,o.content?.text,o.publication?.title,o.publication?.text));
  const rawUrl=firstNonEmpty(o.url,o.link,o.href,o.permalink,o.webUrl,o.publicationUrl,o.shareUrl,o.canonicalUrl,o.postUrl);
  const id=firstNonEmpty(o.id,o.postId,o.publicationId,o.message_id,o.mid,o.uuid,o.slug);
  const rawDate=firstNonEmpty(o.publishTime,o.publicationTime,o.publishedAt,o.published_at,o.createdAt,o.created_at,o.createTime,o.date,o.timestamp,o.time);
  const date=normalizePublicDate(rawDate);
  const views=metricFromObject(o,['views','viewCount','viewsCount','view_count','impressions','stat.views','statistics.views','counters.views']);
  const reactions=metricFromObject(o,['likes','likesCount','likeCount','reactions','reactionsCount','stat.likes','counters.likes']);
  const comments=metricFromObject(o,['comments','commentsCount','commentCount','stat.comments','counters.comments']);
  const shares=metricFromObject(o,['shares','shareCount','reposts','repostsCount','stat.reposts','counters.reposts']);
  const hasSignal=Boolean(text && (date || rawUrl || id) && (views||reactions||comments||shares||rawUrl));
  if(!hasSignal)return null;
  const postUrl=absolutizePublicUrl(String(rawUrl||''),baseUrl);
  const mediaType=/video/i.test(JSON.stringify(o).slice(0,5000))?'video':/image|photo|cover/i.test(JSON.stringify(o).slice(0,5000))?'image':'text';
  return {title:(text||`${channel} ${id}`).slice(0,180),date,reach:0,views,reactions,comments,shares,clicks:0,followers:0,followersDelta:0,postId:String(id||postUrl||''),postUrl,mediaType,textLength:text.length};
}

function parsePublicHtmlFallback(html,channel,baseUrl){
  const out=[], text=decodeHtml(String(html||''));
  const timeHits=[...text.matchAll(/<time[^>]+datetime=["']([^"']+)["'][^>]*>/gi)];
  for(let i=0;i<timeHits.length&&out.length<100;i++){
    const h=timeHits[i],from=Math.max(0,h.index-5000),to=Math.min(text.length,h.index+18000),chunk=text.slice(from,to);
    const date=normalizePublicDate(h[1]); if(!date)continue;
    const title=cleanPublicText(firstMatch(chunk,/(?:aria-label|title)=["']([^"']{20,500})["']/i)||stripHtml(firstMatch(chunk,/<(?:h2|h3|article|p)[^>]*>([\s\S]{20,1200}?)<\/(?:h2|h3|article|p)>/i))).slice(0,180);
    if(!title)continue;
    const href=firstMatch(chunk,/href=["']([^"']+)["']/i);
    const views=parseCompactNumber(firstMatch(chunk,/(?:views?|просмотр(?:а|ов)?)[^\d]{0,30}([\d\s.,]+\s*[KMBКМ]?)/i)||firstMatch(chunk,/([\d\s.,]+\s*[KMBКМ]?)\s*(?:views?|просмотр(?:а|ов)?)/i));
    const reactions=parseCompactNumber(firstMatch(chunk,/(?:likes?|реакци[^\d]*)[^\d]{0,20}([\d\s.,]+\s*[KMBКМ]?)/i));
    out.push({title,date,reach:0,views,reactions,comments:0,shares:0,clicks:0,followers:0,followersDelta:0,postId:href||`${date}-${i}`,postUrl:absolutizePublicUrl(href,baseUrl),mediaType:/video/i.test(chunk)?'video':/img|photo|image/i.test(chunk)?'image':'text',textLength:title.length});
  }
  return out;
}

function firstNonEmpty(...xs){for(const x of xs){if(x!==undefined&&x!==null&&String(x).trim()!=='')return x;}return '';}
function cleanPublicText(v){return stripHtml(typeof v==='string'?v:typeof v==='object'?firstNonEmpty(v?.text,v?.title,v?.value):String(v||'')).replace(/\s+/g,' ').trim();}
function normalizePublicDate(v){if(v===undefined||v===null||v==='')return '';let d;if(typeof v==='number'||/^\d{10,13}$/.test(String(v))){let n=Number(v);if(n<1e12)n*=1000;d=new Date(n);}else d=new Date(String(v));return Number.isNaN(d.getTime())?'':dateOnly(d);}
function metricFromObject(o,paths){for(const p of paths){let v=o;for(const key of p.split('.'))v=v?.[key];if(typeof v==='object'&&v!==null)v=v.count??v.value??v.total;if(v!==undefined&&v!==null&&v!==''){const n=parseCompactNumber(v);if(n)return n;}}return 0;}
function absolutizePublicUrl(raw,base){if(!raw)return '';try{return new URL(raw,base||undefined).toString();}catch{return String(raw);}}

function firstMatch(text,re){const m=String(text||'').match(re);return m?m[1]||'':'';}
function parseCompactNumber(value){const s=stripHtml(String(value||'')).trim().replace(/\s/g,'').replace(',','.');const m=s.match(/([\d.]+)([KMBКММЛН]*)/i);if(!m)return num(s);let n=Number(m[1]||0),u=String(m[2]||'').toUpperCase();if(u==='K'||u==='К')n*=1e3;else if(u==='M'||u==='М'||u==='МЛН')n*=1e6;else if(u==='B')n*=1e9;return Math.round(n);}
function stripHtml(html){return decodeHtml(String(html||'').replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,' '));}
function decodeHtml(s){return String(s||'').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(Number(n))).replace(/&#x([0-9a-f]+);/gi,(_,n)=>String.fromCharCode(parseInt(n,16)));}

/* -------------------- UNISENDER -------------------- */

async function syncUnisender(env) {
  if (!env.UNISENDER_API_KEY) throw new Error('Добавьте UNISENDER_API_KEY в Cloudflare Runtime Secrets.');
  // A bounded batch keeps each invocation safely below the Free Worker external-fetch limit.
  // Import pages rotate across calls and old campaigns remain in D1.
  const end = new Date(), start = new Date(); start.setDate(start.getDate() - 364);
  const from = dateOnly(start) + ' 00:00:00', to = dateOnly(end) + ' 23:59:59';
  const listUrl = withParams('https://api.unisender.com/ru/api/getCampaigns', {
    format:'json', api_key:env.UNISENDER_API_KEY, from, to, limit:200, offset:0
  });
  const list = await apiGet(listUrl,{});
  if (list.error) throw new Error('UniSender: ' + list.error);
  const campaigns = (Array.isArray(list.result)?list.result:[])
    .filter(c=>c && c.id!=null)
    .sort((a,b)=>String(b.start_time||'').localeCompare(String(a.start_time||'')))
    .slice(0,200);
  if (!campaigns.length) {
    const message='UniSender: API вернул 0 рассылок за последний год; сохранённая история не удалена.';
    await logSync(env,'unisender','partial',message);
    return {message,partial:true};
  }
  const cached = await readIntegrationCache(env,'unisender_sync_cursor').catch(()=>null);
  const cursor = (Math.max(0,Math.floor(num(cached?.cursor))) % campaigns.length);
  const batchSize = 8;
  const page = campaigns.slice(cursor,cursor+batchSize);
  const campaignStatements=[],linkStatements=[];
  let completed=0,failed=0,linksFetched=0;
  for (const group of chunks(page,3)) {
    const values=await Promise.all(group.map(async c=>{
      try {
        const url=withParams('https://api.unisender.com/ru/api/getCampaignCommonStats',{
          format:'json',api_key:env.UNISENDER_API_KEY,campaign_id:c.id
        });
        const data=await apiGet(url,{});
        if (data.error || !data.result) throw new Error(String(data.error||'Нет статистики'));
        return {c,stats:data.result};
      }catch(e){failed++;return {c,stats:null};}
    }));
    for (const {c,stats} of values) {
      if (!stats) continue; // Failed API calls must never overwrite real metrics with zeros.
      const sent=num(stats.sent),delivered=num(stats.delivered);
      const opened=num(stats.read_unique),openedAll=num(stats.read_all);
      const clicked=num(stats.clicked_unique),clickedAll=num(stats.clicked_all);
      const unsub=num(stats.unsubscribed),spam=num(stats.spam);
      const errors=Math.max(0,sent-delivered);
      campaignStatements.push(env.DB.prepare(
        "INSERT INTO email_campaigns(id,name,date,status,sent,delivered,opened,opened_all,clicked,clicked_all,unsub,spam,errors,report_url,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name=excluded.name,date=excluded.date,status=excluded.status,sent=excluded.sent,delivered=excluded.delivered,opened=excluded.opened,opened_all=excluded.opened_all,clicked=excluded.clicked,clicked_all=excluded.clicked_all,unsub=excluded.unsub,spam=excluded.spam,errors=excluded.errors,report_url=excluded.report_url,updated_at=CURRENT_TIMESTAMP"
      ).bind(String(c.id),String(c.subject||('Рассылка '+c.id)),String(c.start_time||'').slice(0,10),String(c.status||''),sent,delivered,opened,openedAll,clicked,clickedAll,unsub,spam,errors,String(c.stats_url||'')));
      completed++;
    }
  }
  for(const group of chunks(campaignStatements,20))await env.DB.batch(group);
  // Limit link lookups to this small page. Values are snapshots, not cumulative increments.
  for(const c of page){
    try{
      const payload=await apiGet(withParams('https://api.unisender.com/ru/api/getVisitedLinks',{
        format:'json',api_key:env.UNISENDER_API_KEY,campaign_id:c.id,group:1
      }),{});
      const result=payload?.result;
      if(!result||!Array.isArray(result.fields)||!Array.isArray(result.data))continue;
      linksFetched++;
      const urlIndex=result.fields.indexOf('url'),countIndex=result.fields.indexOf('count');
      if(urlIndex<0)continue;
      for(const row of result.data){
        const url=String(row?.[urlIndex]||'').trim();if(!url)continue;
        const clicks=countIndex>=0?num(row?.[countIndex]):1;
        linkStatements.push(env.DB.prepare(
          "INSERT INTO email_links(campaign_id,url,clicks,updated_at) VALUES(?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(campaign_id,url) DO UPDATE SET clicks=excluded.clicks,updated_at=CURRENT_TIMESTAMP"
        ).bind(String(c.id),url,clicks));
      }
    }catch(e){/* Link statistics are optional; retain the last successful snapshot. */}
  }
  for(const group of chunks(linkStatements,20))await env.DB.batch(group);
  const next=cursor+page.length>=campaigns.length?0:cursor+page.length;
  await writeIntegrationCache(env,'unisender_sync_cursor',{cursor:next},0);
  const covered=next===0?'все страницы текущего цикла':'текущая часть архива';
  const message='UniSender: обработано '+completed+' из '+page.length+' рассылок текущей пачки, '+linksFetched+
    ' отчётов по ссылкам; '+covered+' ('+campaigns.length+' рассылок за год).'+
    (failed?' Ошибок статистики: '+failed+'.':'')+
    (next?' Следующую часть можно получить повторной синхронизацией.':'');
  const partial=Boolean(next||failed);
  await logSync(env,'unisender',partial?'partial':'ok',message);
  return {message,partial};
}

async function getAppSettings(env) {
  const rows = (await env.DB.prepare('SELECT setting_key,setting_value FROM app_settings').all().catch(()=>({results:[]}))).results || [];
  return Object.fromEntries(rows.map(x => [x.setting_key, x.setting_value]));
}
async function setAppSetting(env, key, value) {
  await env.DB.prepare(`INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=CURRENT_TIMESTAMP`).bind(String(key), value == null ? '' : String(value)).run();
}
async function appSettingsGet(env) {
  return json({ settings: await getAppSettings(env) });
}
async function appSettingsSave(request, env) {
  const body = await request.json().catch(()=>({}));
  const allowed = new Set(['primary_form_goal_id','primary_email_goal_id','ybusiness_counter_id','ybusiness_profile_url']);
  const changed = [];
  for (const [key,value] of Object.entries(body?.settings || body || {})) {
    if (!allowed.has(key)) continue;
    await setAppSetting(env,key,String(value || ''));
    changed.push(key);
  }
  return json({ ok:true, changed, settings:await getAppSettings(env) });
}


async function ybusinessCandidatesResponse(env) {
  if (!env.YANDEX_TOKEN) return json({ error:'Добавьте YANDEX_TOKEN' },400);
  const headers={Authorization:`OAuth ${env.YANDEX_TOKEN}`};
  const candidates=await listYandexBusinessCandidates(env,headers);
  const settings=await getAppSettings(env);
  return json({
    candidates,
    selectedCounterId:String(settings.ybusiness_counter_id||''),
    profileUrl:String(settings.ybusiness_profile_url||'https://yandex.ru/sprav/173574593150/')
  });
}

async function listYandexBusinessCandidates(env, headers) {
  const list=await apiGet(withParams('https://api-metrika.yandex.net/management/v1/counters',{per_page:1000}),headers);
  const counters=Array.isArray(list?.counters)?list.counters:[];
  const out=[];
  for (const batch of chunks(counters,8)) {
    const rows=await Promise.all(batch.map(async c=>{
      const data=await apiGet(`https://api-metrika.yandex.net/management/v1/counter/${encodeURIComponent(c.id)}/goals`,headers).catch(()=>null);
      const goals=(data?.goals||[]).filter(g=>g?.status!=='DELETED');
      const matched=goals.filter(g=>ybGoalKind(g));
      if(!matched.length) return null;
      const name=String(c.name||c.site||`Счётчик ${c.id}`);
      const site=String(c.site||'');
      const score=matched.length + (/бизнес|карты|организац|справочник/i.test(name)?4:0) + (normalizeHost(site)===normalizeHost(env.SITE_URL)?1:0);
      return {id:String(c.id),name,site,score,matchedGoals:matched.map(g=>({id:String(g.id),name:String(g.name||''),kind:ybGoalKind(g)}))};
    }));
    out.push(...rows.filter(Boolean));
  }
  return out.sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name,'ru'));
}

/* -------------------- YANDEX BUSINESS / MAPS -------------------- */

const YB_GOAL_SIGNATURES = [
  { key:'calls', re:/клик\s+на\s+позвонить|нажат.*позвонить|позвонить/i },
  { key:'routes', re:/построить\s+маршрут|маршрут/i },
  { key:'cta', re:/призыв\s+к\s+действию|call\s*to\s*action|cta/i },
  { key:'subscribe', re:/подписк/i },
  { key:'like', re:/(^|\s)лайк|like/i },
  { key:'content', re:/просмотр\s+контента\s+компании|просмотр.*контент/i },
  { key:'website', re:/переход.*сайт|клик.*сайт|website/i }
];

function ybGoalKind(goal) {
  const name = String(goal?.name || '').trim();
  return YB_GOAL_SIGNATURES.find(x => x.re.test(name))?.key || '';
}

async function resolveYandexBusinessCounter(env, headers) {
  const settings=await getAppSettings(env);
  const selected=String(settings.ybusiness_counter_id||'').trim();
  const candidates=await listYandexBusinessCandidates(env,headers);
  const testCounter = async id => {
    const candidate=candidates.find(x=>String(x.id)===String(id));
    if(candidate){
      const data=await apiGet(`https://api-metrika.yandex.net/management/v1/counter/${encodeURIComponent(id)}/goals`,headers).catch(()=>null);
      return {...candidate,goals:(data?.goals||[]).filter(g=>g?.status!=='DELETED')};
    }
    return null;
  };
  if(selected){
    if(!String(settings.ybusiness_profile_url||'').trim()){
      throw new Error('Старая автоматическая привязка Яндекс Бизнеса отключена, чтобы не показывать данные чужого/другого профиля. Откройте «Яндекс Карты → Настроить профиль» и один раз выберите правильный счётчик для карточки 173574593150.');
    }
    const exact=await testCounter(selected);
    if(!exact) throw new Error(`Выбранный счётчик Яндекс Бизнеса ${selected} больше недоступен или не содержит целей профиля. Откройте «Яндекс Карты → Настроить профиль» и выберите нужный счётчик заново.`);
    await saveResolved(env,'ybusiness',exact.id,exact.name);
    return exact;
  }
  if(candidates.length===1){
    const exact=await testCounter(candidates[0].id);
    await setAppSetting(env,'ybusiness_counter_id',String(exact.id));
    await saveResolved(env,'ybusiness',exact.id,exact.name);
    return exact;
  }
  if(candidates.length>1){
    const preview=candidates.slice(0,6).map(x=>`${x.id}: ${x.name}`).join('; ');
    throw new Error(`Найдено несколько счётчиков Яндекс Бизнеса, поэтому приложение больше не выбирает профиль автоматически. Выберите правильный профиль в разделе «Яндекс Карты». Кандидаты: ${preview}`);
  }
  throw new Error('Не найден счётчик Яндекс Бизнеса в Метрике. Проверьте доступ этого Яндекс ID к профилю компании.');
}

async function syncYandexBusiness(env) {
  if (!env.YANDEX_TOKEN) throw new Error('Добавьте YANDEX_TOKEN в Cloudflare Runtime Secrets.');
  const headers = { Authorization:`OAuth ${env.YANDEX_TOKEN}` };
  const business = await resolveYandexBusinessCounter(env, headers);
  const counterId = business.id;
  const goals = (business.goals || []).filter(g=>g?.status!=='DELETED');
  const byKind = new Map();
  for (const g of goals) {
    const kind = ybGoalKind(g);
    if (kind && !byKind.has(kind)) byKind.set(kind,g);
  }
  const goalList = [...byKind.entries()];
  const metrics = ['ym:s:visits','ym:s:users', ...goalList.map(([,g])=>`ym:s:goal${g.id}reaches`)];
  const report = await apiGet(withParams('https://api-metrika.yandex.net/stat/v1/data', {
    ids:counterId,date1:'364daysAgo',date2:'today',accuracy:'full',lang:'ru',dimensions:'ym:s:date',metrics:metrics.join(','),limit:10000
  }), headers);
  await env.DB.prepare('DELETE FROM yandex_business_daily').run();
  let rows = 0;
  for (const row of report?.data || []) {
    const date = dimensionName(row.dimensions?.[0]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date||''))) continue;
    const m = row.metrics || [];
    const actions = { calls:0,routes:0,cta:0,subscribe:0,like:0,content:0,website:0 };
    goalList.forEach(([kind],i)=>{ actions[kind] = num(m[2+i]); });
    // Призыв к действию в автоматическом счётчике — отдельная системная цель. Не называем её "переходом на сайт", если Яндекс явно не создал цель с сайтом в названии.
    const targetActions = actions.calls + actions.routes + actions.cta + actions.subscribe + actions.like + actions.content + actions.website;
    await env.DB.prepare(`INSERT INTO yandex_business_daily(date,profile_views,target_clients,target_actions,routes,calls,website_clicks,direct_visits,discovery_visits,photo_views,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(date) DO UPDATE SET profile_views=excluded.profile_views,target_clients=excluded.target_clients,target_actions=excluded.target_actions,routes=excluded.routes,calls=excluded.calls,website_clicks=excluded.website_clicks,direct_visits=excluded.direct_visits,discovery_visits=excluded.discovery_visits,photo_views=excluded.photo_views,updated_at=CURRENT_TIMESTAMP`)
      .bind(date,num(m[0]),num(m[1]),targetActions,actions.routes,actions.calls,actions.website || actions.cta,0,0,actions.content).run();
    rows++;
  }

  // В публичном API Яндекс Бизнеса нет отдельного стабильного endpoint для всех таблиц профиля. Источники визитов можно получить из того же автоматического счётчика Метрики.
  const src = await apiGet(withParams('https://api-metrika.yandex.net/stat/v1/data', {
    ids:counterId,date1:'29daysAgo',date2:'today',accuracy:'full',lang:'ru',dimensions:'ym:s:trafficSourceName',metrics:'ym:s:visits',sort:'-ym:s:visits',limit:50
  }), headers).catch(()=>({data:[]}));
  await env.DB.prepare('DELETE FROM yandex_business_queries').run();
  for (const row of src?.data || []) {
    const name = dimensionName(row.dimensions?.[0]) || 'Источник не определён';
    const visits = num(row.metrics?.[0]);
    if (!visits) continue;
    await env.DB.prepare(`INSERT INTO yandex_business_queries(query,service,visits,updated_at) VALUES(?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(query,service) DO UPDATE SET visits=excluded.visits,updated_at=CURRENT_TIMESTAMP`)
      .bind(name,'Источник визитов',visits).run();
  }
  const foundGoals = goalList.map(([kind,g])=>`${kind}:${g.name}`).join('; ');
  const status = rows ? 'ok' : 'partial';
  const message = rows
    ? `Яндекс Бизнес: найден автоматический счётчик «${business.name}» (${counterId}), загружено ${rows} дней. Системные цели: ${foundGoals || 'не распознаны'}. Данные могут обновляться в Метрике с задержкой.`
    : `Яндекс Бизнес: автоматический счётчик найден (${counterId}), но статистика за доступный период пуста.`;
  await logSync(env,'ybusiness',status,message);
  return { message, counterId, rows };
}

/* -------------------- YANDEX BUSINESS + WORKSPACE -------------------- */

async function workspaceData(env) {
  const rows = (await env.DB.prepare(`SELECT id,kind,parent_id AS parentId,status,title,body,priority,due_date AS dueDate,checked,pinned,sort_order AS sortOrder,created_at AS createdAt,updated_at AS updatedAt FROM workspace_items ORDER BY pinned DESC, sort_order, updated_at DESC`).all()).results || [];
  return json({ items: rows });
}

async function workspaceUpsert(request, env) {
  const body = await request.json();
  const item = body?.item || body || {};
  const kind = String(item.kind || '').trim();
  const title = String(item.title || '').trim().slice(0,240);
  if (!kind || !title) return json({ error: 'Для записи нужны kind и title' }, 400);
  const allowedKinds = new Set(['kanban','checklist','checkitem','note']);
  if (!allowedKinds.has(kind)) return json({ error: 'Неизвестный тип записи' }, 400);
  const id = String(item.id || `${kind}-${crypto.randomUUID()}`);
  const parentId = item.parentId ? String(item.parentId) : null;
  const status = String(item.status || (kind === 'kanban' ? 'backlog' : '')).slice(0,40);
  const bodyText = String(item.body || '').slice(0,20000);
  const priority = ['high','medium','low'].includes(String(item.priority)) ? String(item.priority) : 'medium';
  const dueDate = item.dueDate ? String(item.dueDate).slice(0,10) : null;
  const checked = item.checked ? 1 : 0;
  const pinned = item.pinned ? 1 : 0;
  const sortOrder = Number.isFinite(Number(item.sortOrder)) ? Number(item.sortOrder) : 0;
  await env.DB.prepare(`INSERT INTO workspace_items(id,kind,parent_id,status,title,body,priority,due_date,checked,pinned,sort_order,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
    ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,parent_id=excluded.parent_id,status=excluded.status,title=excluded.title,body=excluded.body,priority=excluded.priority,due_date=excluded.due_date,checked=excluded.checked,pinned=excluded.pinned,sort_order=excluded.sort_order,updated_at=CURRENT_TIMESTAMP`)
    .bind(id,kind,parentId,status,title,bodyText,priority,dueDate,checked,pinned,sortOrder).run();
  return json({ ok: true, id });
}

async function workspaceDelete(url, env) {
  const id = decodeURIComponent(url.pathname.split('/').pop() || '');
  if (!id) return json({ error: 'Не указан id' }, 400);
  await env.DB.prepare('DELETE FROM workspace_items WHERE id=? OR parent_id=?').bind(id,id).run();
  return json({ ok: true });
}

/* -------------------- IMPORTS -------------------- */


async function importRows(request, env) {
  const { source, rows, mode } = await request.json();
  if (!Array.isArray(rows)) return json({ error:'rows must be array' }, 400);
  const list = rows.slice(0,5000);

  if (source === 'site') {
    if (mode === 'replace') await env.DB.prepare('DELETE FROM daily_site_metrics').run();
    for (const x of list) {
      if (!x.date) continue;
      await env.DB.prepare(`INSERT INTO daily_site_metrics(date,visits,users,pageviews,bounce_rate,depth,duration,conversions,new_visitors,email_clicks,form_submits,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
        ON CONFLICT(date) DO UPDATE SET visits=excluded.visits,users=excluded.users,pageviews=excluded.pageviews,bounce_rate=excluded.bounce_rate,depth=excluded.depth,duration=excluded.duration,conversions=excluded.conversions,new_visitors=excluded.new_visitors,email_clicks=excluded.email_clicks,form_submits=excluded.form_submits,updated_at=CURRENT_TIMESTAMP`)
        .bind(x.date,num(x.visits),num(x.users),num(x.pageviews),num(x.bounceRate),num(x.depth),num(x.duration),num(x.conversions),num(x.newVisitors),num(x.emailClicks),num(x.formSubmits)).run();
    }
  }
  if (source === 'seo') {
    if (mode === 'replace') await env.DB.prepare('DELETE FROM seo_queries').run();
    for (const x of list) {
      if (!x.query) continue;
      await env.DB.prepare(`INSERT INTO seo_queries(query,shows,clicks,ctr,position,delta,updated_at) VALUES(?,?,?,?,?,?,CURRENT_TIMESTAMP)
        ON CONFLICT(query) DO UPDATE SET shows=excluded.shows,clicks=excluded.clicks,ctr=excluded.ctr,position=excluded.position,delta=excluded.delta,updated_at=CURRENT_TIMESTAMP`)
        .bind(x.query,num(x.shows),num(x.clicks),num(x.ctr),num(x.position),num(x.delta)).run();
    }
  }
  if (source === 'ads') {
    if (mode === 'replace') {
      await env.DB.prepare(`DELETE FROM ad_campaign_meta WHERE channel<>'Яндекс Директ'`).run();
      await env.DB.prepare(`DELETE FROM ad_campaign_daily WHERE channel<>'Яндекс Директ'`).run();
    }
    for (const x of list) {
      const channel = String(x.channel || 'Реклама'), name = String(x.name || 'Импортированная кампания');
      const id = String(x.campaignId || await shortHash(`${channel}|${name}`));
      const status = String(x.status || 'unknown'), date = String(x.date || dateOnly(new Date())).slice(0,10);
      await env.DB.prepare(`INSERT INTO ad_campaign_meta(channel,campaign_id,name,status,native_state,updated_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)
        ON CONFLICT(channel,campaign_id) DO UPDATE SET name=excluded.name,status=excluded.status,native_state=excluded.native_state,updated_at=CURRENT_TIMESTAMP`)
        .bind(channel,id,name,status,status).run();
      await env.DB.prepare(`INSERT INTO ad_campaign_daily(channel,campaign_id,name,date,impressions,clicks,spend,conversions) VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT(channel,campaign_id,date) DO UPDATE SET name=excluded.name,impressions=excluded.impressions,clicks=excluded.clicks,spend=excluded.spend,conversions=excluded.conversions`)
        .bind(channel,id,name,date,num(x.impressions),num(x.clicks),num(x.spend),num(x.conversions)).run();
    }
  }
  if (source === 'social') {
    if (mode === 'replace') await env.DB.prepare('DELETE FROM social_posts').run();
    for (const x of list) {
      const channel=String(x.channel||'Импорт'), title=String(x.title||'Публикация'), date=String(x.date||dateOnly(new Date())).slice(0,10);
      await env.DB.prepare(`INSERT INTO social_posts(channel,title,date,reach,views,reactions,comments,shares,clicks,followers,followers_delta,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
        ON CONFLICT(channel,title,date) DO UPDATE SET reach=excluded.reach,views=excluded.views,reactions=excluded.reactions,comments=excluded.comments,shares=excluded.shares,clicks=excluded.clicks,followers=excluded.followers,followers_delta=excluded.followers_delta,updated_at=CURRENT_TIMESTAMP`)
        .bind(channel,title,date,num(x.reach),num(x.views),num(x.reactions),num(x.comments),num(x.shares),num(x.clicks),num(x.followers),num(x.followersDelta)).run();
    }
  }
  if (source === 'email') {
    if (mode === 'replace') await env.DB.prepare('DELETE FROM email_campaigns').run();
    for (const x of list) {
      const id=String(x.id || await shortHash(`${x.name}|${x.date}`));
      await env.DB.prepare(`INSERT INTO email_campaigns(id,name,date,status,sent,delivered,opened,clicked,unsub,spam,errors,report_url,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name,date=excluded.date,status=excluded.status,sent=excluded.sent,delivered=excluded.delivered,opened=excluded.opened,clicked=excluded.clicked,unsub=excluded.unsub,spam=excluded.spam,errors=excluded.errors,updated_at=CURRENT_TIMESTAMP`)
        .bind(id,String(x.name||'Рассылка'),String(x.date||'').slice(0,10),String(x.status||''),num(x.sent),num(x.delivered),num(x.opened),num(x.clicked),num(x.unsub),num(x.spam),num(x.errors),String(x.reportUrl||'')).run();
    }
  }
  return json({ ok:true, imported:list.length });
}

/* -------------------- RETAIL: VSEINSTRUMENTI SALES FILES -------------------- */

function retailIsoDate(value) {
  const raw = String(value || '').slice(0, 10);
  const parsed = new Date(raw + 'T12:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0,10)!==raw)
    throw new Error('У строки отсутствует корректная дата продажи в формате ГГГГ-ММ-ДД');
  return raw;
}
function retailMetric(value, name) {
  const x = Number(value ?? 0);
  if (!Number.isFinite(x) || Math.abs(x) > 1e12) throw new Error('Некорректное числовое поле: ' + name);
  return x;
}
async function retailImportStart(request, env) {
  const b = await request.json().catch(() => ({}));
  const hash = String(b.hash || '').toLowerCase();
  const filename = String(b.filename || '').trim().slice(0, 240);
  const sheet = String(b.sheet || '').slice(0, 120);
  const rows = Number(b.rows || 0);
  if (!/^[a-f0-9]{64}$/.test(hash) || !filename || !Number.isInteger(rows) || rows < 1 || rows > 40000)
    return json({ error: 'Неверные метаданные Excel. Допустимо от 1 до 40 000 строк.' }, 400);
  const existing = await env.DB.prepare('SELECT id,filename,status FROM retail_imports WHERE file_hash=?').bind(hash).first();
  if (existing) return json({ error: `Этот файл уже импортирован или загружался: ${existing.filename} (${existing.status}). Удалите прежний импорт, если хотите повторить.`, importId: existing.id }, 409);
  const id = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO retail_imports(id,file_hash,filename,sheet,declared_rows) VALUES(?,?,?,?,?)')
    .bind(id,hash,filename,sheet,rows).run();
  return json({ ok: true, importId: id });
}
async function retailImportChunk(request, env) {
  const b = await request.json().catch(() => ({}));
  const id = String(b.importId || '');
  const file = await env.DB.prepare('SELECT id,status,declared_rows FROM retail_imports WHERE id=?').bind(id).first();
  if (!file || file.status !== 'pending') return json({ error: 'Импорт не найден или уже завершён.' }, 404);
  const rows = b.rows;
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 100) return json({ error: 'Передайте от 1 до 100 строк за запрос.' }, 400);
  let stmts;
  try {
    stmts = rows.map(x => {
      const i = Number(x.index);
      if (!Number.isInteger(i) || i < 0 || i >= file.declared_rows) throw new Error('Неверный номер строки');
      const date = retailIsoDate(x.date);
      const title = String(x.product || '').trim().slice(0, 260) || 'Товар без наименования';
      const sku = String(x.sku || '').slice(0, 100);
      const order = String(x.orderId || '').slice(0, 120);
      const operation = String(x.operation || '').slice(0, 120);
      return env.DB.prepare(`INSERT INTO retail_sales(import_id,row_index,sale_date,sku,product_name,order_id,quantity,revenue,commission,logistics,cost,operation) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(import_id,row_index) DO UPDATE SET sale_date=excluded.sale_date,sku=excluded.sku,product_name=excluded.product_name,order_id=excluded.order_id,quantity=excluded.quantity,revenue=excluded.revenue,commission=excluded.commission,logistics=excluded.logistics,cost=excluded.cost,operation=excluded.operation`)
        .bind(id,i,date,sku,title,order,retailMetric(x.quantity,'Количество'),retailMetric(x.revenue,'Выручка'),Math.abs(retailMetric(x.commission,'Комиссия')),Math.abs(retailMetric(x.logistics,'Логистика')),Math.abs(retailMetric(x.cost,'Себестоимость')),operation);
    });
  } catch (e) { return json({ error: `Проверка строк Excel: ${e.message}` }, 400); }
  await env.DB.batch(stmts);
  return json({ ok: true, processed: rows.length });
}
async function retailImportFinish(request, env) {
  const b = await request.json().catch(() => ({}));
  const id = String(b.importId || '');
  const file = await env.DB.prepare('SELECT * FROM retail_imports WHERE id=?').bind(id).first();
  if (!file || file.status !== 'pending') return json({ error: 'Ожидающий импорт не найден.' }, 404);
  const summary = await env.DB.prepare('SELECT COUNT(*) AS cnt, MIN(sale_date) AS from_date, MAX(sale_date) AS to_date FROM retail_sales WHERE import_id=?').bind(id).first();
  if (Number(summary.cnt) !== Number(file.declared_rows)) return json({ error: `Передано ${summary.cnt} из ${file.declared_rows} строк. Импорт не опубликован.` }, 409);
  await env.DB.prepare("UPDATE retail_imports SET row_count=?,date_from=?,date_to=?,status='complete',completed_at=CURRENT_TIMESTAMP WHERE id=?")
    .bind(summary.cnt,summary.from_date,summary.to_date,id).run();
  return json({ ok: true, imported: Number(summary.cnt), from: summary.from_date, to: summary.to_date });
}
async function retailImportDelete(url, env) {
  const id = url.pathname.split('/').pop();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM retail_sales WHERE import_id=?').bind(id),
    env.DB.prepare('DELETE FROM retail_imports WHERE id=?').bind(id)
  ]);
  return json({ ok: true });
}
async function retailAnalytics(url, env) {
  let from, to;
  try {
    from = retailIsoDate(url.searchParams.get('from'));
    to = retailIsoDate(url.searchParams.get('to'));
    if (from > to) throw new Error('Начало периода позже конца');
  } catch (e) { return json({ error: 'Выберите корректный период: ' + e.message }, 400); }
  const q = (sql, ...params) => env.DB.prepare(sql).bind(...params).all().then(v => v.results || []);
  const [imports, daily, products, orders, breakdown] = await Promise.all([
    q("SELECT id,filename,sheet,row_count AS rowCount,date_from AS dateFrom,date_to AS dateTo,created_at AS createdAt,status FROM retail_imports ORDER BY created_at DESC LIMIT 100"),
    q(`SELECT s.sale_date AS date,COUNT(*) AS rows,SUM(CASE WHEN revenue>0 THEN revenue ELSE 0 END) AS sales,
      SUM(CASE WHEN revenue<0 THEN -revenue ELSE 0 END) AS refunds,SUM(revenue) AS revenue,
      SUM(quantity) AS quantity,SUM(commission) AS commission,SUM(logistics) AS logistics,SUM(cost) AS cost
      FROM retail_sales s INNER JOIN retail_imports i ON i.id=s.import_id
      WHERE i.status='complete' AND s.sale_date BETWEEN ? AND ? GROUP BY s.sale_date ORDER BY s.sale_date`,from,to),
    q(`SELECT COALESCE(NULLIF(s.sku,''),s.product_name) AS productKey,MAX(s.product_name) AS product,
      MAX(s.sku) AS sku,SUM(s.revenue) AS revenue,SUM(s.quantity) AS quantity,COUNT(*) AS rows
      FROM retail_sales s INNER JOIN retail_imports i ON i.id=s.import_id
      WHERE i.status='complete' AND s.sale_date BETWEEN ? AND ?
      GROUP BY COALESCE(NULLIF(s.sku,''),s.product_name) ORDER BY revenue DESC LIMIT 30`,from,to),
    q(`SELECT COUNT(DISTINCT s.order_id) AS value, COUNT(*) AS withOrderId FROM retail_sales s
      INNER JOIN retail_imports i ON i.id=s.import_id WHERE i.status='complete' AND s.sale_date BETWEEN ? AND ? AND s.order_id<>''`,from,to),
    q(`SELECT COUNT(*) AS rows,COUNT(DISTINCT s.import_id) AS imports,MIN(s.sale_date) AS firstDate,MAX(s.sale_date) AS lastDate
      FROM retail_sales s INNER JOIN retail_imports i ON i.id=s.import_id WHERE i.status='complete' AND s.sale_date BETWEEN ? AND ?`,from,to)
  ]);
  return json({ from,to,imports,daily,products,orders:orders[0]||{},coverage:breakdown[0]||{} });
}

/* -------------------- RETAIL: AGGREGATE SKU REPORTS -------------------- */

async function listMetrikaCounters(env) {
  if (!env.YANDEX_TOKEN) return json({ error: 'В Cloudflare отсутствует YANDEX_TOKEN.' }, 400);
  try {
    const result = await apiGet('https://api-metrika.yandex.net/management/v1/counters?per_page=1000',
      { Authorization: `OAuth ${env.YANDEX_TOKEN}` });
    const counters = (result.counters || []).map(c => ({
      id: String(c.id), name: String(c.name || ''), site: String(c.site || ''),
      permission: String(c.permission || '')
    }));
    return json({ counters, primaryId: String(env.METRIKA_COUNTER_ID || ''),
      retailIds: String(env.METRIKA_RETAIL_COUNTER_IDS || '').split(',').map(s => s.trim()).filter(Boolean) });
  } catch(e) { return json({ error: 'Проверка доступа Метрики: ' + String(e?.message||e).slice(0,500) }, 502); }
}
function retailPeriodBounds(from,to) {
  const start=retailIsoDate(from),end=retailIsoDate(to);
  if (start>end) throw new Error('Начало периода позже конца');
  const days=(Date.parse(end+'T00:00:00Z')-Date.parse(start+'T00:00:00Z'))/86400000;
  if(days>370) throw new Error('Отчёт должен охватывать не более 370 дней');
  return [start,end];
}
async function retailPeriodStart(request,env) {
  const b=await request.json().catch(()=>({}));
  let from,to;
  try{[from,to]=retailPeriodBounds(b.periodFrom,b.periodTo);}catch(e){return json({error:e.message},400);}
  const hash=String(b.hash||'').toLowerCase(),filename=String(b.filename||'').trim().slice(0,240);
  const sheet=String(b.sheet||'').slice(0,120),rows=Number(b.rows||0);
  if(!/^[0-9a-f]{64}$/.test(hash)||!filename||!Number.isInteger(rows)||rows<1||rows>40000)
    return json({error:'Неверные параметры отчёта. Допустимо 1–40000 строк.'},400);
  const old=await env.DB.prepare('SELECT id,filename,status,sheet,period_from,period_to,declared_rows FROM retail_period_imports WHERE file_hash=?').bind(hash).first();
  if(old){
    if(old.period_from===from&&old.period_to===to&&old.sheet===sheet&&Number(old.declared_rows)===rows){
      if(old.status==='pending')return json({ok:true,importId:old.id,resumed:true});
      if(old.status==='complete')return json({ok:true,importId:old.id,alreadyComplete:true});
    }
    return json({error:`Файл уже загружен: ${old.filename} (${old.status}). Для другого периода или листа сначала удалите старый импорт вручную.`},409);
  }
  const reportDate=b.reportDate?retailIsoDate(b.reportDate):null;
  const id=crypto.randomUUID();
  await env.DB.prepare('INSERT INTO retail_period_imports(id,file_hash,filename,sheet,period_from,period_to,report_date,declared_rows) VALUES(?,?,?,?,?,?,?,?)')
    .bind(id,hash,filename,sheet,from,to,reportDate,rows).run();
  return json({ok:true,importId:id});
}
async function retailPeriodChunk(request,env) {
  const b=await request.json().catch(()=>({})),id=String(b.importId||'');
  const imp=await env.DB.prepare('SELECT id,status,declared_rows FROM retail_period_imports WHERE id=?').bind(id).first();
  if(!imp||imp.status!=='pending')return json({error:'Импорт отсутствует или уже завершён.'},404);
  if(!Array.isArray(b.rows)||b.rows.length<1||b.rows.length>100)return json({error:'В одном блоке должно быть от 1 до 100 строк.'},400);
  let queries;
  try{
    queries=b.rows.map(x=>{
      const i=Number(x.index);if(!Number.isInteger(i)||i<0||i>=imp.declared_rows)throw Error('Некорректный номер строки');
      const margin=(x.marginPct===''||x.marginPct===null||x.marginPct===undefined)?null:retailMetric(x.marginPct,'Маржинальность');
      if(margin!==null&&(margin< -1000000||margin>1000000))throw Error('Процент маржинальности выходит за допустимый диапазон импорта');
      const sku=String(x.sku||'').trim().slice(0,100),name=String(x.product||'').trim().slice(0,350);
      if(!sku&&!name)throw Error('У строки нет наименования или артикула');
      return env.DB.prepare(`INSERT INTO retail_period_items(import_id,row_index,brand,sku,product_name,revenue,quantity,margin_pct)
        VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(import_id,row_index) DO UPDATE SET brand=excluded.brand,sku=excluded.sku,product_name=excluded.product_name,revenue=excluded.revenue,quantity=excluded.quantity,margin_pct=excluded.margin_pct`)
        .bind(id,i,String(x.brand||'').slice(0,100),sku,name||sku,retailMetric(x.revenue,'Выручка'),retailMetric(x.quantity,'Количество'),margin);
    });
  }catch(e){return json({error:e.message},400);}
  await env.DB.batch(queries);
  return json({ok:true,processed:queries.length});
}
async function retailPeriodFinish(request,env) {
  const b=await request.json().catch(()=>({})),id=String(b.importId||'');
  const imp=await env.DB.prepare('SELECT * FROM retail_period_imports WHERE id=?').bind(id).first();
  if(imp?.status==='complete')return json({ok:true,imported:Number(imp.row_count),from:imp.period_from,to:imp.period_to});
  if(!imp||imp.status!=='pending')return json({error:'Незавершённый импорт не найден.'},404);
  const actual=await env.DB.prepare('SELECT COUNT(*) AS n FROM retail_period_items WHERE import_id=?').bind(id).first();
  if(Number(actual.n)!==Number(imp.declared_rows))return json({error:`Получено ${actual.n} из ${imp.declared_rows} строк. Импорт не завершён.`},409);
  await env.DB.prepare("UPDATE retail_period_imports SET row_count=?,status='complete',completed_at=CURRENT_TIMESTAMP WHERE id=?")
    .bind(actual.n,id).run();
  return json({ok:true,imported:Number(actual.n),from:imp.period_from,to:imp.period_to});
}
async function retailPeriodDelete(url,env) {
  const id=url.pathname.split('/').pop();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM retail_period_items WHERE import_id=?').bind(id),
    env.DB.prepare('DELETE FROM retail_period_imports WHERE id=?').bind(id)
  ]);
  return json({ok:true});
}
function retailPriorPeriod(from,to) {
  const a=new Date(from+'T00:00:00Z'),b=new Date(to+'T00:00:00Z');
  if(a.getUTCFullYear()!==b.getUTCFullYear()||a.getUTCMonth()!==b.getUTCMonth())return null;
  const year=a.getUTCFullYear(),month=a.getUTCMonth();
  const lastDay=new Date(Date.UTC(year,month+1,0)).getUTCDate();
  const prevLast=new Date(Date.UTC(year,month,0)).getUTCDate();
  const pad=x=>String(x).padStart(2,'0');
  if(a.getUTCDate()>prevLast)return null;
  const prevYear=month===0?year-1:year,prevMonth=month===0?12:month;
  const make=d=>`${prevYear}-${pad(prevMonth)}-${pad(d)}`;
  return {from:make(a.getUTCDate()),to:make(b.getUTCDate()===lastDay?prevLast:Math.min(b.getUTCDate(),prevLast))};
}
async function retailPeriodAnalytics(url,env) {
  let from,to;
  try{[from,to]=retailPeriodBounds(url.searchParams.get('from'),url.searchParams.get('to'));}
  catch(e){return json({error:e.message},400);}
  const q=(sql,...args)=>env.DB.prepare(sql).bind(...args).all().then(r=>r.results||[]);
  const imports=await q(`SELECT i.id,i.filename,i.sheet,i.period_from AS periodFrom,i.period_to AS periodTo,i.report_date AS reportDate,
    i.row_count AS rowCount,i.status,i.created_at AS createdAt,i.completed_at AS completedAt,i.rowid AS importOrder,
    COALESCE(SUM(s.revenue),0) AS revenue,COALESCE(SUM(s.quantity),0) AS quantity,
    COALESCE(SUM(CASE WHEN s.revenue>0 THEN s.revenue ELSE 0 END),0) AS gross,
    COALESCE(SUM(CASE WHEN s.revenue<0 THEN -s.revenue ELSE 0 END),0) AS negative,
    COALESCE(SUM(CASE WHEN s.revenue>0 AND s.margin_pct BETWEEN -200 AND 100 THEN s.revenue*s.margin_pct ELSE 0 END),0) AS marginNumerator,
    COALESCE(SUM(CASE WHEN s.revenue>0 AND s.margin_pct BETWEEN -200 AND 100 THEN s.revenue ELSE 0 END),0) AS marginDenominator,
    SUM(CASE WHEN s.margin_pct IS NOT NULL AND (s.margin_pct < -200 OR s.margin_pct > 100) THEN 1 ELSE 0 END) AS marginOutliers
    FROM retail_period_imports i LEFT JOIN retail_period_items s ON i.id=s.import_id
    GROUP BY i.id ORDER BY i.period_from DESC,i.created_at DESC`);
  const complete=imports.filter(x=>x.status==='complete');
  // A later cumulative export replaces an earlier snapshot for calculations.
  // Distinct non-overlapping report periods may still be added together.
  const newest=(a,b)=>b.periodTo.localeCompare(a.periodTo)||
    String(b.completedAt||b.createdAt).localeCompare(String(a.completedAt||a.createdAt))||
    b.createdAt.localeCompare(a.createdAt)||Number(b.importOrder)-Number(a.importOrder)||b.id.localeCompare(a.id);
  const sorted=complete.slice().sort(newest);
  const selected=[],superseded=[],partial=[];
  for(const imp of sorted){
    if(imp.periodFrom<from||imp.periodTo>to){
      if(imp.periodFrom<=to&&imp.periodTo>=from)partial.push(imp);
      continue;
    }
    const overlapped=selected.find(x=>x.periodFrom<=imp.periodTo&&x.periodTo>=imp.periodFrom);
    if(overlapped)superseded.push(imp);
    else selected.push(imp);
  }
  selected.sort((a,b)=>a.periodFrom.localeCompare(b.periodFrom));
  const sum=key=>selected.reduce((acc,x)=>acc+Number(x[key]||0),0);
  const summary={revenue:sum('revenue'),gross:sum('gross'),negative:sum('negative'),quantity:sum('quantity'),
    positions:sum('rowCount'),marginPct:sum('marginDenominator')?sum('marginNumerator')/sum('marginDenominator'):null,
    marginOutliers:sum('marginOutliers'),
    marginCoverage:sum('marginDenominator'),fileCount:selected.length};
  const ids=selected.map(x=>x.id);
  const products=ids.length?await q(`SELECT COALESCE(NULLIF(s.sku,''),s.product_name) AS productKey,
    MAX(s.product_name) AS product,MAX(s.sku) AS sku,MAX(s.brand) AS brand,
    SUM(s.revenue) AS revenue,SUM(s.quantity) AS quantity,
    SUM(CASE WHEN s.revenue>0 AND s.margin_pct BETWEEN -200 AND 100 THEN s.revenue*s.margin_pct ELSE 0 END) AS marginNumerator,
    SUM(CASE WHEN s.revenue>0 AND s.margin_pct BETWEEN -200 AND 100 THEN s.revenue ELSE 0 END) AS marginDenominator
    FROM retail_period_items s WHERE s.import_id IN (SELECT value FROM json_each(?))
    GROUP BY COALESCE(NULLIF(s.sku,''),s.product_name) ORDER BY revenue DESC LIMIT 60`,JSON.stringify(ids)):[];
  const mostRecent=selected.slice().sort((a,b)=>b.periodTo.localeCompare(a.periodTo))[0];
  const expected=mostRecent?retailPriorPeriod(mostRecent.periodFrom,mostRecent.periodTo):null;
  const previous=expected?sorted.find(x=>x.periodFrom===expected.from&&x.periodTo===expected.to):null;
  const comparison={current:mostRecent||null,previous:previous||null,expected:expected||null,
    changePct:previous&&Number(previous.revenue)!==0?(Number(mostRecent.revenue)/Number(previous.revenue)-1)*100:null};
  // Compare successive snapshots only when their start dates match.
  // This isolates newly accumulated revenue without counting the same sales twice.
  const snapshotPrevious=mostRecent?sorted.find(x=>x.id!==mostRecent.id&&
    x.periodFrom===mostRecent.periodFrom&&
    newest(mostRecent,x)<0):null;
  const snapshotComparison={
    current:mostRecent||null,previous:snapshotPrevious||null,
    revenueDelta:snapshotPrevious?Number(mostRecent.revenue)-Number(snapshotPrevious.revenue):null,
    quantityDelta:snapshotPrevious?Number(mostRecent.quantity)-Number(snapshotPrevious.quantity):null,
    changePct:snapshotPrevious&&Number(snapshotPrevious.revenue)!==0?
      (Number(mostRecent.revenue)/Number(snapshotPrevious.revenue)-1)*100:null
  };
  const latestImport=complete.slice().sort((a,b)=>
    String(b.completedAt||b.createdAt).localeCompare(String(a.completedAt||a.createdAt))||Number(b.importOrder)-Number(a.importOrder)||newest(a,b))[0]||null;
  return json({from,to,imports,latestImport,selectedIds:ids,partial,superseded,summary,products,comparison,snapshotComparison,
    history:sorted.filter(x=>x.periodFrom>=from&&x.periodTo<=to).slice(0,30).reverse()});
}

/* -------------------- RETAIL: METRIKA TRAFFIC AND GOALS -------------------- */

// The site module sends these exact reachGoal identifiers to this counter.
// Management API resolves their numeric IDs; never guess IDs from unrelated goals.
const RETAIL_SITE_COUNTER='111545877';
const RETAIL_GOALS=[
  {key:'product',event:'retail_product_click',name:'Розница — переход на товар ВИ'},
  {key:'similar',event:'retail_similar_click',name:'Розница — поиск похожих товаров'}
];
function retailGoalMatch(goals,def){
  const active=goals.filter(g=>String(g.status||'').toLowerCase()!=='deleted'&&/^\d+$/.test(String(g.id)));
  const matches=active.filter(g=>(g.conditions||[]).some(c=>String(c.url||'')===def.event));
  return matches.length===1?matches[0]:null;
}
function retailApiNumber(value){
  return value!==null&&value!==undefined&&Number.isFinite(Number(value))?Number(value):null;
}
async function retailTrafficAnalytics(url,env){
  let from,to;
  try{[from,to]=retailPeriodBounds(url.searchParams.get('from'),url.searchParams.get('to'));}
  catch(e){return json({error:e.message},400);}
  if(!env.YANDEX_TOKEN)return json({error:'Не настроен YANDEX_TOKEN для Метрики.'},400);
  const headers={Authorization:'OAuth '+env.YANDEX_TOKEN};
  const base='https://api-metrika.yandex.net/stat/v1/data';
  const report=(id,params)=>apiGet(withParams(base,{ids:id,date1:from,date2:to,accuracy:'full',lang:'ru',...params}),headers);
  const errors=e=>String(e?.message||e).slice(0,400);
  const totals=(data,n)=>{
    const values=Array.from({length:n},(_,i)=>retailApiNumber(data.totals?.[i]));
    if(values.some(v=>v===null))throw Error('Метрика не вернула итоговые показатели');
    return values;
  };
  const daily=(data,n)=>(data.data||[]).map(row=>{
    const date=String(dimensionName(row.dimensions?.[0])||'').slice(0,10);
    return {date,values:Array.from({length:n},(_,i)=>retailApiNumber(row.metrics?.[i]))};
  }).filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x.date)&&x.date>=from&&x.date<=to);
  const retailVisits=async()=>{
    try{
      const data=await report(RETAIL_SITE_COUNTER,{metrics:'ym:s:visits,ym:s:users',dimensions:'ym:s:date',
        filters:"EXISTS(ym:pv:URL=@'/retail/')",sort:'ym:s:date',limit:400});
      const [visits,users]=totals(data,2);
      return {visits,users,daily:daily(data,2).map(x=>({date:x.date,visits:x.values[0]})),sampled:!!data.sampled};
    }catch(e){return {visits:null,users:null,daily:[],error:errors(e)};}
  };
  const retailGoals=async()=>{
    let goals;
    try{
      const info=await apiGet('https://api-metrika.yandex.net/management/v1/counter/'+RETAIL_SITE_COUNTER+'/goals',headers);
      goals=Array.isArray(info.goals)?info.goals:[];
    }catch(e){return RETAIL_GOALS.map(def=>({...def,reaches:null,visits:null,error:errors(e)}));}
    const resolved=RETAIL_GOALS.map(def=>{
      const g=retailGoalMatch(goals,def);
      return {...def,id:g?String(g.id):null,reaches:null,visits:null,
        error:g?null:'Цель с идентификатором '+def.event+' не найдена однозначно в счётчике '+RETAIL_SITE_COUNTER};
    });
    const valid=resolved.filter(x=>x.id);
    if(valid.length){
      try{
        const metrics=valid.flatMap(x=>['ym:s:goal'+x.id+'reaches','ym:s:goal'+x.id+'visits']);
        const data=await report(RETAIL_SITE_COUNTER,{metrics:metrics.join(','),dimensions:'ym:s:date',sort:'ym:s:date',limit:400});
        const values=totals(data,metrics.length),days=daily(data,metrics.length);
        valid.forEach((x,i)=>Object.assign(x,{reaches:values[i*2],visits:values[i*2+1],sampled:!!data.sampled,
          daily:days.map(d=>({date:d.date,reaches:d.values[i*2],visits:d.values[i*2+1]}))}));
      }catch(e){valid.forEach(x=>x.error=errors(e));}
    }
    return resolved;
  };
  const configured=[...new Set(String(env.METRIKA_RETAIL_COUNTER_IDS||'').split(',').map(x=>x.trim()).filter(Boolean))];
  const additional=async()=>{
    const result=[];
    // Query counters separately to avoid double-counting sessions or users across counters.
    for(const group of chunks(configured,4)){
      const rows=await Promise.all(group.map(async id=>{
        if(id===RETAIL_SITE_COUNTER)return {id,skipped:true,error:'Основной счётчик уже представлен статистикой /retail/; общий трафик сайта не считается розничным.'};
        if(!/^\d+$/.test(id))return {id,error:'Некорректный ID счётчика'};
        try{
          const data=await report(id,{metrics:'ym:s:visits,ym:s:users'});
          const [visits,users]=totals(data,2);
          return {id,visits,users,sampled:!!data.sampled};
        }catch(e){return {id,visits:null,users:null,error:errors(e)};}
      }));
      result.push(...rows);
    }
    return result;
  };
  const [site,goals,counters]=await Promise.all([retailVisits(),retailGoals(),additional()]);
  return json({from,to,counterId:RETAIL_SITE_COUNTER,site,goals,counters,fetchedAt:new Date().toISOString()});
}

/* -------------------- INTEGRATION RESOLUTION -------------------- */

async function resolveMetrikaCounterId(env, headers) {
  if (env.METRIKA_COUNTER_ID) return String(env.METRIKA_COUNTER_ID);
  if (!env.SITE_URL) throw new Error('Для автоопределения счётчика добавьте SITE_URL или укажите METRIKA_COUNTER_ID вручную.');
  const data = await apiGet('https://api-metrika.yandex.net/management/v1/counters', headers);
  const counters = Array.isArray(data?.counters) ? data.counters : [];
  const wanted = normalizeHost(env.SITE_URL);
  const matches = counters.filter(c => normalizeHost(c?.site) === wanted || (c?.mirrors || []).some(m => normalizeHost(m) === wanted));
  if (matches.length === 1) return String(matches[0].id);
  if (!matches.length && counters.length === 1) return String(counters[0].id);
  const available = counters.slice(0,8).map(c => `${c.id}: ${c.site || c.name || 'без адреса'}`).join('; ');
  throw new Error(`Не удалось однозначно выбрать счётчик Метрики для ${env.SITE_URL}. Укажите METRIKA_COUNTER_ID вручную. Доступны: ${available || 'нет доступных счётчиков'}`);
}

async function resolveWebmasterHostId(env, headers, uid) {
  if (env.WEBMASTER_HOST_ID) return String(env.WEBMASTER_HOST_ID);
  if (!env.SITE_URL) throw new Error('Для автоопределения сайта Вебмастера добавьте SITE_URL или укажите WEBMASTER_HOST_ID вручную.');
  const data = await apiGet(`https://api.webmaster.yandex.net/v4/user/${encodeURIComponent(uid)}/hosts`, headers);
  const hosts = Array.isArray(data?.hosts) ? data.hosts : [];
  const wanted = normalizeHost(env.SITE_URL);
  const matches = hosts.filter(h => [h?.ascii_host_url, h?.unicode_host_url].some(x => normalizeHost(x) === wanted));
  if (matches.length === 1) return String(matches[0].host_id);
  if (!matches.length && hosts.length === 1) return String(hosts[0].host_id);
  const available = hosts.slice(0,8).map(h => `${h.host_id}: ${h.unicode_host_url || h.ascii_host_url || 'без адреса'}`).join('; ');
  throw new Error(`Не удалось однозначно выбрать сайт Вебмастера для ${env.SITE_URL}. Укажите WEBMASTER_HOST_ID вручную. Доступны: ${available || 'нет доступных сайтов'}`);
}

function normalizeHost(value) {
  if (!value) return '';
  try {
    const raw = String(value).trim();
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return u.hostname.toLowerCase().replace(/^www\./,'');
  } catch {
    return String(value).toLowerCase().replace(/^https?:\/\//,'').replace(/^www\./,'').split('/')[0].split(':')[0];
  }
}

async function saveResolved(env, source, externalId, label) {
  await env.DB.prepare(`INSERT INTO resolved_integrations(source,external_id,label,updated_at) VALUES(?,?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(source) DO UPDATE SET external_id=excluded.external_id,label=excluded.label,updated_at=CURRENT_TIMESTAMP`)
    .bind(source, String(externalId || ''), String(label || '')).run();
}

/* -------------------- HELPERS -------------------- */

function withParams(url, params) {
  const u = new URL(url);
  for (const [k,v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) v.forEach(x => u.searchParams.append(k, x)); else u.searchParams.set(k, v);
  }
  return u.toString();
}
async function apiGet(url, headers = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let r;
    try { r = await fetch(url, { headers, signal: AbortSignal.timeout(22000) }); }
    catch (e) {
      if (attempt === 0) { await new Promise(resolve => setTimeout(resolve, 600)); continue; }
      throw new Error(`API ${new URL(url).hostname}: ${e?.message || 'сетевая ошибка / таймаут'}`);
    }
    const body = await r.text();
    if (!r.ok) {
      if (attempt === 0 && [429, 500, 502, 503, 504].includes(r.status)) {
        await new Promise(resolve => setTimeout(resolve, r.status === 429 ? 1500 : 600));
        continue;
      }
      throw new Error(`${new URL(url).hostname}: HTTP ${r.status} — ${body.slice(0, 350)}`);
    }
    try { return JSON.parse(body); }
    catch { throw new Error(`API ${new URL(url).hostname} вернул некорректный JSON: ${body.slice(0, 200)}`); }
  }
}
function requiredResult(result, name) { if (result.status === 'rejected') throw new Error(`${name}: ${result.reason?.message || result.reason}`); return result.value; }
function optionalResult(result) { return result.status === 'fulfilled' ? result.value : { data: [], totals: [] }; }
function num(v) { const x = Number(String(v ?? 0).replace(',','.')); return Number.isFinite(x) ? x : 0; }
function dateOnly(d) { return d.toISOString().slice(0,10); }
function dimensionName(d) { return d?.name ?? d?.id ?? ''; }
function chunks(arr, size) { const out=[]; for(let i=0;i<arr.length;i+=size) out.push(arr.slice(i,i+size)); return out; }
function parseDirectTsv(text) {
  const lines = text.split(/\r?\n/).filter(Boolean);
  const headerIndex = lines.findIndex(x => x.startsWith('Date\t'));
  if (headerIndex < 0) return [];
  const headers = lines[headerIndex].split('\t');
  return lines.slice(headerIndex+1).filter(x => !x.startsWith('Total rows:')).map(line => {
    const vals = line.split('\t'); return Object.fromEntries(headers.map((h,i) => [h, vals[i]]));
  });
}
async function logSync(env, source, statusValue, message) {
  await env.DB.prepare(`INSERT INTO sync_log(source,last_sync,status,message) VALUES(?,datetime('now'),?,?) ON CONFLICT(source) DO UPDATE SET last_sync=datetime('now'),status=excluded.status,message=excluded.message`)
    .bind(source,statusValue,message).run();
}
async function shortHash(value) { return (await sha256Hex(value)).slice(0,20); }
