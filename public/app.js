(() => {
  'use strict';

  const fmt = new Intl.NumberFormat('ru-RU');
  const money = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 });
  const num = v => Number(v || 0);
  const sum = (arr, key) => (arr || []).reduce((a, x) => a + num(typeof key === 'function' ? key(x) : x?.[key]), 0);
  const avg = (arr, key) => (arr || []).length ? sum(arr, key) / arr.length : 0;
  const median = values => { const a = (values || []).map(num).filter(Number.isFinite).sort((x,y)=>x-y); if(!a.length)return 0; const m=Math.floor(a.length/2); return a.length%2?a[m]:(a[m-1]+a[m])/2; };
  const pct = (v, d=1) => v === null || v === undefined || !Number.isFinite(Number(v)) ? '—' : `${Number(v).toFixed(d).replace('.', ',')}%`;
  const esc = s => String(s ?? '').replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
  const iso = d => new Date(d).toISOString().slice(0,10);
  const localISO = d => {const t=new Date(d);return [t.getFullYear(),String(t.getMonth()+1).padStart(2,'0'),String(t.getDate()).padStart(2,'0')].join('-');};
  const dateRu = s => s ? new Date(`${String(s).slice(0,10)}T12:00:00`).toLocaleDateString('ru-RU',{day:'2-digit',month:'short'}) : '—';
  const dateTimeRu = s => s ? new Date(s.replace(' ','T')+'Z').toLocaleString('ru-RU') : '—';
  const duration = sec => { const s=Math.max(0,Math.round(num(sec))); return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`; };
  const clamp = (x,a,b) => Math.max(a,Math.min(b,x));
  const relDelta = (current, previous) => previous ? (current-previous)/previous*100 : null;
  const ppDelta = (current, previous) => Number.isFinite(current)&&Number.isFinite(previous) ? current-previous : null;
  let selectedRange = (()=>{ const to=new Date(); to.setHours(12,0,0,0); const from=new Date(to); from.setDate(from.getDate()-29); return {from:localISO(from),to:localISO(to)}; })();
  const rangeDays = () => { const a=new Date(`${selectedRange.from}T12:00:00`),b=new Date(`${selectedRange.to}T12:00:00`); return Math.max(1,Math.round((b-a)/86400000)+1); };
  const rangeLabel = () => `${new Date(`${selectedRange.from}T12:00:00`).toLocaleDateString('ru-RU')} — ${new Date(`${selectedRange.to}T12:00:00`).toLocaleDateString('ru-RU')}`;
  const dayStart = (days, offset=0) => { const d=new Date(`${selectedRange.to}T12:00:00`); d.setHours(0,0,0,0); d.setDate(d.getDate()-(days-1)-offset); return d; };
  const inWindow = (date, days, offset=0) => { if(!date)return false; const d=new Date(`${String(date).slice(0,10)}T12:00:00`); const start=dayStart(days,offset); const end=dayStart(1,offset); end.setHours(23,59,59,999); return d>=start&&d<=end; };
  const statusLabel = s => ({ok:'Синхронизировано',partial:'Частично',pending:'Ожидает',error:'Ошибка'}[s] || 'Нет синхронизации');
  const RU_LABELS = new Map(Object.entries({
    'Search engine traffic':'Переходы из поисковых систем','Direct traffic':'Прямые заходы','Link traffic':'Переходы по ссылкам на сайтах','Ad traffic':'Переходы по рекламе','Internal traffic':'Внутренние переходы','Mailing traffic':'Переходы из рассылок','Social network traffic':'Переходы из социальных сетей','Messenger traffic':'Переходы из мессенджеров','Recommendation system traffic':'Переходы из рекомендательных систем','Undefined':'Не определено','Other':'Прочее',
    'desktop':'Компьютеры','Desktop':'Компьютеры','mobile phone':'Смартфоны','Mobile phone':'Смартфоны','smartphone':'Смартфоны','Smartphone':'Смартфоны','tablet':'Планшеты','Tablet':'Планшеты','TV':'ТВ','tv':'ТВ',
    'Russia':'Россия','Russian Federation':'Россия','Moscow':'Москва','Moscow and Moscow Oblast':'Москва и Московская область','Moscow Oblast':'Московская область','Saint Petersburg':'Санкт-Петербург','St Petersburg':'Санкт-Петербург','Saint Petersburg and Leningrad Oblast':'Санкт-Петербург и Ленинградская область','Leningrad Oblast':'Ленинградская область','Krasnodar Krai':'Краснодарский край','Rostov Oblast':'Ростовская область','Sverdlovsk Oblast':'Свердловская область','Nizhny Novgorod Oblast':'Нижегородская область','Novosibirsk Oblast':'Новосибирская область','Republic of Tatarstan':'Республика Татарстан','Samara Oblast':'Самарская область','Chelyabinsk Oblast':'Челябинская область','Voronezh Oblast':'Воронежская область','Perm Krai':'Пермский край','Bashkortostan':'Республика Башкортостан'
  }));
  function ruLabel(v,type='generic'){
    const raw=String(v??'').trim(); if(!raw)return 'Не определено'; if(RU_LABELS.has(raw))return RU_LABELS.get(raw);
    const low=raw.toLowerCase();
    if(type==='device'){if(/desktop|computer|pc/.test(low))return 'Компьютеры';if(/mobile|phone|smart/.test(low))return 'Смартфоны';if(/tablet/.test(low))return 'Планшеты';if(/tv|television/.test(low))return 'ТВ';}
    if(type==='source'){if(/search/.test(low))return 'Переходы из поисковых систем';if(/direct/.test(low))return 'Прямые заходы';if(/social/.test(low))return 'Переходы из социальных сетей';if(/messenger/.test(low))return 'Переходы из мессенджеров';if(/mail/.test(low))return 'Переходы из рассылок';if(/ad|advert/.test(low))return 'Переходы по рекламе';if(/link|referral/.test(low))return 'Переходы по ссылкам на сайтах';}
    return raw;
  }
  function goalPrimary(category){const map=state.meta?.goalMapping||{},arr=category==='form'?(map.forms||[]):(map.email||[]),id=category==='form'?map.primaryFormGoalId:map.primaryEmailGoalId;return arr.find(x=>String(x.id)===String(id))||arr.find(x=>x.selected)||null;}

  const blank = () => ({
    site:[], sitePeriods:{}, sources:[], pages:[], searchEngines:[], searchPhrases:[], utm:[], devices:[], regions:[], goals:[],
    seo:[], seoSummary:null, webmasterTotals:null, webmasterSeoMeta:null, seoIndex:[], seoProblems:[], gscDaily:[], gscQueries:[], gscPages:[], gscDevices:[],
    adsMeta:[], adsDaily:[], social:[], socialDaily:[], email:[], emailLinks:[], businessDaily:[], businessQueries:[], workspace:[], syncLog:[],
    meta:{metrikaCounterId:null,webmasterHostId:null,gscProperty:null,vkGroupId:null,siteUrl:null,goalMapping:{email:[],forms:[]}}
  });

  let state = blank();
  let apiStatus = { mode:'empty', integrations:{}, runtime:{} };
  let charts = {};
  let currentUser = null;
  let adChannelFilter = 'Все';
  // Всё рабочее состояние живёт на сервере в D1.
  async function apiFetch(url,options={}){
    const h=new Headers(options.headers||{});
    const r=await fetch(url,{...options,headers:h,credentials:'include',cache:'no-store',signal:options.signal||AbortSignal.timeout(options.method==='POST'?90000:25000)});
    if(r.status===401 && !url.includes('/api/auth/'))showAuth('Сессия истекла. Войдите снова, чтобы получить свежие данные.');
    return r;
  }
  async function fetchJson(url,options={}){
    const r=await apiFetch(url,options),d=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(d.error||`HTTP ${r.status} · ${url}`);
    return d;
  }
  const SYNC_CONCURRENCY=3;
  let syncBusy=false;
  let lastForegroundRefresh=0;
  // A user-requested sync should be prioritized over the remaining automatic jobs.
  const pendingManualSync=[];
  const activeSyncSources=new Set();
  const AUTO_FRESH_HOURS={metrika:8,webmaster:12,searchconsole:12,ybusiness:12,direct:8,vkads:12,vksocial:24,telegram:24,maxsocial:24,dzen:24,unisender:12};
  function syncLabel(source){return integrations.find(x=>x[0]===source)?.[1]||source;}
  function updateSyncButtonStates(){
    document.querySelectorAll('.sync-one').forEach(b=>{
      const source=b.dataset.source,active=activeSyncSources.has(source),queued=pendingManualSync.includes(source);
      b.disabled=active||queued||!apiStatus.integrations?.[source]?.configured;
      b.textContent=active?'Обновляется…':queued?'В очереди…':'Синхронизировать';
    });
  }
  async function runSyncQueue(sources,automatic=false){
    const requested=[...new Set((sources||[]).filter(Boolean))];
    if(!requested.length)return;
    if(syncBusy){
      if(!automatic){
        const added=requested.filter(source=>!activeSyncSources.has(source)&&!pendingManualSync.includes(source));
        pendingManualSync.push(...added);
        updateSyncButtonStates();
        if(added.length)showAlert('Ручная синхронизация в очереди с приоритетом: '+added.map(syncLabel).join(', ')+'. Текущие запросы завершатся первыми.');
        else showAlert('Этот источник уже обновляется либо ожидает выполнения.');
        const progress=document.getElementById('syncProgress');
        if(progress&&added.length)progress.textContent='Ручное обновление в очереди: '+added.map(syncLabel).join(', ');
      }
      return;
    }
    syncBusy=true;
    const progress=document.getElementById('syncProgress');
    const results=[],processed=new Set();
    let cursor=0,completed=0,manualProcessed=0;
    try{
      const worker=async()=>{
        while(cursor<requested.length||pendingManualSync.length){
          const manual=pendingManualSync.length>0;
          const source=manual?pendingManualSync.shift():requested[cursor++];
          if(!source||processed.has(source)||activeSyncSources.has(source))continue;
          processed.add(source);
          activeSyncSources.add(source);
          if(progress)progress.textContent='Обновляются: '+[...activeSyncSources].map(syncLabel).join(', ')+' · выполнено '+completed;
          updateSyncButtonStates();
          try{
            const data=await fetchJson('/api/sync/'+encodeURIComponent(source),{method:'POST',signal:AbortSignal.timeout(180000)});
            results.push({source,ok:!['partial','error','pending'].includes(data.syncStatus),status:data.syncStatus||'ok',message:data.syncMessage||data.message||'Обновлено'});
          }catch(e){
            results.push({source,ok:false,message:e.message||'Ошибка синхронизации'});
          }finally{
            activeSyncSources.delete(source);
            completed++;
            if(manual)manualProcessed++;
            updateSyncButtonStates();
            if(progress)progress.textContent='Синхронизация: выполнено '+completed+' · в работе '+activeSyncSources.size+(pendingManualSync.length?' · ручных запросов в очереди '+pendingManualSync.length:'');
          }
        }
      };
      await Promise.all(Array.from({length:Math.min(SYNC_CONCURRENCY,requested.length)},()=>worker()));
      await Promise.all([loadData(),fetchStatus()]);
      const failures=results.filter(x=>!x.ok);
      if(progress)progress.textContent=failures.length?completed+' проверено · ошибок '+failures.length:completed+' источников проверено · данные обновлены';
      if(failures.length)showAlert('Ошибки '+failures.length+' источников: '+failures.map(x=>x.source+': '+x.message).join('; ').slice(0,450)+'. Подробности — в «Интеграциях».','error');
      else if(!automatic||manualProcessed)showAlert('Успешно синхронизировано '+completed+' источников.','success');
    }finally{
      syncBusy=false;
      activeSyncSources.clear();
      updateSyncButtonStates();
      // Cover manual clicks made while the post-sync dashboard was being refreshed.
      const remaining=pendingManualSync.splice(0);
      if(remaining.length)void runSyncQueue(remaining,false).catch(e=>showAlert(e.message||'Ошибка синхронизации','error'));
    }
  }
  function staleSources(){
    const now=Date.now();
    return Object.entries(AUTO_FRESH_HOURS).filter(([id,hours])=>{
      const x=apiStatus.integrations?.[id];if(!x?.configured)return false;
      const ts=x.lastSync?Date.parse(String(x.lastSync).replace(' ','T')+'Z'):0;
      const coolDown=x.status==='error'?2:hours;
      return !Number.isFinite(ts)||!ts||now-ts>coolDown*3600000;
    }).map(([id])=>id);
  }
  async function refreshStaleSources(){if(syncBusy||!currentUser)return;
    const sources=staleSources();if(sources.length)await runSyncQueue(sources,true);
  }
  async function checkVersion(){
    try{const {version}=await fetchJson('/api/version');
      if(version&&version!=='2.10.2'&&document.visibilityState==='visible'&&!window.CSRetail?.isImporting?.()){
        showAlert(`Выпущена новая версия ${version}. Обновляю интерфейс…`);
        window.location.reload();
      }
    }catch{}
  }

  function showAlert(text,type=''){const el=document.getElementById('globalAlert');el.textContent=text;el.className=`alert ${type}`;el.hidden=false;clearTimeout(showAlert.t);showAlert.t=setTimeout(()=>el.hidden=true,7000);}

  function showAuth(message=''){currentUser=null;document.getElementById('appShell').hidden=true;document.getElementById('authScreen').hidden=false;const e=document.getElementById('authError');e.textContent=message;e.hidden=!message;document.getElementById('passwordInput').value='';}
  async function showApp(user){
    currentUser=user||'admin';document.getElementById('authScreen').hidden=true;
    document.getElementById('appShell').hidden=false;document.getElementById('accountName').textContent=currentUser;
    renderAll();await Promise.all([fetchStatus(),loadData()]);
    window.CSRetail?.init();
    lastForegroundRefresh=Date.now();
    // Opening the dashboard only reads saved analytics; connector updates run on cron
    // or when the user explicitly selects a source.
    const progress=document.getElementById('syncProgress');
    if(progress)progress.textContent='Данные сохраняются на сервере. Автообновление работает по расписанию; здесь можно синхронизировать выбранные источники вручную.';
    checkVersion();
  }
  async function initAuth(){try{const r=await apiFetch('/api/auth/session');const d=await r.json().catch(()=>({}));if(r.ok&&d.authenticated)return showApp(d.user);showAuth();}catch(e){showAuth(`Не удалось связаться с сервером: ${e.message||'ошибка сети'}`)}}
  async function login(e){e.preventDefault();const btn=document.getElementById('loginBtn'),err=document.getElementById('authError');err.hidden=true;btn.disabled=true;btn.textContent='Проверяю…';try{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',cache:'no-store',body:JSON.stringify({username:document.getElementById('loginInput').value.trim(),password:document.getElementById('passwordInput').value})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||`Ошибка входа ${r.status}`);await showApp(d.user||'admin');}catch(ex){err.textContent=ex.message||'Не удалось войти';err.hidden=false;}finally{btn.disabled=false;btn.textContent='Войти';}}
  async function logout(){try{await apiFetch('/api/auth/logout',{method:'POST'})}catch{}showAuth();}

  async function fetchStatus(){try{apiStatus=await fetchJson('/api/status');renderIntegrations();renderHealth();return true;}
    catch(e){showAlert(`Не удалось проверить интеграции: ${e.message}`,'error');return false;}}

  async function loadData(){try{
      const data=await fetchJson('/api/dashboard');
      state={...blank(),...data};await loadRangeData(true);renderAll();
      window.CSRetail?.load(selectedRange.from,selectedRange.to,state.sources,state.utm);
      return true;
    }catch(e){showAlert(`Не удалось загрузить аналитику: ${e.message}`,'error');renderAll();return false;}}

  async function loadRangeData(silent=false){
    try{
      const r=await apiFetch(`/api/range?from=${encodeURIComponent(selectedRange.from)}&to=${encodeURIComponent(selectedRange.to)}`);
      const d=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(d.error||'Не удалось загрузить выбранный период');
      if(d.metrika){
        const keys=['sources','pages','devices','regions','searchEngines','utm','searchPhrases','goals'];
        for(const k of keys){
          const incoming=d.metrika[k];
          if(!Array.isArray(incoming))continue;
          // Пустой частичный ответ API не должен стирать уже синхронизированные данные.
          if(incoming.length || !Array.isArray(state[k]) || !state[k].length)state[k]=incoming;
        }
      }
      if(Array.isArray(d.webmaster?.seo)&&d.webmaster.seo.length)state.seo=d.webmaster.seo;
      state.webmasterTotals=d.webmaster?.totals||null;
      state.webmasterSeoMeta=d.webmaster?.seoMeta||null;
      if(d.searchConsole){
        if(Array.isArray(d.searchConsole.daily)&&d.searchConsole.daily.length)state.gscDaily=d.searchConsole.daily;
        if(Array.isArray(d.searchConsole.queries)&&d.searchConsole.queries.length)state.gscQueries=d.searchConsole.queries;
        if(Array.isArray(d.searchConsole.pages)&&d.searchConsole.pages.length)state.gscPages=d.searchConsole.pages;
        if(Array.isArray(d.searchConsole.devices)&&d.searchConsole.devices.length)state.gscDevices=d.searchConsole.devices;
        if(d.searchConsole.property)state.meta.gscProperty=d.searchConsole.property;
      }
      const warnings=[...(d.warnings||[]),...(d.metrika?.warnings||[])];
      state.rangeMeta={from:d.from||selectedRange.from,to:d.to||selectedRange.to,warnings};
      if(!silent&&warnings.length)showAlert(`Период обновлён частично: ${warnings.join(' · ')}`,'');
    }catch(e){if(!silent)showAlert(e.message||'Не удалось обновить выбранный период','error');}
  }
  async function applyDateRange(from,to,retailFirst=false){
    if(!from||!to)return;
    const a=new Date(`${from}T12:00:00`),b=new Date(`${to}T12:00:00`);if(Number.isNaN(a.getTime())||Number.isNaN(b.getTime())||a>b){showAlert('Начальная дата должна быть раньше конечной.','error');return;}
    const days=Math.floor((b-a)/86400000)+1;if(days>366){showAlert('Выберите период не длиннее 366 дней.','error');return;}
    selectedRange={from,to};
    const period=document.getElementById('periodSelect');if(period)period.value=String(days);
    const report=document.getElementById('reportPeriod');if(report)report.value=String(days);
    const label=document.getElementById('activeRangeLabel');if(label)label.textContent=rangeLabel();
    const rlabel=document.getElementById('reportRangeLabel');if(rlabel)rlabel.textContent=rangeLabel();
    showAlert('Обновляю аналитику для выбранного периода…');
    const retail=window.CSRetail?.load(from,to);
    const other=loadRangeData(false).then(()=>renderAll());
    if(retailFirst){void other.catch(()=>{});return retail;}
    await Promise.all([other,retail]);
  }
  window.CSMarketingSetRetailRange=(from,to)=>{
    const days=(Date.parse(to+'T12:00:00Z')-Date.parse(from+'T12:00:00Z'))/86400000+1;
    if(!Number.isFinite(days)||days<1||days>366)throw Error('Выберите период не длиннее 366 дней.');
    refreshDateBounds();
    const start=document.getElementById('dateFrom'),end=document.getElementById('dateTo');
    start.value=from;end.value=to;
    return applyDateRange(from,to,true);
  };
  function setPreset(days){const to=new Date();to.setHours(12,0,0,0);const from=new Date(to);if(days===0)from.setDate(1);else from.setDate(from.getDate()-(days-1));refreshDateBounds();document.getElementById('dateFrom').value=localISO(from);document.getElementById('dateTo').value=localISO(to);void applyDateRange(localISO(from),localISO(to));}
  async function syncOne(source){await runSyncQueue([source],false);}
  async function syncAll(){
    const sources=Object.keys(AUTO_FRESH_HOURS).filter(id=>apiStatus.integrations?.[id]?.configured);
    if(!sources.length){showAlert('Нет источников, доступных для синхронизации. Проверьте Cloudflare Secrets.','error');return;}
    await runSyncQueue(sources,false);
  }

  function destroyChart(id){if(charts[id]){charts[id].destroy();delete charts[id];}}
  function chart(id,type,data,options={}){const c=document.getElementById(id);if(!c||!window.Chart)return;destroyChart(id);charts[id]=new Chart(c,{type,data,options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{display:false},tooltip:{enabled:true}},scales:type==='doughnut'?{}:{x:{grid:{display:false},ticks:{color:'#8a94a6',maxRotation:0}},y:{beginAtZero:true,grid:{color:'#edf0f4'},ticks:{color:'#8a94a6'}}},...options}});}
  function metricGrid(id,items){const el=document.getElementById(id);if(!el)return;el.innerHTML=items.map(x=>`<article class="metric-card"><div class="metric-top"><div class="metric-title">${esc(x.title)}</div>${x.delta===undefined||x.delta===null?'':`<span class="delta ${x.delta>0?'up':x.delta<0?'down':'flat'}">${x.delta>0?'+':''}${Number(x.delta).toFixed(1).replace('.',',')}%</span>`}</div><div class="metric-value">${x.value}</div><div class="metric-note">${esc(x.note||'')}</div></article>`).join('');}
  function pill(text,cls='info'){return `<span class="status ${cls}">${esc(text)}</span>`;}
  function issueHtml(x){return `<div class="issue-item"><div class="issue-icon ${x.level}">${x.level==='high'?'!':x.level==='medium'?'↗':'i'}</div><div><div class="issue-title">${esc(x.title)}</div><div class="issue-text">${esc(x.text)}</div>${x.action?`<div class="issue-action">${esc(x.action)}</div>`:''}${x.evidence?`<div class="issue-evidence">${esc(x.evidence)}</div>`:''}</div></div>`;}
  function rowsFor(arr,days,offset=0){return (arr||[]).filter(x=>inWindow(x.date,days,offset));}

  // Verified metric dates come from the most recent successful Yandex goal-specific API call.
  // Never interpret old cached zeros or an API failure as confirmed zero conversions.
  function goalCoverageFor(kind){
    const c=state.meta?.goalCoverage,map=state.meta?.goalMapping||{};
    const goalId=kind==='form'?map.primaryFormGoalId:map.primaryEmailGoalId;
    const cacheId=kind==='form'?c?.formGoalId:c?.emailGoalId;
    if(!c||!goalId||String(goalId)!==String(cacheId))return new Set();
    return new Set(Array.isArray(kind==='form'?c.formDates:c.emailDates)?(kind==='form'?c.formDates:c.emailDates):[]);
  }
  function siteSummary(days,offset=0){
    const rows=rowsFor(state.site,days,offset);if(!rows.length)return null;
    const visits=sum(rows,'visits'),formDates=goalCoverageFor('form'),emailDates=goalCoverageFor('email');
    const formConfirmed=rows.filter(r=>formDates.has(r.date));
    const emailConfirmed=rows.filter(r=>emailDates.has(r.date));
    const formComplete=formConfirmed.length===rows.length,emailComplete=emailConfirmed.length===rows.length;
    return {visits,users:sum(rows,'users'),pageviews:sum(rows,'pageviews'),
      bounce:visits?sum(rows,x=>num(x.bounceRate)*num(x.visits))/visits:avg(rows,'bounceRate'),
      depth:visits?sum(rows,x=>num(x.depth)*num(x.visits))/visits:avg(rows,'depth'),
      duration:visits?sum(rows,x=>num(x.duration)*num(x.visits))/visits:avg(rows,'duration'),
      newVisitors:visits?sum(rows,x=>num(x.newVisitors)*num(x.visits))/visits:avg(rows,'newVisitors'),
      goals:sum(rows,'conversions'),
      emailClicks:sum(rows,'emailClicks'),
      formSubmits:sum(rows,'formSubmits'),
      // Preserve separately the previous D1 snapshot for display. It is not audit-verified.
      formSaved:rows.some(r=>r.formSubmits!=null)?sum(rows.filter(r=>r.formSubmits!=null),'formSubmits'):null,
      emailSaved:rows.some(r=>r.emailClicks!=null)?sum(rows.filter(r=>r.emailClicks!=null),'emailClicks'):null,
      formConfirmedDays:formConfirmed.length,formTotalDays:rows.length,
      emailConfirmedDays:emailConfirmed.length,emailTotalDays:rows.length,
      partialFormSubmits:sum(formConfirmed,'formSubmits')};
  }
  function siteCompare(days){
    const c=siteSummary(days),p=siteSummary(days,days);
    return {c,p,d:(k)=>c&&p&&c[k]!=null&&p[k]!=null?relDelta(num(c[k]),num(p[k])):null};
  }
  // Primary dashboard goal is now the same campaign conversion metric used in Ads.
  // These are advertising conversions, which may include store-category transitions.
  function directConversions(days,offset=0){
    const rows=rowsFor(state.adsDaily,days,offset).filter(x=>x.channel==='Яндекс Директ');
    const daily=new Map();
    for(const row of rows){
      const date=String(row.date||'').slice(0,10);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date))continue;
      daily.set(date,(daily.get(date)||0)+num(row.conversions));
    }
    const dates=[...daily.keys()].sort();
    return {conversions:dates.length?sum(rows,'conversions'):null,daily,
      lastDate:dates.at(-1)||null,daysWithReports:dates.length,
      campaigns:new Set(rows.map(x=>String(x.campaignId))).size};
  }
  function seoSummary(){if(!state.seo.length&&!state.seoSummary)return null;const shows=sum(state.seo,'shows'),clicks=sum(state.seo,'clicks');const weightedPos=shows?sum(state.seo,x=>num(x.position)*num(x.shows))/shows:avg(state.seo,'position');return {shows,clicks,ctr:shows?clicks/shows*100:0,position:weightedPos,...(state.seoSummary||{})};}
  function gscSummary(days,offset=0){const rows=rowsFor(state.gscDaily,days,offset);if(!rows.length)return null;const clicks=sum(rows,'clicks'),impressions=sum(rows,'impressions');return {clicks,impressions,ctr:impressions?clicks/impressions*100:0,position:impressions?sum(rows,x=>num(x.position)*num(x.impressions))/impressions:avg(rows,'position'),rows};}
  const scoreClamp=v=>Math.round(clamp(Number(v)||0,0,100));
  const logScore=(value,target)=>{const v=Math.max(0,num(value)),t=Math.max(1,num(target));return scoreClamp(Math.log1p(v)/Math.log1p(t)*100);};
  const rateScore=(value,target)=>scoreClamp(num(value)/Math.max(.0001,num(target))*100);
  const trendScore=(current,previous)=>{if(!previous&&current>0)return 55;if(!previous)return 50;const d=relDelta(current,previous);return scoreClamp(50+clamp(d||0,-100,100)*.45);};

  function channelPerformance(days){
    const rows=[];
    const allAds=aggregateAds(days,'Все'),prevAds=aggregateAds(days,'Все',days);
    const purposeRows=(arr,purpose)=>arr.filter(x=>campaignPurpose(x)===purpose);
    const promoPurposes=new Set(['Продвижение Telegram','Продвижение Дзена','Продвижение MAX']);
    const yDirect=allAds.filter(x=>x.channel==='Яндекс Директ'&&!promoPurposes.has(campaignPurpose(x)));
    const yDirectPrev=prevAds.filter(x=>x.channel==='Яндекс Директ'&&!promoPurposes.has(campaignPurpose(x)));
    const paidDefs=[
      ['Яндекс Директ',yDirect,yDirectPrev,'Реклама','acquisition'],
      ['VK Реклама',allAds.filter(x=>x.channel==='VK Реклама'),prevAds.filter(x=>x.channel==='VK Реклама'),'Реклама','awareness'],
      ['Telegram через Директ',purposeRows(allAds,'Продвижение Telegram'),purposeRows(prevAds,'Продвижение Telegram'),'Реклама','channel-promo'],
      ['Дзен через Директ',purposeRows(allAds,'Продвижение Дзена'),purposeRows(prevAds,'Продвижение Дзена'),'Реклама','channel-promo'],
      ['MAX через Директ',purposeRows(allAds,'Продвижение MAX'),purposeRows(prevAds,'Продвижение MAX'),'Реклама','channel-promo']
    ];
    const paidTotals=paidDefs.map(([,a])=>adTotals(a));
    const maxPaidConv=Math.max(1,...paidTotals.map(x=>x.conversions));
    const maxPaidClicks=Math.max(1,...paidTotals.map(x=>x.clicks));
    const comparableMedian=(tier,key)=>median(paidDefs.map((x,i)=>x[4]===tier?paidTotals[i]?.[key]:0).filter(x=>x!==null&&x>0))||0;

    paidDefs.forEach(([name,a,prev,type,resultTier],i)=>{
      const t=paidTotals[i],pt=adTotals(prev),has=a.length>0&&(t.clicks>0||t.spend>0||t.impressions>0||t.conversions>0);
      if(!has){rows.push({name,type,score:null,hasData:false,primary:'Нет данных',quality:'—',cost:'—',trend:null,comment:'Кампаний или статистики за период нет.'});return;}
      const conv=logScore(t.conversions,maxPaidConv),click=logScore(t.clicks,maxPaidClicks);
      let businessImpact=0;
      if(resultTier==='acquisition'){
        // Основной Директ ведёт к заявке/клиентскому контакту, поэтому он получает самый высокий вес в воронке.
        businessImpact=t.conversions>0?scoreClamp(65+conv*.25+click*.10):t.clicks>0?scoreClamp(55+click*.35):0;
      }else if(resultTier==='channel-promo'){
        // Конверсия кампании на Telegram/Дзен/MAX — полезное действие для роста канала, но не равна клиентской заявке.
        businessImpact=t.conversions>0?scoreClamp(25+conv*.25+click*.08):scoreClamp(click*.36);
      }else{
        // Охватная/социальная реклама без подтверждённых заявок не должна обгонять лидогенерацию только за счёт показов и кликов.
        businessImpact=t.conversions>0?scoreClamp(45+conv*.30+click*.10):scoreClamp(click*.35);
      }
      const medTierCpa=comparableMedian(resultTier,'cpa'),medTierCpc=comparableMedian(resultTier,'cpc');
      let efficiency=35;
      if(t.conversions&&t.cpa&&medTierCpa)efficiency=scoreClamp(65+(medTierCpa/t.cpa-1)*25);
      else if(t.clicks&&t.cpc&&medTierCpc)efficiency=scoreClamp(65+(medTierCpc/t.cpc-1)*20);
      else if(t.spend>0)efficiency=20;
      const quality=t.conversions?rateScore(t.cvr,8):rateScore(t.ctr,2.5);
      const traffic=click;
      const currentSignal=t.conversions||t.clicks,previousSignal=pt.conversions||pt.clicks;
      const tr=trendScore(currentSignal,previousSignal);
      let score=scoreClamp(businessImpact*.60+efficiency*.15+quality*.10+traffic*.05+tr*.10);
      if(resultTier==='channel-promo')score=Math.min(score,68);
      if(resultTier==='awareness'&&!t.conversions)score=Math.min(score,48);
      const primary=resultTier==='acquisition'&&t.conversions
        ?`${fmt.format(t.conversions)} заявок · ${fmt.format(t.clicks)} кликов`
        :resultTier==='channel-promo'&&t.conversions
          ?`${fmt.format(t.conversions)} целевых действий`
          :t.conversions?`${fmt.format(t.conversions)} конв.`:`${fmt.format(t.clicks)} кликов`;
      const comment=resultTier==='acquisition'
        ?'Заявки и клики из основного Директа имеют максимальный вес как результат нижней части воронки.'
        :resultTier==='channel-promo'
          ?'Переходы и действия для роста канала полезны, но весят ниже клиентской заявки.'
          :t.conversions
            ?'Есть подтверждённые конверсии; они важнее охвата и показов.'
            :'Показы и клики без заявок ограничены по баллу и не могут обогнать лидогенерацию только объёмом.';
      rows.push({name,type,score,hasData:true,primary,quality:t.conversions?`CVR ${pct(t.cvr)}`:`CTR ${pct(t.ctr)}`,cost:t.spend?`${money.format(t.spend)} · ${t.cpa!==null?`CPA ${money.format(t.cpa)}`:`CPC ${money.format(t.cpc)}`}`:'—',trend:previousSignal?relDelta(currentSignal,previousSignal):null,comment});
    });

    const ys=seoSummary(),gs=gscSummary(days);const searchMaxClicks=Math.max(1,num(ys?.clicks),num(gs?.clicks));
    if(ys){const pos=rateScore(Math.max(0,20-num(ys.position)),19),click=logScore(ys.clicks,searchMaxClicks),ctr=rateScore(ys.ctr,5),move=(state.seo||[]).length?scoreClamp(50+clamp(avg(state.seo,'delta')*8,-35,35)):50;const raw=scoreClamp(click*.40+ctr*.27+pos*.23+move*.10);rows.push({name:'Яндекс SEO',type:'Поиск',score:Math.min(78,scoreClamp(raw*.82+8)),hasData:true,primary:`${fmt.format(ys.clicks)} поисковых переходов`,quality:`CTR ${pct(ys.ctr)} · поз. ${num(ys.position).toFixed(1)}`,cost:'Органика',trend:null,comment:'Поисковый клик — сильный сигнал намерения, но без привязки к заявке его вес ниже подтверждённой лидогенерации.'});}
    else rows.push({name:'Яндекс SEO',type:'Поиск',score:null,hasData:false,primary:'Нет данных',quality:'—',cost:'Органика',trend:null,comment:'Нужна синхронизация Вебмастера.'});
    if(gs){const pos=rateScore(Math.max(0,20-num(gs.position)),19),click=logScore(gs.clicks,searchMaxClicks),ctr=rateScore(gs.ctr,5),raw=scoreClamp(click*.43+ctr*.30+pos*.27);rows.push({name:'Google SEO',type:'Поиск',score:Math.min(78,scoreClamp(raw*.82+8)),hasData:true,primary:`${fmt.format(gs.clicks)} поисковых переходов`,quality:`CTR ${pct(gs.ctr)} · поз. ${num(gs.position).toFixed(1)}`,cost:'Органика',trend:null,comment:'Данные Google Search Console. Клик из поиска ценнее просмотра контента, но пока не равен заявке.'});}
    else rows.push({name:'Google SEO',type:'Поиск',score:null,hasData:false,primary:'Ожидает подключения',quality:'—',cost:'Органика',trend:null,comment:'Интеграция готова; нужны учётные данные Google Search Console.'});

    const socialNow=socialChannels(days),socialPrev=socialChannels(days,days),maxSocialViews=Math.max(1,...socialNow.map(x=>x.views)),maxNet=Math.max(1,...socialNow.map(x=>Math.max(0,x.net))),maxSocialClicks=Math.max(1,...socialNow.map(x=>x.clicks));
    socialNow.forEach(ch=>{
      const pr=socialPrev.find(x=>x.channel===ch.channel)||{},has=Boolean(ch.posts||ch.views||ch.followers||ch.reach||ch.clicks);
      if(!has){rows.push({name:ch.channel,type:'Соцсети',score:null,hasData:false,primary:'Нет данных',quality:'—',cost:'Органика',trend:null,comment:'Площадка не отдала статистику за период.'});return;}
      const views=logScore(ch.views,maxSocialViews),er=rateScore(ch.er,3),net=ch.net>0?rateScore(ch.net,maxNet):ch.followers?25:10,expected=Math.max(1,days/7*1.5),consistency=rateScore(ch.posts,expected),tr=trendScore(ch.views,pr.views),clickIntent=logScore(ch.clicks,maxSocialClicks);
      const raw=scoreClamp(views*.26+er*.23+net*.16+consistency*.13+tr*.10+clickIntent*.12);
      let score=scoreClamp(raw*.72+(ch.net>0?5:0)+(ch.clicks>0?6:0));
      score=Math.min(score,ch.clicks>0?68:ch.net>0?64:58);
      rows.push({name:ch.channel,type:'Соцсети',score,hasData:true,primary:ch.clicks?`${fmt.format(ch.clicks)} переходов · ${fmt.format(ch.views)} просмотров`:`${fmt.format(ch.views)} просмотров`,quality:`ER ${pct(ch.er)}${ch.net?` · +${fmt.format(ch.net)} подпис.`:''}`,cost:'Органика',trend:pr.views?relDelta(ch.views,pr.views):null,comment:ch.clicks>0?'Есть переходы из контента, поэтому канал получает дополнительный вес.':'Просмотры и вовлечённость — верх воронки; без переходов или заявок балл ограничен.'});
    });

    const em=emailSummary(days),emp=emailSummary(days,days);
    if(em){const volume=logScore(em.clicked,100),quality=rateScore(em.ctr,5),open=rateScore(em.openRate,30),delivery=rateScore(em.delivery,98),penalty=clamp(em.spamRate*180+em.unsubRate*25,0,35),raw=scoreClamp(volume*.40+quality*.30+open*.15+delivery*.15-penalty),score=Math.min(74,scoreClamp(raw*.84+6));rows.push({name:'Email / UniSender',type:'Email',score,hasData:true,primary:`${fmt.format(em.clicked)} переходов из писем`,quality:`CTR ${pct(em.ctr)} · OR ${pct(em.openRate)}`,cost:'Собственный канал',trend:emp?.clicked?relDelta(em.clicked,emp.clicked):null,comment:penalty>15?'Отписки или жалобы снижают итоговый индекс.':'Клик из рассылки — целевой переход, поэтому вес выше простого просмотра в соцсетях.'});}
    else rows.push({name:'Email / UniSender',type:'Email',score:null,hasData:false,primary:'Нет данных',quality:'—',cost:'Собственный канал',trend:null,comment:'Нет рассылок за выбранный период.'});

    const bz=businessSummary(days),bzp=businessSummary(days,days);
    if(bz){const actionRate=bz.profileViews?bz.targetActions/bz.profileViews*100:0,highIntent=num(bz.calls)+num(bz.routes),actions=logScore(highIntent*2+num(bz.websiteClicks)+num(bz.targetActions)*.5,40),rate=rateScore(actionRate,20),volume=logScore(bz.profileViews,500),tr=trendScore(bz.targetActions,bzp?.targetActions),score=Math.min(88,scoreClamp(actions*.55+rate*.22+volume*.08+tr*.15));rows.push({name:'Яндекс Карты',type:'Локальный поиск',score,hasData:true,primary:`${fmt.format(bz.targetActions)} действий · ${fmt.format(highIntent)} звонков/маршрутов`,quality:`CR действий ${pct(actionRate)}`,cost:'Органика',trend:bzp?.targetActions?relDelta(bz.targetActions,bzp.targetActions):null,comment:'Звонки и маршруты близки к реальному обращению, поэтому весят выше просмотров профиля.'});}
    else rows.push({name:'Яндекс Карты',type:'Локальный поиск',score:null,hasData:false,primary:'Нет данных',quality:'—',cost:'Органика',trend:null,comment:'Нет данных выбранного профиля.'});
    return rows.sort((a,b)=>(b.score??-1)-(a.score??-1));
  }

  function performanceInsights(days,ranked=channelPerformance(days)){const data=ranked.filter(x=>x.score!==null),out=[];if(!data.length)return[{level:'medium',title:'Недостаточно данных для рейтинга',text:'Нужен хотя бы один канал с реальными метриками.',action:'Синхронизировать подключённые источники.'}];const top=data[0];out.push({level:'low',title:`Лидер периода — ${top.name}`,text:`Индекс ${top.score}/100. ${top.primary}; ${top.quality}.`,action:'Зафиксировать, что именно дало результат, и проверить возможность масштабирования.'});const paid=data.filter(x=>x.type==='Реклама'&&/нет зафиксированных конверсий/i.test(x.comment));if(paid.length)out.push({level:'high',title:'Платные каналы без конверсий',text:paid.map(x=>x.name).join(', '),action:'Проверить цели, посадочные и качество трафика до увеличения бюджета.'});const y=data.find(x=>x.name==='Яндекс SEO'),g=data.find(x=>x.name==='Google SEO');if(y?.score!=null&&g?.score!=null&&Math.abs(y.score-g.score)>=18){const weak=y.score<g.score?y:g,strong=y.score<g.score?g:y;out.push({level:'medium',title:`Разрыв между ${strong.name} и ${weak.name}`,text:`${strong.score} против ${weak.score}.`,action:`Разобрать запросы и страницы, где ${weak.name} заметно слабее, и перенести работающие SEO-паттерны.`});}const socials=data.filter(x=>x.type==='Соцсети');if(socials.length>=2){const best=socials[0],worst=socials[socials.length-1];if(best.score-worst.score>=20)out.push({level:'medium',title:`Контент: ${best.name} заметно сильнее ${worst.name}`,text:`Индекс ${best.score} против ${worst.score}.`,action:'Сравнить темы, формат и частоту; сильные механики адаптировать под слабый канал.'});}return out.slice(0,6);}
  function aggregateAds(days,channel='Все',offset=0){const rows=rowsFor(state.adsDaily,days,offset).filter(x=>channel==='Все'||x.channel===channel),meta=(state.adsMeta||[]).filter(x=>channel==='Все'||x.channel===channel),map=new Map();meta.forEach(m=>map.set(`${m.channel}|${m.campaignId}`,{...m,impressions:0,clicks:0,spend:0,conversions:0,bounceWeighted:0,depthWeighted:0,behaviorVisits:0}));rows.forEach(r=>{const k=`${r.channel}|${r.campaignId}`;const v=map.get(k)||{channel:r.channel,campaignId:r.campaignId,name:r.name,status:'unknown',nativeState:'',impressions:0,clicks:0,spend:0,conversions:0,bounceWeighted:0,depthWeighted:0,behaviorVisits:0};v.impressions+=num(r.impressions);v.clicks+=num(r.clicks);v.spend+=num(r.spend);v.conversions+=num(r.conversions);if(num(r.clicks)){v.bounceWeighted+=num(r.bounceRate)*num(r.clicks);v.depthWeighted+=num(r.avgPageviews)*num(r.clicks);v.behaviorVisits+=num(r.clicks);}map.set(k,v)});return [...map.values()].map(x=>({...x,ctr:x.impressions?x.clicks/x.impressions*100:0,cpc:x.clicks?x.spend/x.clicks:0,cvr:x.clicks?x.conversions/x.clicks*100:0,cpa:x.conversions?x.spend/x.conversions:null,bounceRate:x.behaviorVisits?x.bounceWeighted/x.behaviorVisits:0,avgPageviews:x.behaviorVisits?x.depthWeighted/x.behaviorVisits:0}));}
  function adTotals(rows){const impressions=sum(rows,'impressions'),clicks=sum(rows,'clicks'),spend=sum(rows,'spend'),conversions=sum(rows,'conversions');return {impressions,clicks,spend,conversions,ctr:impressions?clicks/impressions*100:0,cpc:clicks?spend/clicks:0,cvr:clicks?conversions/clicks*100:0,cpa:conversions?spend/conversions:null};}
  function socialChannelSummary(days,channel,offset=0){const daily=rowsFor(state.socialDaily,days,offset).filter(x=>x.channel===channel),posts=rowsFor(state.social,days,offset).filter(x=>x.channel===channel);if(!daily.length&&!posts.length)return null;const views=daily.length?sum(daily,'views'):sum(posts,'views'),reach=daily.length?sum(daily,'reach'):sum(posts,'reach'),interactions=sum(posts,x=>num(x.reactions)+num(x.comments)+num(x.shares)),clicks=sum(posts,'clicks'),subscribed=sum(daily,'subscribed'),unsubscribed=sum(daily,'unsubscribed'),followers=(posts.find(x=>num(x.followers)>0)||state.social.find(x=>x.channel===channel&&num(x.followers)>0))?.followers||0;return {channel,views,reach,interactions,clicks,subscribed,unsubscribed,net:subscribed-unsubscribed,posts:posts.length,followers:num(followers),er:views?interactions/views*100:0,visitors:sum(daily,'visitors'),avgViews:posts.length?sum(posts,'views')/posts.length:0};}
  const SOCIAL_CHANNELS=['VK','Telegram','MAX','Дзен'];
  function socialChannels(days,offset=0){return SOCIAL_CHANNELS.map(ch=>socialChannelSummary(days,ch,offset)||{channel:ch,views:0,reach:0,interactions:0,clicks:0,subscribed:0,unsubscribed:0,net:0,posts:0,followers:0,er:0,visitors:0,avgViews:0});}
  function socialSummary(days,offset=0){const channels=socialChannels(days,offset);if(!channels.length)return null;const posts=channels.reduce((a,x)=>a+x.posts,0),views=channels.reduce((a,x)=>a+x.views,0),reach=channels.reduce((a,x)=>a+x.reach,0),interactions=channels.reduce((a,x)=>a+x.interactions,0),followers=channels.reduce((a,x)=>a+x.followers,0),subscribed=channels.reduce((a,x)=>a+x.subscribed,0),unsubscribed=channels.reduce((a,x)=>a+x.unsubscribed,0);return {channels:channels.filter(x=>x.posts||x.views||x.reach||x.followers).length,views,reach,interactions,followers,subscribed,unsubscribed,net:subscribed-unsubscribed,posts,er:views?interactions/views*100:0,visitors:channels.reduce((a,x)=>a+x.visitors,0),avgViews:posts?sum(rowsFor(state.social,days,offset),'views')/posts:0,byChannel:channels};}
  function emailSummary(days,offset=0){const rows=rowsFor(state.email,days,offset);if(!rows.length)return null;const sent=sum(rows,'sent'),delivered=sum(rows,'delivered'),opened=sum(rows,'opened'),clicked=sum(rows,'clicked'),unsub=sum(rows,'unsub'),spam=sum(rows,'spam'),errors=sum(rows,'errors');return {campaigns:rows.length,sent,delivered,opened,clicked,unsub,spam,errors,delivery:sent?delivered/sent*100:0,openRate:delivered?opened/delivered*100:0,ctr:delivered?clicked/delivered*100:0,ctor:opened?clicked/opened*100:0,unsubRate:delivered?unsub/delivered*100:0,spamRate:delivered?spam/delivered*100:0};}
  function lastThreeEmails(){return (state.email||[]).filter(x=>String(x.date||'')<=selectedRange.to).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,3);}
  function businessSummary(days,offset=0){if(!state.meta?.ybusinessCounterId)return null;const rows=rowsFor(state.businessDaily,days,offset);if(!rows.length)return null;return {rows,profileViews:sum(rows,'profileViews'),targetClients:sum(rows,'targetClients'),targetActions:sum(rows,'targetActions'),routes:sum(rows,'routes'),calls:sum(rows,'calls'),websiteClicks:sum(rows,'websiteClicks'),directVisits:sum(rows,'directVisits'),discoveryVisits:sum(rows,'discoveryVisits'),photoViews:sum(rows,'photoViews')};}
  function businessRecommendations(days){
    const c=businessSummary(days),p=businessSummary(days,days),out=[],sync=apiStatus.integrations?.ybusiness||{};
    if(!c){return [{level:'medium',area:'Яндекс Карты',title:'Данные профиля пока не пришли',text:sync.message||'Приложение автоматически ищет специальный счётчик Яндекс Бизнеса в Метрике.',action:'Нажать «Обновить Яндекс Бизнес». Если данных нет — проверить, что Яндекс ID имеет доступ к профилю компании.'}];}
    if(p){const visits=relDelta(c.profileViews,p.profileViews),actions=relDelta(c.targetActions,p.targetActions),cr=c.profileViews?c.targetActions/c.profileViews*100:0,pr=p.profileViews?p.targetActions/p.profileViews*100:0,crd=relDelta(cr,pr);if(visits!==null&&visits<-20)out.push({level:'medium',area:'Яндекс Карты',title:`Визиты в профиль снизились на ${Math.abs(visits).toFixed(0)}%`,text:`${fmt.format(c.profileViews)} против ${fmt.format(p.profileViews)} в предыдущем периоде.`,action:'Проверить актуальность профиля, фото, рубрики, контакты и публикации в Яндекс Бизнесе.'});if(actions!==null&&actions<-20)out.push({level:'high',area:'Яндекс Карты',title:'Действий в профиле стало заметно меньше',text:`Динамика ${actions.toFixed(0)}% к предыдущему периоду.`,action:'Разобрать звонки, маршруты и CTA отдельно: что именно просело сильнее всего.'});if(crd!==null&&crd<-20)out.push({level:'medium',area:'Яндекс Карты',title:'Профиль хуже переводит визиты в действия',text:`Доля действий ${pct(cr)} против ${pct(pr)} ранее.`,action:'Обновить первый экран профиля, фотографии, описание и контактные сценарии.'});}
    if(!out.length)out.push({level:'low',area:'Яндекс Карты',title:'Резких негативных изменений не видно',text:'Автоматический счётчик Яндекс Бизнеса синхронизирован. Отслеживайте визиты, пользователей, звонки и маршруты по общему календарю.',action:'Проверять динамику раз в неделю и фиксировать изменения после правок профиля.'});
    return out;
  }
  function normalizedStatus(s){const v=String(s||'').toLowerCase();if(['active','on'].includes(v))return ['Активна','good'];if(['suspended','blocked'].includes(v))return ['Остановлена','warn'];if(['ended','archived','deleted','converted'].includes(v))return ['Завершена','muted'];if(['inactive','off'].includes(v))return ['Неактивна','muted'];return ['Неизвестно','info'];}

  function sourceQuality(source, siteCr){const cr=num(source.visits)?num(source.conversions)/num(source.visits)*100:0;if(num(source.visits)<5)return ['Мало данных','muted'];if(cr>siteCr*1.35&&cr>0)return ['Сильный','good'];if(num(source.bounce)>50&&cr<siteCr*.7)return ['Слабый','bad'];return ['Нормально','info'];}
  function pageSignal(p,avgCr){const cr=num(p.visits)?num(p.conversions)/num(p.visits)*100:0;if(num(p.visits)>=10&&num(p.bounce)>55&&num(p.duration)<60)return ['Теряет трафик','bad'];if(num(p.visits)>=10&&cr>avgCr*1.5&&cr>0)return ['Конвертирует','good'];if(num(p.visits)>=20&&cr===0)return ['Нет целей','warn'];return ['Без сигнала','muted'];}

  function insights(days){
    const out=[], positives=[]; const sc=siteCompare(days),seo=seoSummary(),ads=aggregateAds(days),ad=adTotals(ads),adsPrev=adTotals(aggregateAds(days,'Все',days)),soc=socialSummary(days),socPrev=socialSummary(days,days),em=emailSummary(days),emPrev=emailSummary(days,days),biz=businessSummary(days),bizPrev=businessSummary(days,days);
    if(!sc.c)out.push({level:'high',area:'Сайт',title:'Нет данных Метрики',text:'Без Метрики невозможно оценить трафик, заявки и поведение.',action:'Запустить синхронизацию Яндекс Метрики.'});
    if(sc.c&&sc.p){const d=relDelta(sc.c.visits,sc.p.visits);if(d<-20)out.push({level:'high',area:'Сайт',title:`Посещаемость снизилась на ${Math.abs(d).toFixed(0)}%`,text:`За период ${fmt.format(sc.c.visits)} визитов против ${fmt.format(sc.p.visits)} ранее.`,action:'Разобрать источники падения и страницы входа.',evidence:'Сравнение с предыдущим равным периодом.'});else if(d>20)positives.push(`Посещаемость выросла на ${d.toFixed(0)}%.`);
      // Campaign conversions have different goals and attribution from the website form.
      // Compare only like-for-like Direct campaign results, not form reaches per site visit.
      const currentDirect=directConversions(days),previousDirect=directConversions(days,days);
      if(currentDirect.conversions!==null&&previousDirect.conversions!==null){
        const delta=relDelta(currentDirect.conversions,previousDirect.conversions);
        if(delta!==null&&delta<-25)out.push({level:'medium',area:'Реклама',title:'Рекламных конверсий стало меньше',text:`Конверсии Директа: ${fmt.format(currentDirect.conversions)} против ${fmt.format(previousDirect.conversions)} за предыдущий период.`,action:'Сравнить кампании и их цели в разделе «Реклама».'});
        else if(delta!==null&&delta>25)positives.push(`Рекламных конверсий стало больше на ${delta.toFixed(0)}%.`);
      }
      if(sc.c.bounce-sc.p.bounce>10)out.push({level:'medium',area:'Сайт',title:'Отказы заметно выросли',text:`Отказы ${pct(sc.c.bounce)}, изменение +${(sc.c.bounce-sc.p.bounce).toFixed(1)} п.п.`,action:'Смотреть источники и страницы с высоким отказом.'});
    }
    const siteCr=sc.c?.visits?sc.c.formSubmits/sc.c.visits*100:0;
    const badPages=(state.pages||[]).filter(p=>num(p.visits)>=10&&num(p.bounce)>55&&num(p.duration)<60).slice(0,3);if(badPages.length)out.push({level:'medium',area:'Сайт',title:`${badPages.length} страницы теряют входящий трафик`,text:badPages.map(p=>shortUrl(p.page)).join(', '),action:'Проверить первый экран, соответствие запросу и мобильную версию.'});
    if(seo){const critical=num(seo.fatal)+num(seo.critical);if(critical>0)out.push({level:'high',area:'SEO',title:`${critical} критических проблем Вебмастера`,text:'Технические ошибки могут ограничивать индексацию или видимость.',action:'Сначала закрыть Fatal/Critical из диагностики.'});const drops=(state.seo||[]).filter(q=>num(q.delta)<=-3&&num(q.shows)>=20).sort((a,b)=>a.delta-b.delta);if(drops.length)out.push({level:'high',area:'SEO',title:'Есть запросы с заметной потерей позиций',text:drops.slice(0,3).map(q=>`${q.query} (${q.delta.toFixed(1)})`).join('; '),action:'Проверить страницы, сниппеты и изменения конкурентов.'});const wins=(state.seo||[]).filter(q=>num(q.delta)>=3&&num(q.shows)>=20);if(wins.length)positives.push(`${wins.length} поисковых запросов заметно выросли по позиции.`);}
    const active=ads.filter(x=>normalizedStatus(x.status)[0]==='Активна');active.filter(x=>x.spend>0&&x.conversions===0&&x.clicks>=10).slice(0,3).forEach(x=>out.push({level:'high',area:'Реклама',title:`«${x.name}» тратит бюджет без конверсий`,text:`Расход ${money.format(x.spend)}, ${fmt.format(x.clicks)} кликов, 0 конверсий.`,action:'Проверить запросы/аудиторию, посадочную страницу и цели.'}));if(ad.spend>0&&adsPrev.spend>0){const ds=relDelta(ad.spend,adsPrev.spend),dc=relDelta(ad.conversions,adsPrev.conversions);if(ds>25&&(dc===null||dc<5))out.push({level:'medium',area:'Реклама',title:'Расход растёт быстрее результата',text:`Расход +${ds.toFixed(0)}%, конверсии ${dc===null?'без базы сравнения':`${dc>0?'+':''}${dc.toFixed(0)}%`}.`,action:'Перераспределить бюджет в кампании с лучшим CPA.'});}
    if(soc&&socPrev){const dv=relDelta(soc.views,socPrev.views);if(dv!==null&&dv<-25)out.push({level:'medium',area:'Соцсети',title:'Просмотры контента снизились',text:`Изменение ${dv.toFixed(0)}% к предыдущему периоду по доступным VK/Telegram/MAX/Дзен данным.`,action:'Разобрать темы и форматы лучших публикаций отдельно по каждому каналу.'});if(soc.net<0)out.push({level:'medium',area:'Соцсети',title:'По VK отток подписчиков выше притока',text:`Чистое изменение: ${soc.net}.`,action:'Проверить частоту публикаций и темы VK периода.'});}
    if(em){if(em.delivery<95)out.push({level:'high',area:'Email',title:'Доставляемость ниже 95%',text:`Доставляемость ${pct(em.delivery)}.`,action:'Проверить качество базы, доменную аутентификацию и причины недоставки.'});if(em.spamRate>.1)out.push({level:'high',area:'Email',title:'Жалобы на спам требуют внимания',text:`Доля жалоб ${pct(em.spamRate,2)}.`,action:'Проверить сегментацию, частоту и ожидания подписчиков.'});if(emPrev){const dc=relDelta(em.ctr,emPrev.ctr);if(dc!==null&&dc<-25)out.push({level:'medium',area:'Email',title:'CTR рассылок снизился',text:`CTR ${pct(em.ctr)} против ${pct(emPrev.ctr)} ранее.`,action:'Сравнить темы и CTA лучших и слабых писем.'});}}
    if(state.utm?.length===0&&sc.c?.visits>=20)out.push({level:'medium',area:'Атрибуция',title:'UTM-данные не найдены',text:'Без UTM собственные каналы и размещения будут смешиваться в Метрике.',action:'Проверить UTM-разметку ссылок из VK, email, Дзена и рекламных размещений.'});
    for(const x of businessRecommendations(days).filter(x=>x.level!=='low'))out.push(x);
    if(biz&&bizPrev){const d=relDelta(biz.targetActions,bizPrev.targetActions);if(d!==null&&d>20)positives.push(`Целевые действия в Яндекс Картах выросли на ${d.toFixed(0)}%.`);}
    return {issues:out,positives,siteCr};
  }

  function seoRecommendations(){const out=[],s=seoSummary();if(!s)return [{level:'high',title:'Сначала подключить Вебмастер',text:'Плана SEO без данных поисковых запросов и диагностики нет.',action:'Синхронизировать Яндекс Вебмастер.'}];const crit=num(s.fatal)+num(s.critical);if(crit)out.push({level:'high',title:'Техническая база',text:`Закрыть ${crit} критических ошибок Вебмастера до масштабных контентных изменений.`,action:'Исправить Fatal/Critical и повторно проверить индексацию.'});const drops=(state.seo||[]).filter(q=>q.delta<=-2&&q.shows>=20).sort((a,b)=>a.delta-b.delta).slice(0,5);if(drops.length)out.push({level:'high',title:'Вернуть потерянные позиции',text:drops.map(q=>`«${q.query}»`).join(', '),action:'Сопоставить запросы с посадочными страницами, проверить Title/H1/контент и внутренние ссылки.'});const quick=(state.seo||[]).filter(q=>q.position>=4&&q.position<=15&&q.shows>=20).sort((a,b)=>b.shows-a.shows).slice(0,6);if(quick.length)out.push({level:'medium',title:'Дожать запросы рядом с топом',text:quick.map(q=>`«${q.query}» — ${q.position.toFixed(1)}`).join('; '),action:'Усилить релевантность страниц, сниппеты и перелинковку.'});const ctr=(state.seo||[]).filter(q=>q.position<=10&&q.shows>=30&&q.ctr<2).sort((a,b)=>b.shows-a.shows).slice(0,5);if(ctr.length)out.push({level:'medium',title:'Поднять CTR сниппетов',text:ctr.map(q=>`«${q.query}» — ${pct(q.ctr)}`).join('; '),action:'Переписать Title/Description под интент и конкретную выгоду страницы.'});const badPages=(state.pages||[]).filter(p=>p.visits>=10&&p.bounce>55&&p.duration<60).slice(0,5);if(badPages.length)out.push({level:'medium',title:'Улучшить страницы, которые уже получают трафик',text:badPages.map(p=>shortUrl(p.page)).join(', '),action:'Сначала улучшать страницы с реальным входящим трафиком, а не создавать новые вслепую.'});if(!out.length)out.push({level:'low',title:'Критичных SEO-сигналов нет',text:'Можно переходить к расширению семантики и контента.',action:'Выбрать запросы 4–15 позиции с максимальными показами.'});return out;}


  function adsRecommendations(days){const a=aggregateAds(days,adChannelFilter),out=[];const active=a.filter(x=>normalizedStatus(x.status)[0]==='Активна');const cpaMedian=median(active.filter(x=>x.cpa!==null).map(x=>x.cpa)),ctrMedian=median(active.filter(x=>x.impressions>=100).map(x=>x.ctr));active.forEach(x=>{const purpose=campaignPurpose(x),telegram=purpose==='Продвижение Telegram';if(!telegram&&x.spend>0&&x.conversions===0&&x.clicks>=10)out.push({level:'high',title:`Нет конверсий: ${x.name}`,text:`${fmt.format(x.clicks)} кликов и ${money.format(x.spend)} расхода.`,action:'Проверить качество трафика, посадочную страницу и настройку целей.'});else if(!telegram&&x.cpa&&cpaMedian&&x.cpa>cpaMedian*1.6)out.push({level:'medium',title:`CPA выше медианы: ${x.name}`,text:`CPA ${money.format(x.cpa)} против медианы ${money.format(cpaMedian)}.`,action:'Снизить долю бюджета или найти причину низкой конверсии.'});if(x.impressions>=500&&ctrMedian&&x.ctr<ctrMedian*.6)out.push({level:'medium',title:`Низкий CTR относительно других кампаний`,text:`«${x.name}»: ${pct(x.ctr)} при медиане ${pct(ctrMedian)}.`,action:'Протестировать новый оффер, креатив или таргетинг.'});if(telegram&&x.clicks>=20&&x.ctr<1)out.push({level:'medium',title:`Продвижение Telegram: слабый CTR`,text:`«${x.name}»: ${pct(x.ctr)}, ${fmt.format(x.clicks)} кликов. Для такой кампании приложение оценивает переходы, CTR и CPC, а не сайт-конверсии.`,action:'Перепроверить креатив и обещание канала в объявлении; сравнить CPC и CTR с другими кампаниями привлечения.'});});return out.length?out.slice(0,8):[{level:'low',title:'Критичных рекламных сигналов нет',text:'По доступным данным активные кампании не выбиваются из собственного базового уровня.',action:'Продолжать собирать данные и сравнивать CPA/CTR между кампаниями.'}];}
  function emailRecommendations(days){const rows=rowsFor(state.email,days),out=[];if(!rows.length)return [{level:'medium',title:'Нет рассылок за период',text:'Нечего сравнивать.',action:'Синхронизировать UniSender или выбрать более длинный период.'}];const ors=rows.filter(x=>x.delivered).map(x=>x.opened/x.delivered*100),ctrs=rows.filter(x=>x.delivered).map(x=>x.clicked/x.delivered*100),orMed=median(ors),ctrMed=median(ctrs);rows.forEach(x=>{const delivery=x.sent?x.delivered/x.sent*100:0,open=x.delivered?x.opened/x.delivered*100:0,ctr=x.delivered?x.clicked/x.delivered*100:0,spam=x.delivered?x.spam/x.delivered*100:0;if(delivery<95&&x.sent>=50)out.push({level:'high',title:`Доставляемость: ${x.name}`,text:`${pct(delivery)} доставлено.`,action:'Проверить базу и причины недоставки.'});if(spam>.1)out.push({level:'high',title:`Жалобы на спам: ${x.name}`,text:`${pct(spam,2)} от доставленных.`,action:'Снизить частоту или уточнить сегмент/ожидания.'});if(x.delivered>=50&&orMed&&open<orMed*.65)out.push({level:'medium',title:`Открываемость ниже своей медианы`,text:`«${x.name}»: ${pct(open)} при медиане ${pct(orMed)}.`,action:'Сравнить тему письма и сегмент с лучшими рассылками.'});if(x.delivered>=50&&ctrMed&&ctr<ctrMed*.6)out.push({level:'medium',title:`CTR ниже своей медианы`,text:`«${x.name}»: ${pct(ctr)} при медиане ${pct(ctrMed)}.`,action:'Упростить CTA и проверить соответствие оффера содержанию письма.'});});return out.length?out.slice(0,8):[{level:'low',title:'Рассылки выглядят стабильно',text:'Сильных отклонений от собственной медианы не найдено.',action:'Тиражировать темы и CTA лучших кампаний.'}];}

  function marketingScore(days){let score=100;const a=insights(days).issues;score-=a.filter(x=>x.level==='high').length*12;score-=a.filter(x=>x.level==='medium').length*6;const required=['metrika','webmaster','unisender','vkads'];required.forEach(k=>{const s=apiStatus.integrations?.[k];if(!s?.configured)score-=7;else if(s.status==='error')score-=5;});return clamp(Math.round(score),0,100);}
  function managerText(days){const sc=siteCompare(days),seo=seoSummary(),gsc=gscSummary(days),ads=adTotals(aggregateAds(days)),soc=socialSummary(days),em=emailSummary(days),biz=businessSummary(days),perf=channelPerformance(days).filter(x=>x.score!==null),pack=insights(days);const lines=[];if(sc.c){const d=sc.p?relDelta(sc.c.visits,sc.p.visits):null;lines.push(`За выбранный период (${rangeLabel()}) сайт получил ${fmt.format(sc.c.visits)} визитов и ${fmt.format(sc.c.users)} посетителей${d===null?'':`, динамика к предыдущему периоду ${d>=0?'+':''}${d.toFixed(0)}%`}. Основная цель — конверсии Яндекс Директа: ${directConversions(days).conversions===null?'нет отчёта':fmt.format(directConversions(days).conversions)}; отправки формы по Метрике отдельно: ${fmt.format(sc.c.formSubmits)}; клики по email: ${fmt.format(sc.c.emailClicks)}.`);}if(seo)lines.push(`В поиске Яндекса: ${fmt.format(seo.shows)} показов, ${fmt.format(seo.clicks)} кликов, CTR ${pct(seo.ctr)}, средняя позиция ${seo.position?seo.position.toFixed(1):'—'}. Страниц в поиске: ${fmt.format(seo.searchablePages||0)}.`);if(gsc)lines.push(`В Google: ${fmt.format(gsc.impressions)} показов, ${fmt.format(gsc.clicks)} кликов, CTR ${pct(gsc.ctr)}, средняя позиция ${gsc.position?gsc.position.toFixed(1):'—'}.`);if(perf.length)lines.push(`Лидер по сводному индексу эффективности — ${perf[0].name}: ${perf[0].score}/100 (${perf[0].primary}).`);if(biz)lines.push(`Яндекс Карты: ${fmt.format(biz.profileViews)} визитов в профиль, ${fmt.format(biz.targetClients)} посетителей, ${fmt.format(biz.targetActions)} доступных действий, включая ${fmt.format(biz.routes)} построений маршрута и ${fmt.format(biz.calls)} кликов на звонок.`);if(ads.spend||ads.impressions)lines.push(`По рекламе за период: расход ${money.format(ads.spend)}, ${fmt.format(ads.clicks)} кликов и ${fmt.format(ads.conversions)} конверсий${ads.cpa!==null?`, средний CPA ${money.format(ads.cpa)}`:''}.`);if(soc)lines.push(`Соцсети: ${soc.channels} канал(а), ${fmt.format(soc.posts)} публикаций, ${fmt.format(soc.views)} просмотров и ${fmt.format(soc.interactions)} доступных взаимодействий. ${soc.byChannel.map(x=>`${x.channel}: ${fmt.format(x.posts)} пост., ${fmt.format(x.views)} просм.`).join(' ')}`);if(em)lines.push(`Email: ${em.campaigns} рассылок, доставляемость ${pct(em.delivery)}, открываемость ${pct(em.openRate)}, CTR ${pct(em.ctr)}.`);if(pack.positives.length)lines.push(`Позитивные изменения: ${pack.positives.slice(0,3).join(' ')}`);const top=pack.issues.slice(0,3);if(top.length)lines.push(`Главные точки внимания: ${top.map(x=>x.title).join('; ')}.`);const plan=[...pack.issues.map(x=>x.action).filter(Boolean),...seoRecommendations().map(x=>x.action).filter(Boolean),...adsRecommendations(days).map(x=>x.action).filter(Boolean),...socialContentInsights(days,socialPostRows(days),socialChannels(days)).map(x=>x.action).filter(Boolean)].filter((x,i,a)=>a.indexOf(x)===i).slice(0,4);if(plan.length)lines.push(`Ближайшие действия: ${plan.map((x,i)=>`${i+1}) ${x}`).join(' ')}`);return lines;}

  function renderHealth(){
    const el=document.getElementById('healthStrip');if(!el)return;
    const names={metrika:'Метрика',webmaster:'Вебмастер',direct:'Директ',vkads:'VK Ads',vksocial:'VK',telegram:'Telegram',maxsocial:'MAX',dzen:'Дзен',unisender:'UniSender'};
    let good=0,warn=0,bad=0,latest='';
    const details=[];
    for(const [k,n] of Object.entries(names)){
      const st=apiStatus.integrations?.[k]||{};
      let cls='muted',txt='Нет доступа';
      if(st.configured){
        cls=st.status==='error'?'bad':st.status==='partial'||st.status==='pending'?'warn':'good';
        txt=st.status?statusLabel(st.status):'Доступы есть';
        if(cls==='good')good++; else if(cls==='warn')warn++; else if(cls==='bad')bad++;
      } else warn++;
      if(st.lastSync && (!latest || new Date(st.lastSync)>new Date(latest))) latest=st.lastSync;
      details.push(`<span class="source-mini ${cls}"><i></i>${esc(n)} · ${esc(txt)}</span>`);
    }
    el.innerHTML=`<div class="source-summary-main"><div><span class="section-kicker">Состояние данных</span><strong>${good} стабильно${warn?` · ${warn} требуют внимания`:''}${bad?` · ${bad} ошибок`:''}</strong></div><div class="source-summary-meta">${latest?`Обновлено ${dateTimeRu(latest)}`:'Синхронизация ещё не выполнялась'}</div></div><details class="source-summary-details"><summary>Показать источники</summary><div class="source-mini-grid">${details.join('')}</div></details>`;
  }

  function renderOverview(){
    const days=rangeDays(),sc=siteCompare(days),s=sc.c,pack=insights(days),formGoal=goalPrimary('form'),emailGoal=goalPrimary('email'),direct=directConversions(days),directPrev=directConversions(days,days),directDelta=direct.conversions!==null&&directPrev.conversions!==null?relDelta(direct.conversions,directPrev.conversions):null;
    const cr=s?.visits&&s.formSubmits!=null?s.formSubmits/s.visits*100:null,emailRate=s?.visits&&s.emailClicks!=null?s.emailClicks/s.visits*100:null,organic=(state.sources||[]).find(x=>/поиск|search/i.test(x.name)),organicShare=s?.visits?num(organic?.visits)/s.visits*100:0;
    metricGrid('overviewMetrics',[
      {title:'Визиты',value:s?fmt.format(s.visits):'—',delta:sc.d('visits'),note:'Яндекс Метрика'},
      {title:'Посетители',value:s?fmt.format(s.users):'—',delta:sc.d('users'),note:'сумма дневных уникальных, возможны повторы'},
      {title:'Достижения основной цели',value:direct.conversions!==null?fmt.format(direct.conversions):'—',delta:directDelta,note:direct.conversions!==null?`Конверсии Яндекс Директа · все кампании · последняя дата ${direct.lastDate||'—'}`:'Нет дневной статистики Директа. Запустите синхронизацию в «Интеграциях».'},
      {title:'Отправки формы (Метрика)',value:s?fmt.format(s.formSubmits):'—',delta:sc.d('formSubmits'),note:formGoal?`Отдельная цель сайта: ${truncate(formGoal.name,36)} · ID ${formGoal.id}`:'Основная цель формы сайта не выбрана'},
      {title:'Клики по email',value:s?fmt.format(s.emailClicks):'—',delta:sc.d('emailClicks'),note:emailGoal?`Цель «${truncate(emailGoal.name,40)}» · данные синхронизации`:'Цель email'},
      {title:'Все цели Метрики (сайт)',value:s?fmt.format(s.goals):'—',delta:sc.d('goals'),note:'достижения всех целей сайта, могут повторяться за один визит'},
      {title:'Доля поиска',value:s?pct(organicShare):'—',note:'по источникам Метрики'}]);
    const rows=rowsFor(state.site,days);
    // Keep unavailable reporting dates as gaps; a missing campaign row does not mean zero.
    const chartDates=[...new Set([...rows.map(x=>x.date),...direct.daily.keys()])].sort();
    const siteDays=new Map(rows.map(x=>[x.date,x]));
    chart('overviewChart','line',{labels:chartDates.map(dateRu),datasets:[
      {label:'Визиты · Метрика',data:chartDates.map(d=>siteDays.get(d)?.visits??null),borderColor:'#6558f5',backgroundColor:'rgba(101,88,245,.10)',tension:.3,fill:true},
      {label:'Посетители · Метрика',data:chartDates.map(d=>siteDays.get(d)?.users??null),borderColor:'#0f9d87',tension:.3},
      {label:'Конверсии Яндекс Директа',data:chartDates.map(d=>direct.daily.has(d)?direct.daily.get(d):null),spanGaps:false,borderColor:'#ff6846',tension:.3,yAxisID:'y1'}
    ]},{plugins:{legend:{display:true,position:'bottom'}},scales:{x:{grid:{display:false}},y:{beginAtZero:true},y1:{beginAtZero:true,position:'right',grid:{drawOnChartArea:false}}}});
    const coverageNote=document.getElementById('overviewGoalCoverageNote');
    if(coverageNote)coverageNote.textContent=direct.conversions===null
      ?'Оранжевая линия: конверсии Яндекс Директа. Отчёт кампаний за выбранный период отсутствует — обновите Директ.'
      :`Оранжевая линия: ${fmt.format(direct.conversions)} конверсий из ${direct.campaigns} кампаний Яндекс Директа; отчёты за ${direct.daysWithReports} дней, последняя дата ${direct.lastDate}. Учитываются рекламные цели (в том числе переходы в магазин), а не только отправки формы.`;
    const src=(state.sources||[]).slice(0,6);chart('sourceChart','doughnut',{labels:src.map(x=>ruLabel(x.name,'source')),datasets:[{data:src.map(x=>x.visits),backgroundColor:['#6558f5','#0f9d87','#ff6846','#dfb52c','#6f7c8f','#a27bf5'],borderWidth:0}]},{cutout:'68%',plugins:{legend:{display:true,position:'bottom'}}});
    const siteCr=s?.visits&&s.formSubmits!=null?s.formSubmits/s.visits*100:null;document.getElementById('sourceQualityList').innerHTML=(state.sources||[]).slice(0,4).map(x=>{const [l,c]=sourceQuality(x,siteCr),cr=x.visits?x.conversions/x.visits*100:0;return `<div class="mini-row"><span>${esc(ruLabel(x.name,'source'))}</span><strong>${pct(cr)} ${pill(l,c)}</strong></div>`}).join('')||'<div class="empty-state">Нет данных.</div>';
    document.getElementById('overviewUtmTable').innerHTML=(state.utm||[]).slice(0,8).map(x=>`<tr><td>${esc(x.source)} / ${esc(x.medium)}</td><td>${esc(x.campaign)}</td><td>${fmt.format(x.visits)}</td><td>${fmt.format(x.conversions)}</td><td>${pct(x.visits?x.conversions/x.visits*100:0)}</td></tr>`).join('')||'<tr><td colspan="5" class="empty-cell">UTM-данных пока нет.</td></tr>';
    const funnel=document.getElementById('overviewFunnel');
    if(funnel){
      const users=num(s?.users),forms=s?.formSubmits??null,emails=s?.emailClicks??null;
      const stages=[['Визиты',num(s?.visits),100],['Посетители (дневные)',users,s?.visits?users/num(s.visits)*100:0],['Отправки формы (Метрика)',forms,s?.visits?num(forms)/num(s.visits)*100:0],['Email-клики',emails,s?.visits?num(emails)/num(s.visits)*100:0]];
      funnel.innerHTML=stages.map(([name,value,width])=>`<div class="funnel-row"><div><span>${esc(name)}</span><strong>${value===null?'—':fmt.format(value)}</strong></div><i><b style="width:${value===null?0:clamp(width,0,100)}%"></b></i></div>`).join('');
    }
    document.getElementById('issuesCount').textContent=`${pack.issues.length} сигналов`;document.getElementById('issueList').innerHTML=pack.issues.length?pack.issues.slice(0,6).map(issueHtml).join(''):'<div class="empty-state">По доступным данным критичных сигналов нет.</div>';document.getElementById('marketingScore').textContent=`${marketingScore(days)}/100`;document.getElementById('executiveComment').innerHTML=managerText(days).map((x,i)=>`<p>${i===0?'<strong>':''}${esc(x)}${i===0?'</strong>':''}</p>`).join('')||'<div class="empty-state">Сначала синхронизируйте источники.</div>';const focus=pack.issues.find(x=>x.level==='high')||pack.issues[0];const tf=document.getElementById('todayFocus');if(tf)tf.innerHTML=focus?`<strong>${esc(focus.title)}</strong><span>${esc(focus.action||focus.text)}</span>`:'<strong>Критичных сигналов нет</strong><span>Можно работать по плану и накапливать историю.</span>';const tc=document.getElementById('overviewTaskCount');if(tc)tc.textContent=fmt.format(workspaceBy('kanban').filter(x=>x.status!=='done').length);const scnt=document.getElementById('overviewSourceCount');if(scnt)scnt.textContent=fmt.format(Object.values(apiStatus.integrations||{}).filter(x=>x.configured&&(x.status==='ok'||x.status==='partial'||!x.status)).length);
  }

  function renderPerformance(){
    const days=rangeDays(),ranked=channelPerformance(days),data=ranked.filter(x=>x.score!==null),podium=document.getElementById('channelPodium');
    const medals=['🥇','🥈','🥉'];
    if(podium)podium.innerHTML=data.length?data.slice(0,3).map((x,i)=>`<article class="podium-card place-${i+1}"><div class="podium-place">${medals[i]||`#${i+1}`}</div><span>${esc(x.type)}</span><h3>${esc(x.name)}</h3><strong>${x.score}<small>/100</small></strong><p>${esc(x.primary)}</p><div>${esc(x.quality)}</div></article>`).join(''):'<div class="empty-state">Пока недостаточно синхронизированных данных, чтобы построить пьедестал.</div>';
    const coverage=document.getElementById('performanceDataCoverage');if(coverage)coverage.textContent=`${data.length} из ${ranked.length}`;
    const body=document.getElementById('channelRankingTable');if(body)body.innerHTML=ranked.map((x,i)=>`<tr class="${x.score===null?'muted-row':''}"><td>${x.score===null?'—':i+1}</td><td><strong>${esc(x.name)}</strong><small class="table-subline">${esc(x.type)}</small></td><td>${x.score===null?'—':`<div class="score-cell"><b>${x.score}</b><i><span style="width:${x.score}%"></span></i></div>`}</td><td>${esc(x.primary)}</td><td>${esc(x.quality)}</td><td>${esc(x.cost)}</td><td class="${x.trend>0?'positive':x.trend<0?'negative':''}">${x.trend===null?'—':`${x.trend>0?'+':''}${x.trend.toFixed(0)}%`}</td><td>${esc(x.comment)}</td></tr>`).join('');
    const insights=performanceInsights(days,ranked),box=document.getElementById('channelPerformanceInsights');if(box)box.innerHTML=insights.map(issueHtml).join('');
    const chartRows=data.slice(0,10);chart('channelPerformanceChart','bar',{labels:chartRows.map(x=>x.name),datasets:[{label:'Индекс эффективности',data:chartRows.map(x=>x.score),backgroundColor:chartRows.map((x,i)=>i===0?'rgba(255,184,54,.85)':i===1?'rgba(135,146,166,.78)':i===2?'rgba(197,132,88,.78)':'rgba(91,92,246,.68)'),borderRadius:8,borderSkipped:false}]},{indexAxis:'y',plugins:{legend:{display:false}},scales:{x:{beginAtZero:true,max:100,ticks:{callback:v=>`${v}`}},y:{grid:{display:false}}}});
  }

  function renderSite(){
    const days=rangeDays(),sc=siteCompare(days),s=sc.c;metricGrid('siteMetrics',[
      {title:'Визиты',value:s?fmt.format(s.visits):'—',delta:sc.d('visits'),note:'сессии'}, {title:'Посетители',value:s?fmt.format(s.users):'—',delta:sc.d('users'),note:'уникальные'}, {title:'Просмотры',value:s?fmt.format(s.pageviews):'—',delta:sc.d('pageviews'),note:'страницы'}, {title:'Отказы',value:s?pct(s.bounce):'—',note:'по Метрике'}, {title:'Глубина',value:s?num(s.depth).toFixed(2):'—',note:'страниц / визит'}, {title:'Время',value:s?duration(s.duration):'—',note:'среднее'}, {title:'Новые посетители',value:s?pct(s.newVisitors):'—',note:'доля новых'}, {title:'Все цели',value:s?fmt.format(s.goals):'—',delta:sc.d('goals'),note:'достижения'}]);
    const rows=rowsFor(state.site,days);chart('siteChart','line',{labels:rows.map(x=>dateRu(x.date)),datasets:[{label:'Визиты',data:rows.map(x=>x.visits),borderColor:'#5b5cf6',backgroundColor:'rgba(91,92,246,.08)',fill:true,tension:.28},{label:'Посетители',data:rows.map(x=>x.users),borderColor:'#12a594',tension:.28},{label:'Просмотры',data:rows.map(x=>x.pageviews),borderColor:'#f17852',tension:.28}]},{plugins:{legend:{display:true,position:'bottom'}}});
    const dev=(state.devices||[]).map(x=>({...x,name:ruLabel(x.name,'device')})).filter(x=>num(x.visits)>0);
    const notes=document.getElementById('deviceNotes');
    if(dev.length){
      const total=sum(dev,'visits');
      chart('deviceChart','bar',{labels:dev.map(x=>x.name),datasets:[{label:'Визиты',data:dev.map(x=>x.visits),backgroundColor:'rgba(91,92,246,.72)',borderRadius:7,borderSkipped:false}]},{indexAxis:'y',plugins:{legend:{display:false}},scales:{x:{beginAtZero:true,grid:{color:'#eef1f5'}},y:{grid:{display:false}}}});
      notes.innerHTML=dev.slice(0,6).map(x=>`<div class="mini-row"><span>${esc(x.name)}</span><strong>${fmt.format(x.visits)} · ${pct(total?x.visits/total*100:0,0)}</strong></div>`).join('');
    }else{
      destroyChart('deviceChart');
      notes.innerHTML='<div class="empty-state"><strong>Метрика не вернула разрез по устройствам</strong><span>Основные данные сайта сохранены. После следующей синхронизации приложение повторит запрос по категории устройства и не сотрёт предыдущий успешный результат.</span></div>';
    }
    const siteCr=s?.visits?s.formSubmits/s.visits*100:0;document.getElementById('sourcesTable').innerHTML=(state.sources||[]).map(x=>{const cr=x.visits?x.conversions/x.visits*100:0,[l,c]=sourceQuality(x,siteCr);return `<tr><td>${esc(ruLabel(x.name,'source'))}</td><td>${fmt.format(x.visits)}</td><td>${fmt.format(x.users)}</td><td>${pct(x.bounce)}</td><td>${fmt.format(x.conversions)}</td><td>${pct(cr)}</td><td>${pill(l,c)}</td></tr>`}).join('')||'<tr><td colspan="7" class="empty-cell">Нет данных.</td></tr>';
    document.getElementById('regionList').innerHTML=(state.regions||[]).slice(0,10).map((x,i)=>`<div class="rank-row"><span class="rank-num">${i+1}</span><span>${esc(ruLabel(x.name,'region'))}</span><strong>${fmt.format(x.visits)}</strong></div>`).join('')||'<div class="empty-state">Нет данных.</div>';
    renderGoalSettings();
    document.getElementById('goalsTable').innerHTML=(state.goals||[]).map(x=>{let note=x.category==='form'?'цель формы':x.category==='email'?'контакт через email':'другая цель';const selected=String(x.goalId)===String(state.meta?.goalMapping?.primaryFormGoalId)||String(x.goalId)===String(state.meta?.goalMapping?.primaryEmailGoalId);if(selected)note='ОСНОВНАЯ · '+note;return `<tr><td>${esc(x.name)}</td><td>${esc(x.type||'—')}</td><td>${esc(x.category||'other')}</td><td>${fmt.format(x.reaches)}</td><td>${pct(x.conversionRate)}</td><td>${esc(note)}</td></tr>`}).join('')||'<tr><td colspan="6" class="empty-cell">Цели не загружены.</td></tr>';
    document.getElementById('pagesTable').innerHTML=(state.pages||[]).slice(0,100).map(p=>{const cr=p.visits?p.conversions/p.visits*100:0,[l,c]=pageSignal(p,siteCr);return `<tr><td class="url-cell" title="${esc(p.page)}">${esc(shortUrl(p.page))}</td><td>${fmt.format(p.visits)}</td><td>${pct(p.bounce)}</td><td>${num(p.depth).toFixed(2)}</td><td>${duration(p.duration)}</td><td>${fmt.format(p.conversions)}</td><td>${pct(cr)}</td><td>${pill(l,c)}</td></tr>`}).join('')||'<tr><td colspan="8" class="empty-cell">Нет данных страниц.</td></tr>';
    document.getElementById('searchPhrasesTable').innerHTML=(state.searchPhrases||[]).slice(0,60).map(x=>`<tr><td>${esc(x.phrase)}</td><td>${esc(ruLabel(x.engine))}</td><td>${fmt.format(x.visits)}</td><td>${pct(x.bounce)}</td><td>${duration(x.duration)}</td></tr>`).join('')||'<tr><td colspan="5" class="empty-cell">Поисковые фразы Метрики не загрузились или скрыты поисковиком.</td></tr>';
    document.getElementById('utmTable').innerHTML=(state.utm||[]).slice(0,100).map(x=>`<tr><td>${esc(x.source)} / ${esc(x.medium)}</td><td>${esc(x.campaign)}</td><td>${fmt.format(x.visits)}</td><td>${pct(x.bounce)}</td><td>${fmt.format(x.conversions)}</td><td>${pct(x.visits?x.conversions/x.visits*100:0)}</td></tr>`).join('')||'<tr><td colspan="6" class="empty-cell">UTM-данных пока нет.</td></tr>';
  }
  function renderGoalSettings(){
    const map=state.meta?.goalMapping||{},forms=map.forms||[],emails=map.email||[],f=document.getElementById('primaryFormGoalSelect'),e=document.getElementById('primaryEmailGoalSelect'),note=document.getElementById('goalCountNote');if(!f||!e)return;
    f.innerHTML=forms.length?forms.map(x=>`<option value="${esc(x.id)}" ${String(x.id)===String(map.primaryFormGoalId)||x.selected?'selected':''}>${esc(x.name)}</option>`).join(''):'<option value="">Цели формы не найдены</option>';
    e.innerHTML=emails.length?emails.map(x=>`<option value="${esc(x.id)}" ${String(x.id)===String(map.primaryEmailGoalId)||x.selected?'selected':''}>${esc(x.name)}</option>`).join(''):'<option value="">Цели email не найдены</option>';
    if(note)note.innerHTML=`<strong>Как считается:</strong> «Отправки формы» = достижения только одной выбранной цели${forms.length>1?` из ${forms.length} похожих целей`:''}. «Все цели» на отдельной карточке — это уже совокупность всех целей Метрики.`;
  }
  async function saveGoalSettings(){
    const formId=document.getElementById('primaryFormGoalSelect')?.value||'',emailId=document.getElementById('primaryEmailGoalSelect')?.value||'';const r=await apiFetch('/api/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({settings:{primary_form_goal_id:formId,primary_email_goal_id:emailId}})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Не удалось сохранить цели');showAlert('Основные цели сохранены. Пересчитываю Метрику…','success');await syncOne('metrika');
  }

  function seoSignal(q){if(q.delta<=-3&&q.shows>=20)return ['Падение','bad'];if(q.position>=4&&q.position<=15&&q.shows>=20)return ['Быстрый рост','warn'];if(q.position<=10&&q.shows>=30&&q.ctr<2)return ['Низкий CTR','warn'];if(q.delta>=3)return ['Рост','good'];return ['Норма','muted'];}
  const SEO_DIAGNOSTICS={
    CONNECT_FAILED:['Сайт недоступен роботу','Проверить доступность сайта, SSL и ответы сервера.'],
    DISALLOWED_IN_ROBOTS:['Важные страницы закрыты в robots.txt','Проверить robots.txt и разрешить индексирование нужных разделов.'],
    DNS_ERROR:['Ошибка DNS','Проверить DNS-записи домена и доступность сайта из внешней сети.'],
    MAIN_PAGE_ERROR:['Ошибка главной страницы','Проверить HTTP-ответ главной страницы и цепочку редиректов.'],
    THREATS:['Обнаружены угрозы безопасности','Открыть диагностику Вебмастера и устранить проблему безопасности в первую очередь.'],
    SLOW_AVG_RESPONSE_TIME:['Сайт отвечает медленно','Проверить серверное время ответа, тяжёлые страницы и кеширование.'],
    URL_ALERT_5XX:['Страницы отвечают ошибкой 5xx','Найти проблемные URL и проверить серверные ошибки.'],
    URL_ALERT_4XX:['Страницы отвечают ошибкой 4xx','Проверить удалённые и битые URL, редиректы и внутренние ссылки.'],
    BROKEN_LINKS:['Есть битые ссылки','Исправить внутренние ссылки, ведущие на недоступные страницы.'],
    NO_SITEMAP_MODIFICATIONS:['Sitemap давно не обновлялся','Проверить актуальность sitemap.xml и даты изменения страниц.']
  };
  function seoDiagnosticMeta(x){const code=String(x.code||'').toUpperCase(),m=SEO_DIAGNOSTICS[code];return m||[code.replaceAll('_',' ').toLowerCase().replace(/^./,c=>c.toUpperCase()),'Открыть диагностику Вебмастера и проверить подробности.'];}
  function seoPositionBucket(p){const x=num(p);if(x<=3)return 'ТОП-3';if(x<=10)return '4–10';if(x<=20)return '11–20';if(x<=50)return '21–50';return '51+';}
  function renderGoogleSearchConsole(){
    const days=rangeDays(),g=gscSummary(days),status=apiStatus.integrations?.searchconsole||{},statusText=document.getElementById('gscStatusText'),syncBtn=document.getElementById('gscSyncBtn');
    if(syncBtn)syncBtn.disabled=!status.configured;
    if(statusText){
      if(g)statusText.textContent=`Ресурс ${state.meta?.gscProperty||status.resolvedLabel||'Google Search Console'} · данные за выбранный период.`;
      else if(status.configured)statusText.textContent=status.message||'Доступы есть. Нажмите «Синхронизировать Google».';
      else statusText.textContent='Интеграция уже встроена. Когда Google Cloud снова будет доступен, добавьте сервисный аккаунт — приложение начнёт забирать Search Console автоматически.';
    }
    const grid=document.getElementById('gscMetrics');if(grid)grid.innerHTML=g?[['Клики',fmt.format(g.clicks)],['Показы',fmt.format(g.impressions)],['CTR',pct(g.ctr)],['Средняя позиция',g.position?g.position.toFixed(1):'—']].map(([a,b])=>`<div class="gsc-mini-metric"><span>${esc(a)}</span><strong>${b}</strong></div>`).join(''):`<div class="gsc-empty"><strong>Google пока не подключён</strong><span>Блок готов и не влияет на остальные источники. После настройки сервисного аккаунта данные появятся здесь и в рейтинге каналов.</span></div>`;
    if(g){chart('gscChart','line',{labels:g.rows.map(x=>dateRu(x.date)),datasets:[{label:'Клики',data:g.rows.map(x=>x.clicks),borderColor:'#4285f4',backgroundColor:'rgba(66,133,244,.10)',fill:true,tension:.25},{label:'Показы',data:g.rows.map(x=>x.impressions),borderColor:'#34a853',tension:.25,yAxisID:'y1'}]},{plugins:{legend:{display:true,position:'bottom'}},scales:{x:{grid:{display:false}},y:{beginAtZero:true},y1:{beginAtZero:true,position:'right',grid:{drawOnChartArea:false}}}});}else destroyChart('gscChart');
    const q=(state.gscQueries||[]).slice(0,12),tb=document.getElementById('gscQueryTable');if(tb)tb.innerHTML=q.length?q.map(x=>`<tr><td>${esc(x.query)}</td><td>${fmt.format(x.impressions)}</td><td>${fmt.format(x.clicks)}</td><td>${pct(x.ctr)}</td><td>${num(x.position).toFixed(1)}</td></tr>`).join(''):'<tr><td colspan="5" class="empty-cell">Запросы Google появятся после подключения Search Console.</td></tr>';
  }

  function renderSeo(){
    renderGoogleSearchConsole();
    const days=rangeDays(),s=seoSummary(),yt=state.webmasterTotals,hasYt=Boolean(yt?.available);
    metricGrid('seoMetrics',[
      {title:'Показы',value:hasYt?fmt.format(yt.shows):'—',note:'все поисковые запросы · выбранный период'}, {title:'Клики',value:hasYt?fmt.format(yt.clicks):'—',note:'из поиска Яндекса · выбранный период'}, {title:'CTR',value:hasYt&&yt.shows?pct(yt.clicks/yt.shows*100):hasYt?'0,0%':'—',note:'общая статистика поиска'}, {title:'Средняя позиция',value:Number.isFinite(yt?.averagePosition)&&yt.averagePosition>0?yt.averagePosition.toFixed(1):state.seo?.length&&s?.position?num(s.position).toFixed(1):'—',note:'по всем запросам · взвешено по показам'}, {title:'Страниц в поиске',value:s?fmt.format(s.searchablePages||0):'—',note:'Вебмастер'}, {title:'Исключено',value:s?fmt.format(s.excludedPages||0):'—',note:'не участвуют в поиске'}, {title:'ИКС',value:s?fmt.format(s.sqi||0):'—',note:'качество сайта'}, {title:'Активные проблемы',value:fmt.format((state.seoProblems||[]).filter(x=>String(x.state||'').toUpperCase()!=='ABSENT').length),note:'только реально обнаруженные'}]);
    const yStatus=apiStatus.integrations?.webmaster||{},yStatusText=document.getElementById('yandexWebmasterStatusText');
    if(yStatusText){const host=state.meta?.webmasterHostId||yStatus.resolvedLabel||'Яндекс Вебмастер';yStatusText.textContent=`Хост ${host} · ${hasYt?'общие показы и клики получены из истории Яндекса':'общая поисковая статистика за период недоступна'} · ${state.seo?.length?(state.webmasterSeoMeta?.source==='query-analytics'?'запросов мониторинга за последние 14 дней: ':'популярных запросов: ')+state.seo.length:'список запросов пока пуст'}.`;}
    const indexRows=(state.seoIndex||[]).filter(x=>inWindow(x.date,days));
    const indexFallback=indexRows.length?indexRows:(state.seoIndex||[]).slice(-90);
    if(indexFallback.length){chart('yandexIndexationChart','line',{labels:indexFallback.map(x=>dateRu(x.date)),datasets:[{label:'Страниц в поиске',data:indexFallback.map(x=>num(x.pagesInSearch)),borderColor:'#6657f6',backgroundColor:'rgba(102,87,246,.08)',fill:true,tension:.25}]},{plugins:{legend:{display:false}},scales:{x:{grid:{display:false}},y:{beginAtZero:false,ticks:{precision:0}}}});}else destroyChart('yandexIndexationChart');
    const indexSummary=document.getElementById('yandexIndexationSummary');if(indexSummary)indexSummary.innerHTML=s?`<div class="indexation-stat"><span>В поиске</span><strong>${fmt.format(s.searchablePages||0)}</strong></div><div class="indexation-stat"><span>Исключено</span><strong>${fmt.format(s.excludedPages||0)}</strong></div><div class="indexation-stat"><span>ИКС</span><strong>${fmt.format(s.sqi||0)}</strong></div><div class="indexation-stat"><span>Проблем</span><strong>${fmt.format((state.seoProblems||[]).filter(x=>String(x.state||'').toUpperCase()!=='ABSENT').length)}</strong></div>`:'<div class="empty-state">После синхронизации здесь появится состояние индексации Яндекса.</div>';

    const queries=(state.seo||[]).filter(x=>num(x.position)>0);
    const buckets=['ТОП-3','4–10','11–20','21–50','51+'];
    const cur=Object.fromEntries(buckets.map(x=>[x,0])),prev=Object.fromEntries(buckets.map(x=>[x,0]));
    const seoMeta=state.webmasterSeoMeta||{};
    const comparable=seoMeta.comparisonAvailable!==false;
    const daily=(Array.isArray(yt?.daily)?yt.daily:[]).filter(x=>x.date>=selectedRange.from&&x.date<=selectedRange.to).sort((a,b)=>a.date.localeCompare(b.date));
    const chartTitle=document.getElementById('seoPositionChartTitle'),chartSubtitle=document.getElementById('seoPositionChartSubtitle');
    if(queries.length){
      queries.forEach(q=>{
        cur[seoPositionBucket(q.position)]++;
        if(comparable&&Number.isFinite(q.delta))prev[seoPositionBucket(Math.max(1,num(q.position)+q.delta))]++;
      });
      if(chartTitle)chartTitle.textContent='Распределение запросов по позициям';
      if(chartSubtitle)chartSubtitle.textContent=comparable?'Текущий и предыдущий сопоставимые периоды.':'Доступная выборка мониторинга. Предыдущий период недоступен.';
      const datasets=[{label:'Сейчас',data:buckets.map(x=>cur[x]),backgroundColor:'rgba(91,92,246,.82)',borderRadius:7,borderSkipped:false}];
      if(comparable)datasets.push({label:'Предыдущий период',data:buckets.map(x=>prev[x]),backgroundColor:'rgba(157,164,177,.34)',borderRadius:7,borderSkipped:false});
      chart('seoIndexChart','bar',{labels:buckets,datasets},{plugins:{legend:{display:true,position:'bottom'}},scales:{x:{grid:{display:false}},y:{beginAtZero:true,ticks:{precision:0}}}});
    }else if(daily.length){
      if(chartTitle)chartTitle.textContent='Динамика показов и кликов Яндекса';
      if(chartSubtitle)chartSubtitle.textContent='Все поисковые запросы сайта · по дням выбранного периода. Детализация ключевых фраз пока недоступна.';
      chart('seoIndexChart','line',{labels:daily.map(x=>dateRu(x.date)),datasets:[
        {label:'Показы',data:daily.map(x=>num(x.shows)),borderColor:'#6657f6',fill:false,tension:.2,yAxisID:'y'},
        {label:'Клики',data:daily.map(x=>num(x.clicks)),borderColor:'#16a085',fill:false,tension:.2,yAxisID:'y1'}
      ]},{plugins:{legend:{display:true,position:'bottom'}},scales:{x:{grid:{display:false}},y:{type:'linear',position:'left',beginAtZero:true,title:{display:true,text:'Показы'}},y1:{type:'linear',position:'right',beginAtZero:true,grid:{drawOnChartArea:false},title:{display:true,text:'Клики'}}}});
    }else{
      if(chartTitle)chartTitle.textContent='Динамика поисковой видимости Яндекса';
      if(chartSubtitle)chartSubtitle.textContent='Дневная статистика и детализация запросов за выбранный период отсутствуют.';
      destroyChart('seoIndexChart');
    }
    const growth=comparable?queries.filter(q=>Number.isFinite(q.delta)&&q.delta>=2).sort((a,b)=>b.delta-a.delta):[];
    const decline=comparable?queries.filter(q=>Number.isFinite(q.delta)&&q.delta<=-2).sort((a,b)=>a.delta-b.delta):[];
    const stable=comparable?queries.filter(q=>Number.isFinite(q.delta)&&Math.abs(q.delta)<2).length:0;
    const moves=document.getElementById('seoMovementSummary');
    if(moves){
      if(!queries.length&&daily.length>=2){
        const halfway=Math.floor(daily.length/2);
        const first=daily.slice(0,halfway),second=daily.slice(halfway);
        const sumKey=(arr,key)=>arr.reduce((acc,row)=>acc+num(row[key]),0);
        const trend=key=>{
          const a=sumKey(first,key)/first.length,b=sumKey(second,key)/second.length;
          return a>0?((b/a-1)*100):null;
        };
        const fmtTrend=n=>n===null?'—':(n>0?'+':'')+n.toFixed(1)+'%';
        const avgPos=rows=>{
          let weighted=0,count=0;
          for(const row of rows){if(Number.isFinite(row.position)&&row.position>0&&row.shows>0){weighted+=row.position*row.shows;count+=row.shows;}}
          return count?weighted/count:null;
        };
        const p1=avgPos(first),p2=avgPos(second),delta=p1!==null&&p2!==null?p2-p1:null;
        moves.innerHTML='<div class="movement-kpis"><div class="movement-kpi"><strong>'+fmtTrend(trend('shows'))+'</strong><span>показы в день</span></div><div class="movement-kpi"><strong>'+fmtTrend(trend('clicks'))+'</strong><span>клики в день</span></div><div class="movement-kpi"><strong>'+(delta===null?'—':(delta>0?'+':'')+delta.toFixed(1))+'</strong><span>изменение средней позиции</span></div></div><p class="muted">Сравнение первой части периода ('+esc(first[0].date)+' — '+esc(first.at(-1).date)+', '+first.length+' дн.) и второй ('+esc(second[0].date)+' — '+esc(second.at(-1).date)+', '+second.length+' дн.). Сравниваются показатели в среднем за день. Для позиции снижение — улучшение. Движение конкретных запросов недоступно.</p>';
      }else if(!comparable&&queries.length){
        moves.innerHTML='<div class="empty-state">Получены '+fmt.format(queries.length)+' поисковых запросов за '+esc(seoMeta.from||'короткое окно')+' — '+esc(seoMeta.to||'последние дни')+'. Сопоставимого предыдущего периода нет, поэтому рост и просадки запросов не рассчитываются.</div>';
      }else if(!queries.length){
        moves.innerHTML='<div class="empty-state">Недостаточно данных для расчёта динамики и сравнения периодов.</div>';
      }else{
        moves.innerHTML='<div class="movement-kpis"><div class="movement-kpi good"><strong>'+growth.length+'</strong><span>запросов выросли</span></div><div class="movement-kpi bad"><strong>'+decline.length+'</strong><span>запросов просели</span></div><div class="movement-kpi"><strong>'+stable+'</strong><span>без заметного движения</span></div></div><div class="movement-lists"><div><span class="section-kicker">Лучший рост</span>'+growth.slice(0,4).map(q=>'<div class="mini-row"><span>'+esc(truncate(q.query,52))+'</span><strong class="positive">+'+num(q.delta).toFixed(1)+'</strong></div>').join('')+'</div><div><span class="section-kicker">Главные просадки</span>'+decline.slice(0,4).map(q=>'<div class="mini-row"><span>'+esc(truncate(q.query,52))+'</span><strong class="negative">'+num(q.delta).toFixed(1)+'</strong></div>').join('')+'</div></div>';
      }
    }
    const activeProblems=(state.seoProblems||[]).filter(x=>String(x.state||'').toUpperCase()!=='ABSENT');
    document.getElementById('seoProblems').innerHTML=activeProblems.length?activeProblems.slice(0,12).map(x=>{const [title,action]=seoDiagnosticMeta(x);return issueHtml({level:x.severity==='FATAL'||x.severity==='CRITICAL'?'high':x.severity==='POSSIBLE_PROBLEM'?'medium':'low',title,text:`Вебмастер: ${String(x.state||'').toUpperCase()==='PRESENT'?'проблема обнаружена':'требуется проверка'}.`,action});}).join(''):'<div class="empty-state success-empty"><strong>Критических технических проблем не обнаружено</strong><span>Проверки со статусом ABSENT не считаются ошибками и больше не выводятся как задачи.</span></div>';
    document.getElementById('seoPlan').innerHTML=seoRecommendations().map((x,i)=>`<div class="plan-card"><span class="plan-index">${i+1}</span><div><strong>${esc(x.title)}</strong><p>${esc(x.text)}</p><span>${esc(x.action)}</span></div></div>`).join('');
    const opp=queries.filter(q=>q.position>=4&&q.position<=20&&q.shows>=5).sort((a,b)=>{const sa=num(a.shows)*(21-num(a.position))*(1+Math.max(0,2-num(a.ctr))/4),sb=num(b.shows)*(21-num(b.position))*(1+Math.max(0,2-num(b.ctr))/4);return sb-sa}).slice(0,12);
    document.getElementById('seoOpportunities').innerHTML=opp.length?opp.slice(0,6).map(q=>issueHtml({level:'medium',title:q.query,text:`Позиция ${q.position.toFixed(1)}, ${fmt.format(q.shows)} показов, CTR ${pct(q.ctr)}.`,action:q.position<=10?'Усилить сниппет и релевантность.':'Доработать страницу и внутренние ссылки.'})).join(''):'<div class="empty-state">Быстрые возможности пока не определены.</div>';
    const maxShows=Math.max(1,...opp.map(x=>num(x.shows)));const list=document.getElementById('seoPotentialList');if(list)list.innerHTML=opp.length?opp.map((q,i)=>`<div class="opportunity-row"><div class="opp-rank">${i+1}</div><div class="opp-copy"><strong>${esc(q.query)}</strong><span>${fmt.format(q.shows)} показов · позиция ${num(q.position).toFixed(1)} · CTR ${pct(q.ctr)}</span><i><b style="width:${clamp(num(q.shows)/maxShows*100,6,100)}%"></b></i></div><div class="opp-signal">${pill(q.position<=10?'Дожать ТОП-10':'Поднять позицию',q.position<=10?'good':'warn')}</div></div>`).join(''):'<div class="empty-state">Недостаточно данных по запросам.</div>';
    renderSeoTable();
  }
  let seoTableExpanded=false;
  const SEO_TABLE_COMPACT_LIMIT=8;
  function renderSeoTable(){
    const search=(document.getElementById('seoSearch')?.value||'').trim().toLowerCase();
    const allRows=(state.seo||[]).filter(x=>String(x.query||'').toLowerCase().includes(search)).slice(0,300);
    const compact=!search&&!seoTableExpanded&&allRows.length>SEO_TABLE_COMPACT_LIMIT;
    const rows=compact?allRows.slice(0,SEO_TABLE_COMPACT_LIMIT):allRows;
    const table=document.getElementById('seoTable');
    if(table)table.innerHTML=rows.map(x=>{const [l,c]=seoSignal(x);return `<tr><td>${esc(x.query)}</td><td>${fmt.format(x.shows)}</td><td>${fmt.format(x.clicks)}</td><td>${pct(x.ctr)}</td><td>${num(x.position).toFixed(1)}</td><td>${x.clickPosition?num(x.clickPosition).toFixed(1):'—'}</td><td class="${x.delta>0?'positive':x.delta<0?'negative':''}">${x.delta>0?'+':''}${num(x.delta).toFixed(1)}</td><td>${pill(l,c)}</td></tr>`}).join('')||'<tr><td colspan="8" class="empty-cell">Яндекс не вернул детализацию ключевых фраз за выбранный период. Общие показатели доступны выше.</td></tr>';
    const toggle=document.getElementById('seoTableToggle');
    if(toggle){
      const canToggle=!search&&allRows.length>SEO_TABLE_COMPACT_LIMIT;
      toggle.hidden=!canToggle;
      toggle.textContent=seoTableExpanded?`Свернуть до ${SEO_TABLE_COMPACT_LIMIT}`:`Показать все (${fmt.format(allRows.length)})`;
      toggle.setAttribute('aria-expanded',seoTableExpanded?'true':'false');
    }
    const summary=document.getElementById('seoTableSummary');
    if(summary){
      if(!allRows.length)summary.textContent='Детализация отдельных запросов недоступна. Общие показатели и дневные тренды рассчитываются отдельно.';
      else if(search)summary.textContent=`Найдено запросов: ${fmt.format(allRows.length)}`;
      else if(compact)summary.textContent=`Показано ${SEO_TABLE_COMPACT_LIMIT} из ${fmt.format(allRows.length)} запросов`;
      else summary.textContent=`Показано запросов: ${fmt.format(allRows.length)}`;
    }
  }

  function campaignPurpose(x){const n=String(x?.name||'').toLowerCase();if(/telegram|телеграм|t\.me/.test(n))return 'Продвижение Telegram';if(/dzen|дзен/.test(n))return 'Продвижение Дзена';if(/(^|\s)max(\s|$)|макс|max\.ru/.test(n))return 'Продвижение MAX';if(/товар|product|смарт.?баннер/.test(n))return 'Товарная';if(/ретарг|remarket/.test(n))return 'Ретаргетинг';if(x?.channel==='VK Реклама')return 'VK Ads';return 'Сайт / поиск';}
  function filterAdRows(rows,filter){if(filter==='Все')return rows;if(filter==='Яндекс Директ'||filter==='VK Реклама')return rows.filter(x=>x.channel===filter);const map={Telegram:'Продвижение Telegram','Дзен':'Продвижение Дзена',MAX:'Продвижение MAX'};return rows.filter(x=>campaignPurpose(x)===map[filter]);}
  function adIntegrationCard(id,title,rows=[],description=''){
    const s=apiStatus.integrations?.[id]||{},tot=adTotals(rows),cls=!s.configured?'warn':s.status==='error'?'bad':s.status==='pending'||s.status==='partial'?'warn':'good',status=!s.configured?'Нет доступа':s.status?statusLabel(s.status):'Готово';
    return `<article class="source-status-card"><div class="source-status-top"><div><span class="source-kicker">${esc(title)}</span><strong>${esc(status)}</strong></div><span class="health-dot ${cls}"></span></div>${description?`<p>${esc(description)}</p>`:''}<div class="source-status-metrics"><span>${rows.length?`${rows.length} камп.`:'нет кампаний'}</span><span>${tot.spend?money.format(tot.spend):'—'}</span><span>${tot.clicks?`${fmt.format(tot.clicks)} кликов`:'—'}</span></div>${s.message?`<small>${esc(truncate(s.message,150))}</small>`:''}</article>`;
  }
  function renderAds(){
    const days=rangeDays(),allRows=aggregateAds(days,'Все'),rows=filterAdRows(allRows,adChannelFilter),t=adTotals(rows);metricGrid('adsMetrics',[
      {title:'Расход',value:rows.length?money.format(t.spend):'—',note:'по выбранным кампаниям'}, {title:'Показы',value:rows.length&&t.impressions?fmt.format(t.impressions):'—',note:t.impressions?'реклама':'появятся после готовности отчёта'}, {title:'Клики',value:rows.length?fmt.format(t.clicks):'—',note:'реклама'}, {title:'CTR',value:rows.length&&t.impressions?pct(t.ctr):'—',note:t.impressions?'клики / показы':'без показов не рассчитывается'}, {title:'CPC',value:rows.length&&t.clicks?money.format(t.cpc):'—',note:'средняя цена клика'}, {title:'Конверсии',value:rows.length?fmt.format(t.conversions):'—',note:'цели'}, {title:'CVR',value:rows.length?pct(t.cvr):'—',note:'конверсии / клики'}, {title:'CPA',value:rows.length&&t.cpa!==null?money.format(t.cpa):'—',note:'расход / конверсии'}]);
    const directRows=allRows.filter(x=>x.channel==='Яндекс Директ'),vkRows=allRows.filter(x=>x.channel==='VK Реклама'),tgRows=allRows.filter(x=>campaignPurpose(x)==='Продвижение Telegram'),dzRows=allRows.filter(x=>campaignPurpose(x)==='Продвижение Дзена'),maxRows=allRows.filter(x=>campaignPurpose(x)==='Продвижение MAX');
    const statusBox=document.getElementById('adSourceStatus');if(statusBox)statusBox.innerHTML=[
      adIntegrationCard('direct','Яндекс Директ',directRows,'Кампании, расходы и статусы из Direct API; готовый отчёт забирается автоматически после очереди.'),
      adIntegrationCard('vkads','VK Реклама',vkRows,'Рекламный кабинет ads.vk.com, отдельно от контента сообщества.'),
      adIntegrationCard('direct','Telegram через Директ',tgRows,'Кампании продвижения Telegram определяются по названию.'),
      adIntegrationCard('direct','Дзен через Директ',dzRows,'Если запустите продвижение Дзена в Директе, оно появится здесь автоматически.'),
      adIntegrationCard('direct','MAX',maxRows,'Показывается отдельно, если кампания MAX появится среди рекламных источников.')
    ].join('');
    const channels=['Все','Яндекс Директ','VK Реклама','Telegram','Дзен','MAX'];const tabs=document.getElementById('adChannelTabs');tabs.innerHTML=channels.map(c=>`<button class="channel-tab ${c===adChannelFilter?'active':''}" data-ad-channel="${esc(c)}">${esc(c)}</button>`).join('');tabs.querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>{adChannelFilter=b.dataset.adChannel;renderAds();}));
    const daily=filterAdRows(rowsFor(state.adsDaily,days),adChannelFilter),dates=[...new Set(daily.map(x=>x.date))].sort(),byDate=d=>daily.filter(x=>x.date===d);chart('adsChart','bar',{labels:dates.map(dateRu),datasets:[{label:'Расход, ₽',data:dates.map(d=>sum(byDate(d),'spend')),backgroundColor:'rgba(91,92,246,.78)',borderRadius:6,borderSkipped:false,yAxisID:'y'},{label:'Конверсии',data:dates.map(d=>sum(byDate(d),'conversions')),type:'line',borderColor:'#ef6a4a',backgroundColor:'#ef6a4a',tension:.25,yAxisID:'y1'}]},{plugins:{legend:{display:true,position:'bottom'}},scales:{x:{grid:{display:false}},y:{beginAtZero:true},y1:{beginAtZero:true,position:'right',grid:{drawOnChartArea:false}}}});
    document.getElementById('adsIssues').innerHTML=adsRecommendations(days).map(issueHtml).join('')||'<div class="empty-state">Критичных рекламных сигналов нет.</div>';
    const byChannel=[['Яндекс Директ',directRows,'direct'],['VK Реклама',vkRows,'vkads']];document.getElementById('adChannelCompare').innerHTML=byChannel.map(([ch,data,key])=>{const tt=adTotals(data),st=apiStatus.integrations?.[key]||{};return `<div class="compare-card ${data.length?'':'muted-card'}"><strong>${esc(ch)}</strong><span>${data.length?`Расход ${money.format(tt.spend)}`:'Статистика за период отсутствует'}</span><span>Клики ${data.length?fmt.format(tt.clicks):'—'}</span><span>Конверсии ${data.length?fmt.format(tt.conversions):'—'}</span><span>CPA ${data.length&&tt.cpa!==null?money.format(tt.cpa):'—'}</span>${st.message?`<small>${esc(truncate(st.message,150))}</small>`:''}</div>`}).join('');
    const behavior=directRows.filter(x=>x.clicks);document.getElementById('adBehavior').innerHTML=behavior.length?behavior.slice(0,6).map(x=>`<div class="mini-row"><span>${esc(x.name)}</span><strong>отказы ${x.bounceRate?pct(x.bounceRate):'—'} · глубина ${x.avgPageviews?x.avgPageviews.toFixed(2):'—'}</strong></div>`).join(''):'<div class="empty-state">Поведенческие метрики появятся после готовности отчёта Яндекс Директа.</div>';
    document.getElementById('adsTable').innerHTML=rows.length?rows.map(x=>{const [sl,sc]=normalizedStatus(x.status);let comment='Стабильно';const purpose=campaignPurpose(x);if(sl==='Остановлена')comment='Историческая кампания';else if(purpose==='Продвижение Telegram'||purpose==='Продвижение Дзена'||purpose==='Продвижение MAX')comment='Оцениваем переходы, CTR, CPC и качество трафика';else if(sl==='Активна'&&x.spend>0&&x.conversions===0&&x.clicks>=10)comment='Расход без конверсий';else if(x.cpa&&t.cpa&&x.cpa>t.cpa*1.5)comment='CPA выше среднего';return `<tr><td>${esc(x.channel)}</td><td>${esc(x.name)}</td><td>${pill(purpose,'info')}</td><td>${pill(sl,sc)}</td><td>${fmt.format(x.impressions)}</td><td>${fmt.format(x.clicks)}</td><td>${x.impressions?pct(x.ctr):'—'}</td><td>${money.format(x.spend)}</td><td>${x.clicks?money.format(x.cpc):'—'}</td><td>${fmt.format(x.conversions)}</td><td>${x.clicks?pct(x.cvr):'—'}</td><td>${x.cpa!==null?money.format(x.cpa):'—'}</td><td>${x.bounceRate?pct(x.bounceRate):'—'}</td><td>${x.avgPageviews?x.avgPageviews.toFixed(2):'—'}</td><td>${esc(comment)}</td></tr>`}).join(''):'<tr><td colspan="15" class="empty-cell">По выбранному каналу кампаний нет. Карточки выше показывают состояние каждого рекламного контура отдельно.</td></tr>';
  }
  function classifyContent(post){const t=String(post.title||'').toLowerCase();if(/тест|опрос|собери|угада|кроссворд|что здесь не так|правда или миф|выберите|голосован/.test(t))return 'Интерактив';if(/легионел|истори|древн|рим|почему|наук|исследован|бактери|физик|хими/.test(t))return 'Научпоп / история';if(/смесител|подводк|лейк|душ|арматур|излив|кран|сантехник|товар|модель/.test(t))return 'Товар / экспертность';if(/дилер|опт|ассортимент|магазин|скидк|акци|промокод|заказ|партнер/.test(t))return 'Продажи / B2B';if(/производств|цех|завод|испытан|контрол|технолог/.test(t))return 'Производство';if(/команд|компан|новост|поздрав|выставк|мероприят/.test(t))return 'Компания';return 'Другое';}
  function formatContent(post){if(post.mediaType&&post.mediaType!=='attachment')return ({image:'Фото',video:'Видео',poll:'Опрос',text:'Текст'}[post.mediaType]||post.mediaType);const t=String(post.title||'').toLowerCase();if(/опрос|голосован|выберите/.test(t))return 'Опрос';return 'Текст';}
  function socialPostRows(days){const raw=rowsFor(state.social,days);const byCh={};raw.forEach(x=>(byCh[x.channel]||(byCh[x.channel]=[])).push(x));return raw.map(x=>{const peers=byCh[x.channel]||[],mv=median(peers.map(p=>num(p.views)).filter(v=>v>0))||1,eng=num(x.reactions)+num(x.comments)+num(x.shares),me=median(peers.map(p=>num(p.reactions)+num(p.comments)+num(p.shares)).filter(v=>v>0));const viewIndex=num(x.views)/mv*100,engIndex=me?eng/me*100:null,index=clamp(me?viewIndex*.7+engIndex*.3:viewIndex,0,999);return {...x,eng,er:num(x.views)?eng/num(x.views)*100:0,index,topic:classifyContent(x),format:formatContent(x)};});}
  function postRecommendation(post){
    if(!num(post.views)) return 'Публичный источник не отдал просмотры: оценивать по теме/формату и проверить статистику площадки вручную.';
    if(post.index>=150) return `Сильный результат для ${post.channel}: повторить тему и формат в новом сюжете, сохранив первый экран/хук.`;
    if(post.index<70){
      if((post.title||'').length<55) return 'Слабее обычного: усилить первый тезис — добавить конкретную пользу, конфликт или вопрос в первые 1–2 строки.';
      if(post.format==='Текст') return 'Слабее обычного: протестировать визуал/карусель и сократить вступление до главной мысли.';
      return 'Слабее обычного: изменить хук и CTA; сравнить с сильными постами этого канала по теме и времени публикации.';
    }
    if(post.er<0.5 && num(post.views)>=50) return 'Просмотры есть, взаимодействий мало: добавить вопрос, выбор или конкретный CTA в конце.';
    return 'Результат около нормы канала: оставить тему в сетке и протестировать другой хук или формат.';
  }
  function groupContent(rows,key){const map=new Map();rows.forEach(x=>{const k=x[key]||'Другое',v=map.get(k)||{name:k,count:0,views:0,index:0,eng:0};v.count++;v.views+=num(x.views);v.index+=num(x.index);v.eng+=num(x.eng);map.set(k,v)});return [...map.values()].map(x=>({...x,avgViews:x.count?x.views/x.count:0,avgIndex:x.count?x.index/x.count:0})).sort((a,b)=>b.avgIndex-a.avgIndex);}
  function socialContentInsights(days,posts,channels){const out=[];for(const ch of channels){const prev=socialChannelSummary(days,ch.channel,days),dv=prev?relDelta(ch.views,prev.views):null;if(dv!==null&&dv<-25)out.push({level:'medium',title:`${ch.channel}: просмотры снизились`,text:`${dv.toFixed(0)}% к предыдущему периоду. Публикаций: ${ch.posts}.`,action:`Сравнить темы и формат сильных публикаций ${ch.channel} с текущей сеткой.`});else if(dv!==null&&dv>30)out.push({level:'low',title:`${ch.channel}: рост просмотров`,text:`+${dv.toFixed(0)}% к предыдущему периоду.`,action:'Зафиксировать темы, формат и частоту публикаций, которые дали рост.'});if(ch.posts>0&&ch.posts<Math.max(1,Math.floor(days/14)))out.push({level:'medium',title:`${ch.channel}: низкая частота`,text:`Только ${ch.posts} публикаций за ${days} дней.`,action:'Проверить, соответствует ли частота контент-плану и хватает ли касаний с аудиторией.'});}
    const themes=groupContent(posts,'topic');if(themes[0]&&themes[0].count>=2&&themes[0].avgIndex>=125)out.push({level:'low',title:`Сильная тема: ${themes[0].name}`,text:`Средний индекс ${themes[0].avgIndex.toFixed(0)} при ${themes[0].count} публикациях.`,action:'Сделать ещё 1–2 материала в этой тематике и проверить, повторяется ли эффект.'});const weak=themes.filter(x=>x.count>=2).sort((a,b)=>a.avgIndex-b.avgIndex)[0];if(weak&&weak.avgIndex<70)out.push({level:'medium',title:`Слабая тема: ${weak.name}`,text:`Средний индекс ${weak.avgIndex.toFixed(0)} — заметно ниже обычного уровня собственных каналов.`,action:'Не увеличивать долю темы без нового угла подачи; проверить хук, визуал и формат.'});const best=[...posts].sort((a,b)=>b.index-a.index)[0];if(best)out.push({level:'low',title:`Лучший пост: ${best.channel}`,text:`«${truncate(best.title,90)}» — индекс ${best.index.toFixed(0)} относительно обычных публикаций этого же канала.`,action:`Разобрать тему «${best.topic}», формат «${best.format}» и первый экран/хук.`});return out.slice(0,8);}
  function renderSocial(){const days=rangeDays(),s=socialSummary(days),p=socialSummary(days,days),channels=socialChannels(days),posts=socialPostRows(days).sort((a,b)=>b.index-a.index);metricGrid('socialMetrics',[
    {title:'Каналы с данными',value:s?fmt.format(s.channels):'—',note:'VK + Telegram + MAX + Дзен'}, {title:'Публикации',value:s?fmt.format(s.posts):'—',note:`за ${days} дней`}, {title:'Просмотры',value:s?fmt.format(s.views):'—',delta:s&&p?relDelta(s.views,p.views):null,note:'по доступным метрикам'}, {title:'Взаимодействия',value:s?fmt.format(s.interactions):'—',note:'реакции + комментарии + репосты'}, {title:'Среднее / пост',value:s?fmt.format(Math.round(s.avgViews||0)):'—',note:'просмотров'}, {title:'ER',value:s?pct(s.er):'—',note:'по доступным реакциям'}, {title:'VK подписчики',value:(channels.find(x=>x.channel==='VK')?.followers)?fmt.format(channels.find(x=>x.channel==='VK').followers):'—',note:'если доступны VK API'}, {title:'Telegram подписчики',value:(channels.find(x=>x.channel==='Telegram')?.followers)?fmt.format(channels.find(x=>x.channel==='Telegram').followers):'—',note:'из публичного preview'}]);
    const socialUrls={VK:'https://vk.ru/centr_santechniki',Telegram:'https://t.me/CS_trade_official',MAX:'https://max.ru/id7724208038_biz','Дзен':'https://dzen.ru/centr_santehniki'};
    document.getElementById('socialChannelCompare').innerHTML=channels.map(ch=>{
      const key={VK:'vksocial',Telegram:'telegram',MAX:'maxsocial','Дзен':'dzen'}[ch.channel],st=apiStatus.integrations?.[key]||{},has=Boolean(ch.posts||ch.views||ch.reach||ch.followers);
      const why=!has?(st.message||({VK:'VK не отдал ленту серверу. Для надёжного чтения постов нужен сервисный или пользовательский VK-токен.',MAX:'Публичная страница MAX не содержит машинно-читаемую ленту. Для надёжной истории постов нужен MAX Bot API и бот-администратор канала.','Дзен':'Дзен не отдал публикации в доступной серверу разметке. Последняя успешная история сохраняется.',Telegram:'Telegram preview пока не вернул публикации.'}[ch.channel]||'Данные канала недоступны.')):'';
      return `<div class="compare-card social-channel-card ${has?'has-data':'no-data'}"><div class="social-card-head"><strong>${esc(ch.channel)}</strong>${pill(has?'Есть данные':st.status==='error'?'Ошибка':'Источник ограничен',has?'good':st.status==='error'?'bad':'warn')}</div><div class="social-stat-stack"><span><b>${fmt.format(ch.posts)}</b> публикаций</span><span><b>${fmt.format(ch.views)}</b> просмотров</span><span><b>${fmt.format(ch.interactions)}</b> взаимодействий</span><span><b>${fmt.format(Math.round(ch.avgViews||0))}</b> в среднем / пост</span></div>${ch.reach?`<span>Охват ${fmt.format(ch.reach)}</span>`:''}${ch.followers?`<span>Подписчики ${fmt.format(ch.followers)}</span>`:''}${!has?`<div class="social-limit-note">${esc(truncate(why,260))}</div>`:''}<a class="social-source-link" href="${esc(socialUrls[ch.channel])}" target="_blank" rel="noopener">Открыть канал ↗</a></div>`
    }).join('');
    const daily=rowsFor(state.socialDaily,days),dates=[...new Set(daily.map(x=>x.date))].sort(),chs=SOCIAL_CHANNELS,palette=['#4658ff','#0ea5e9','#7c3aed','#f59e0b'];chart('socialDailyChart','line',{labels:dates.map(dateRu),datasets:chs.map((ch,i)=>({label:ch,data:dates.map(d=>sum(daily.filter(x=>x.channel===ch&&x.date===d),'views')),borderColor:palette[i%palette.length],tension:.25}))},{plugins:{legend:{display:true,position:'bottom'}}});
    const themes=groupContent(posts,'topic'),formats=groupContent(posts,'format');document.getElementById('contentThemeGrid').innerHTML=themes.length?themes.slice(0,6).map(x=>`<div class="compare-card"><strong>${esc(x.name)}</strong><span>${x.count} публикаций</span><span>Индекс ${x.avgIndex.toFixed(0)}</span><span>${fmt.format(Math.round(x.avgViews))} просм. / пост</span></div>`).join(''):'<div class="empty-state">Недостаточно публикаций.</div>';document.getElementById('contentFormatGrid').innerHTML=formats.length?formats.slice(0,6).map(x=>`<div class="compare-card"><strong>${esc(x.name)}</strong><span>${x.count} публикаций</span><span>Индекс ${x.avgIndex.toFixed(0)}</span><span>${fmt.format(Math.round(x.avgViews))} просм. / пост</span></div>`).join(''):'<div class="empty-state">Недостаточно публикаций.</div>';
    const best=posts.slice(0,6);document.getElementById('topPostCards').innerHTML=best.length?best.map((x,i)=>`<div class="top-post"><span>#${i+1} · ${esc(x.channel)}</span><strong>${x.postUrl?`<a href="${esc(x.postUrl)}" target="_blank" rel="noopener">${esc(truncate(x.title,120))}</a>`:esc(truncate(x.title,120))}</strong><small>${dateRu(x.date)} · ${esc(x.topic)} · ${esc(x.format)}</small><b>Индекс ${x.index.toFixed(0)} · ${fmt.format(x.views)} просмотров</b></div>`).join(''):'<div class="empty-state">Нет публикаций за период.</div>';
    const issues=socialContentInsights(days,posts,channels);document.getElementById('contentInsights').innerHTML=issues.length?issues.map(issueHtml).join(''):'<div class="empty-state">Нужны публикации минимум из одного канала для комментария.</div>';
    const medByCh=Object.fromEntries(channels.map(c=>[c.channel,median(posts.filter(x=>x.channel===c.channel).map(x=>x.index))||100]));document.getElementById('socialTable').innerHTML=posts.length?posts.map(x=>{const label=x.index>=140?'Сильный':x.index<70?'Слабый':'Средний';return `<tr><td>${pill(x.channel,x.channel==='VK'?'info':x.channel==='Telegram'?'good':'warn')}</td><td>${x.postUrl?`<a href="${esc(x.postUrl)}" target="_blank" rel="noopener">${esc(truncate(x.title,110))}</a>`:esc(truncate(x.title,110))}</td><td>${esc(x.topic)}</td><td>${esc(x.format)}</td><td>${dateRu(x.date)}</td><td>${fmt.format(x.views)}</td><td>${num(x.reactions)?fmt.format(x.reactions):'—'}</td><td>${num(x.comments)?fmt.format(x.comments):'—'}</td><td>${num(x.shares)?fmt.format(x.shares):'—'}</td><td>${x.index.toFixed(0)}</td><td>${pill(label,label==='Сильный'?'good':label==='Слабый'?'warn':'info')}</td><td class="advice-cell">${esc(postRecommendation(x))}</td></tr>`}).join(''):'<tr><td colspan="12" class="empty-cell">Нет публикаций.</td></tr>';
  }

  function renderEmail(){
    const days=rangeDays(),e=emailSummary(days),p=emailSummary(days,days);metricGrid('emailMetrics',[
      {title:'Рассылки',value:e?fmt.format(e.campaigns):'—',note:`за ${days} дней`}, {title:'Отправлено',value:e?fmt.format(e.sent):'—',note:'UniSender'}, {title:'Доставляемость',value:e?pct(e.delivery):'—',note:'доставлено / отправлено'}, {title:'Открываемость',value:e?pct(e.openRate):'—',delta:e&&p?relDelta(e.openRate,p.openRate):null,note:'уникальные открытия / доставленные'}, {title:'CTR',value:e?pct(e.ctr):'—',delta:e&&p?relDelta(e.ctr,p.ctr):null,note:'клики / доставленные'}, {title:'Клики среди открывших',value:e?pct(e.ctor):'—',note:'клики / открывшие'}, {title:'Отписки',value:e?pct(e.unsubRate,2):'—',note:'от доставленных'}, {title:'Спам',value:e?pct(e.spamRate,2):'—',note:'от доставленных'}]);
    const rows=rowsFor(state.email,days).sort((a,b)=>String(a.date).localeCompare(String(b.date)));chart('emailChart','bar',{labels:rows.map(x=>dateRu(x.date)),datasets:[{label:'Открытия',data:rows.map(x=>x.delivered?x.opened/x.delivered*100:0),backgroundColor:'rgba(101,88,245,.78)'},{label:'Клики',data:rows.map(x=>x.delivered?x.clicked/x.delivered*100:0),backgroundColor:'rgba(15,157,135,.78)'}]},{plugins:{legend:{display:true,position:'bottom'}},scales:{x:{grid:{display:false}},y:{beginAtZero:true,ticks:{callback:v=>`${v}%`}}}});
    document.getElementById('emailIssues').innerHTML=emailRecommendations(days).map(issueHtml).join('');
    const recent=lastThreeEmails(),recentGrid=document.getElementById('emailRecentGrid');if(recentGrid)recentGrid.innerHTML=recent.length?recent.map(x=>{const or=x.delivered?x.opened/x.delivered*100:0,ctr=x.delivered?x.clicked/x.delivered*100:0;return `<article class="recent-email-card"><span>${dateRu(x.date)}</span><strong>${esc(x.name)}</strong><div><b>${pct(or)}</b><small>открытия</small></div><div><b>${pct(ctr)}</b><small>клики</small></div><div><b>${fmt.format(x.delivered)}</b><small>доставлено</small></div></article>`}).join(''):'<div class="empty-state">Рассылок пока нет.</div>';
    const visible=rows.slice().reverse();for(const x of recent){if(!visible.some(v=>String(v.id)===String(x.id)))visible.push({...x,outsideRange:true});if(visible.length>=Math.max(rows.length,3))break;}
    const medCtr=median((state.email||[]).filter(x=>x.delivered).map(x=>x.clicked/x.delivered*100));document.getElementById('emailTable').innerHTML=visible.length?visible.map(x=>{const delivery=x.sent?x.delivered/x.sent*100:0,or=x.delivered?x.opened/x.delivered*100:0,ctr=x.delivered?x.clicked/x.delivered*100:0,ctor=x.opened?x.clicked/x.opened*100:0,unsub=x.delivered?x.unsub/x.delivered*100:0,spam=x.delivered?x.spam/x.delivered*100:0;let l='Норма',c='info';if(delivery<95||spam>.1){l='Проверить';c='bad'}else if(medCtr&&ctr>medCtr*1.4){l='Сильная';c='good'}return `<tr class="${x.outsideRange?'outside-range':''}"><td>${x.reportUrl?`<a href="${esc(x.reportUrl)}" target="_blank" rel="noopener">${esc(x.name)}</a>`:esc(x.name)}${x.outsideRange?' <span class="micro-tag">вне периода</span>':''}</td><td>${dateRu(x.date)}</td><td>${fmt.format(x.sent)}</td><td>${fmt.format(x.delivered)}</td><td>${pct(delivery)}</td><td>${pct(or)}</td><td>${pct(ctr)}</td><td>${pct(ctor)}</td><td>${pct(unsub,2)}</td><td>${pct(spam,2)}</td><td>${pill(l,c)}</td></tr>`}).join(''):'<tr><td colspan="11" class="empty-cell">Нет рассылок.</td></tr>';
    const names=Object.fromEntries((state.email||[]).map(x=>[String(x.id),x.name]));document.getElementById('emailLinksTable').innerHTML=(state.emailLinks||[]).slice(0,80).map(x=>`<tr><td class="url-cell"><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(shortUrl(x.url))}</a></td><td>${esc(names[String(x.campaignId)]||x.campaignId)}</td><td>${fmt.format(x.clicks)}</td></tr>`).join('')||'<tr><td colspan="3" class="empty-cell">Данные по ссылкам появятся после синхронизации UniSender.</td></tr>';
  }

  function autoTasks(){const days=rangeDays(),pack=insights(days),all=[...pack.issues,...businessRecommendations(days),...seoRecommendations(),...adsRecommendations(days),...socialContentInsights(days,socialPostRows(days),socialChannels(days)),...emailRecommendations(days)],seen=new Set(),tasks=[];for(const x of all){const title=x.action||x.title;if(!title||seen.has(title))continue;seen.add(title);tasks.push({id:`auto-${hash(title)}`,title,priority:x.level==='high'?'high':x.level==='medium'?'medium':'low',source:x.area||'Автоаналитика',reason:x.title});}return tasks.slice(0,30);}
  async function loadBusinessCandidates(showErrors=true){
    const select=document.getElementById('businessCandidateSelect'),help=document.getElementById('businessCandidateHelp');if(!select)return;
    select.disabled=true;select.innerHTML='<option value="">Загружаю доступные счётчики…</option>';if(help)help.textContent='';
    try{
      const r=await apiFetch('/api/ybusiness/candidates'),d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Не удалось получить список профилей');
      const list=d.candidates||[];select.innerHTML=list.length?'<option value="">Выберите нужный профиль…</option>'+list.map(x=>`<option value="${esc(x.id)}" ${String(x.id)===String(d.selectedCounterId)?'selected':''}>${esc(x.name)}${x.site?` · ${esc(x.site)}`:''} · счётчик ${esc(x.id)}</option>`).join(''):'<option value="">Подходящие счётчики не найдены</option>';
      document.getElementById('businessProfileUrlInput').value=d.profileUrl||state.meta?.ybusinessProfileUrl||'https://yandex.ru/sprav/173574593150/';
      if(help)help.innerHTML=list.length?`Найдено ${list.length} кандидатов. Выберите профиль, который относится к карточке <strong>173574593150</strong>. У каждого кандидата показано имя, сайт и ID счётчика.`:'Яндекс ID не вернул отдельный счётчик Бизнеса. Проверьте доступ к нужному профилю в Яндекс Бизнесе.';
    }catch(e){if(help)help.textContent=e.message||'Не удалось загрузить кандидатов';if(showErrors)showAlert(e.message||'Не удалось загрузить профили','error');}
    finally{select.disabled=false;}
  }
  async function saveBusinessProfile(e){
    e?.preventDefault();const counterId=document.getElementById('businessCandidateSelect')?.value||'',profileUrl=document.getElementById('businessProfileUrlInput')?.value.trim()||'';if(!counterId){showAlert('Выберите счётчик именно вашего профиля Яндекс Бизнеса.','error');return;}
    try{const r=await apiFetch('/api/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({settings:{ybusiness_counter_id:counterId,ybusiness_profile_url:profileUrl}})}),d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Не удалось сохранить профиль');document.getElementById('businessProfileDialog').close();showAlert('Профиль сохранён. Загружаю его статистику…','success');await syncOne('ybusiness');}catch(ex){showAlert(ex.message||'Не удалось сохранить профиль','error');}
  }
  function renderBusiness(){
    const days=rangeDays(),c=businessSummary(days),p=businessSummary(days,days),d=(k)=>c&&p?relDelta(c[k],p[k]):null,sync=apiStatus.integrations?.ybusiness||{},profileUrl=state.meta?.ybusinessProfileUrl||'https://yandex.ru/sprav/173574593150/',counterId=state.meta?.ybusinessCounterId||'';
    const bound=document.getElementById('businessBoundProfile'),link=document.getElementById('businessProfileLink');if(bound)bound.textContent=counterId?`Счётчик ${counterId}`:'Выберите профиль один раз';if(link){link.href=profileUrl;link.textContent='Открыть карточку 173574593150';}
    metricGrid('businessMetrics',[
      {title:'Визиты в профиль',value:c?fmt.format(c.profileViews):'—',delta:d('profileViews'),note:'счётчик выбранного профиля'}, {title:'Посетители профиля',value:c?fmt.format(c.targetClients):'—',delta:d('targetClients'),note:'уникальные пользователи'}, {title:'Действия',value:c?fmt.format(c.targetActions):'—',delta:d('targetActions'),note:'доступные системные цели'}, {title:'Доля действий',value:c&&c.profileViews?pct(c.targetActions/c.profileViews*100):'—',note:'действия / визиты'}, {title:'Маршруты',value:c?fmt.format(c.routes):'—',delta:d('routes'),note:'построение маршрута'}, {title:'Звонки',value:c?fmt.format(c.calls):'—',delta:d('calls'),note:'клик на звонок'}, {title:'CTA / сайт',value:c?fmt.format(c.websiteClicks):'—',delta:d('websiteClicks'),note:'если цель доступна'}, {title:'Контент',value:c?fmt.format(c.photoViews):'—',delta:d('photoViews'),note:'просмотры контента'}]);
    const rows=rowsFor(state.businessDaily,days),labels=rows.map(x=>dateRu(x.date));chart('businessChart','line',{labels,datasets:[{label:'Визиты в профиль',data:rows.map(x=>num(x.profileViews)),borderColor:'#5b5cf6',backgroundColor:'rgba(91,92,246,.08)',fill:true,tension:.28},{label:'Действия',data:rows.map(x=>num(x.targetActions)),borderColor:'#12a594',tension:.28},{label:'Маршруты',data:rows.map(x=>num(x.routes)),borderColor:'#f17852',tension:.28}]},{plugins:{legend:{display:true,position:'bottom'}}});
    const insights=businessRecommendations(days);document.getElementById('businessInsights').innerHTML=insights.length?insights.map(issueHtml).join(''):'<div class="empty-state">Сигналов пока нет.</div>';
    document.getElementById('businessActions').innerHTML=c?[['Маршруты',c.routes],['Звонки',c.calls],['CTA / сайт',c.websiteClicks],['Контент',c.photoViews]].map(([n,v])=>`<div class="compare-card"><strong>${esc(n)}</strong><div class="compare-main">${fmt.format(v)}</div><span>за ${days} дней</span></div>`).join(''):`<div class="empty-state"><strong>Сначала привяжите правильный профиль</strong><span>${esc(sync.message||'Откройте настройку профиля и выберите его счётчик Метрики.')}</span></div>`;
    const q=(state.businessQueries||[]).slice(0,8),list=document.getElementById('businessSourceList');if(list)list.innerHTML=q.length?q.map((x,i)=>`<div class="rank-row"><span class="rank-num">${i+1}</span><span>${esc(ruLabel(x.query,'source'))}</span><strong>${fmt.format(x.visits)}</strong></div>`).join(''):`<div class="empty-state">Источники появятся, если выбранный счётчик Яндекс Бизнеса отдаёт этот разрез.</div>`;
    const ov=document.querySelector('#overview #businessOverview');if(ov)ov.innerHTML=c?`<div><span>Визиты</span><strong>${fmt.format(c.profileViews)}</strong></div><div><span>Действия</span><strong>${fmt.format(c.targetActions)}</strong></div><div><span>Маршруты</span><strong>${fmt.format(c.routes)}</strong></div><div><span>Звонки</span><strong>${fmt.format(c.calls)}</strong></div>`:`<div class="empty-state">Профиль Яндекс Бизнеса требует привязки.</div>`;
  }
  async function workspaceSave(item){const r=await apiFetch('/api/workspace/upsert',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({item})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Не удалось сохранить');return d;}
  async function workspaceRemove(id){const r=await apiFetch(`/api/workspace/item/${encodeURIComponent(id)}`,{method:'DELETE'});if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(d.error||'Не удалось удалить');}}
  function workspaceBy(kind){return (state.workspace||[]).filter(x=>x.kind===kind);}
  function setWorkspaceTab(tab){
    document.querySelectorAll('.workspace-tab').forEach(b=>{const active=b.dataset.workspaceTab===tab;b.classList.toggle('active',active);b.setAttribute('aria-selected',active?'true':'false');});
    document.querySelectorAll('[data-workspace-pane]').forEach(p=>{const active=p.dataset.workspacePane===tab;p.hidden=!active;p.classList.toggle('active',active);});
  }
  function renderTasks(){const items=autoTasks(),ord={high:0,medium:1,low:2};items.sort((a,b)=>ord[a.priority]-ord[b.priority]);document.getElementById('taskList').innerHTML=items.length?items.map(x=>`<div class="task-item"><button class="mini-add-btn" data-auto-kanban="${esc(x.id)}" title="В канбан">+</button><div><div class="task-title">${esc(x.title)}</div><div class="task-meta">${esc(x.source||'')} ${x.reason?`· ${esc(x.reason)}`:''}</div></div><span class="priority ${x.priority}">${x.priority==='high'?'Высокий':x.priority==='medium'?'Средний':'Низкий'}</span></div>`).join(''):'<div class="empty-state">Критичных задач по аналитике нет.</div>';document.getElementById('focusSteps').innerHTML=items.slice(0,6).map(x=>`<li>${esc(x.title)}</li>`).join('')||'<li>Критичных задач по доступным данным нет.</li>';document.querySelectorAll('[data-auto-kanban]').forEach(b=>b.addEventListener('click',()=>addAutoTaskToKanban(b.dataset.autoKanban)));renderWorkspace();}
  function renderWorkspace(){const cards=workspaceBy('kanban'),lists=workspaceBy('checklist'),checks=workspaceBy('checkitem'),notes=workspaceBy('note'),recs=autoTasks().slice(0,6);const rec=document.getElementById('workspaceRecommendations');if(rec)rec.innerHTML=recs.length?recs.map(x=>`<div class="issue-item"><div class="issue-icon ${x.priority==='high'?'high':x.priority==='medium'?'medium':'low'}">↗</div><div><div class="issue-title">${esc(x.reason||x.title)}</div><div class="issue-text">${esc(x.title)}</div><button class="link-btn ws-add-rec" data-auto="${esc(x.id)}">Добавить в канбан</button></div></div>`).join(''):'<div class="empty-state">По текущим данным срочных рекомендаций нет.</div>';
    document.querySelectorAll('.ws-add-rec').forEach(b=>b.addEventListener('click',()=>addAutoTaskToKanban(b.dataset.auto)));
    const open=cards.filter(x=>x.status!=='done').length,done=cards.filter(x=>x.status==='done').length,checked=checks.filter(x=>x.checked).length;document.getElementById('workspaceStats').innerHTML=`<div><strong>${open}</strong><span>карточек открыто</span></div><div><strong>${done}</strong><span>завершено</span></div><div><strong>${lists.length}</strong><span>чек-листов</span></div><div><strong>${notes.length}</strong><span>заметок</span></div><div><strong>${checked}/${checks.length}</strong><span>пунктов закрыто</span></div>`;
    const cols=[['backlog','Бэклог'],['week','На этой неделе'],['progress','В работе'],['waiting','Ждёт'],['done','Готово']];document.getElementById('kanbanBoard').innerHTML=cols.map(([id,label])=>{const a=cards.filter(x=>(x.status||'backlog')===id);return`<section class="kanban-col" data-col="${id}"><div class="kanban-col-head"><strong>${label}</strong><span>${a.length}</span></div><div class="kanban-stack">${a.map(kanbanCardHtml).join('')||'<div class="kanban-empty">Пусто</div>'}</div></section>`}).join('');
    document.querySelectorAll('.kanban-status').forEach(sel=>sel.addEventListener('change',async()=>{const x=cards.find(c=>c.id===sel.dataset.id);if(x){await workspaceSave({...x,status:sel.value});await loadData();}}));document.querySelectorAll('.kanban-edit').forEach(b=>b.addEventListener('click',()=>openTaskDialog(cards.find(x=>x.id===b.dataset.id))));document.querySelectorAll('.kanban-delete').forEach(b=>b.addEventListener('click',async()=>{if(confirm('Удалить карточку?')){await workspaceRemove(b.dataset.id);await loadData();}}));
    document.getElementById('checklistGrid').innerHTML=lists.length?lists.map(l=>checklistHtml(l,checks.filter(x=>x.parentId===l.id))).join(''):'<div class="empty-state">Создайте чек-лист или используйте готовый шаблон.</div>';document.querySelectorAll('.check-toggle').forEach(c=>c.addEventListener('change',async()=>{const x=checks.find(i=>i.id===c.dataset.id);if(x){await workspaceSave({...x,checked:c.checked});await loadData();}}));document.querySelectorAll('.add-checkitem').forEach(b=>b.addEventListener('click',()=>openCheckItemDialog(b.dataset.parent)));document.querySelectorAll('.delete-checklist').forEach(b=>b.addEventListener('click',async()=>{if(confirm('Удалить чек-лист вместе с пунктами?')){await workspaceRemove(b.dataset.id);await loadData();}}));document.querySelectorAll('.delete-checkitem').forEach(b=>b.addEventListener('click',async()=>{await workspaceRemove(b.dataset.id);await loadData();}));
    renderNotes(notes);
  }
  function kanbanCardHtml(x){const statuses=[['backlog','Бэклог'],['week','Неделя'],['progress','В работе'],['waiting','Ждёт'],['done','Готово']];return`<article class="kanban-card priority-border-${esc(x.priority)}"><div class="kanban-card-top"><span class="priority ${esc(x.priority)}">${x.priority==='high'?'Высокий':x.priority==='low'?'Низкий':'Средний'}</span><div class="card-actions"><button class="icon-mini kanban-edit" data-id="${esc(x.id)}" title="Редактировать">✎</button><button class="icon-mini kanban-delete" data-id="${esc(x.id)}" title="Удалить">×</button></div></div><strong>${esc(x.title)}</strong>${x.body?`<p>${esc(truncate(x.body,220))}</p>`:''}${x.dueDate?`<div class="due-date ${new Date(x.dueDate)<new Date()&&x.status!=='done'?'overdue':''}">до ${esc(dateRu(x.dueDate))}</div>`:''}<select class="select kanban-status" data-id="${esc(x.id)}">${statuses.map(([v,l])=>`<option value="${v}" ${x.status===v?'selected':''}>${l}</option>`).join('')}</select></article>`;}
  function checklistHtml(list,items){const done=items.filter(x=>x.checked).length,p=items.length?Math.round(done/items.length*100):0;return`<article class="checklist-card"><div class="checklist-head"><div><strong>${esc(list.title)}</strong><span>${done}/${items.length} · ${p}%</span></div><button class="icon-mini delete-checklist" data-id="${esc(list.id)}">×</button></div><div class="progress"><i style="width:${p}%"></i></div><div class="check-items">${items.map(x=>`<div class="check-row"><label><input type="checkbox" class="check-toggle" data-id="${esc(x.id)}" ${x.checked?'checked':''}/><span>${esc(x.title)}</span></label><button class="icon-mini delete-checkitem" data-id="${esc(x.id)}">×</button></div>`).join('')}</div><button class="link-btn add-checkitem" data-parent="${esc(list.id)}">+ Добавить пункт</button></article>`;}
  function renderNotes(notes){const query=(document.getElementById('noteSearch')?.value||'').trim().toLowerCase(),filtered=notes.filter(x=>!query||`${x.title} ${x.body}`.toLowerCase().includes(query)).sort((a,b)=>num(b.pinned)-num(a.pinned)||String(b.updatedAt).localeCompare(String(a.updatedAt)));document.getElementById('notesGrid').innerHTML=filtered.length?filtered.map(x=>`<article class="note-card ${x.pinned?'pinned':''}" data-note-id="${esc(x.id)}"><div class="note-top"><span>${x.pinned?'📌 ':''}${esc(dateTimeRu(x.updatedAt))}</span><button class="icon-mini note-delete" data-id="${esc(x.id)}">×</button></div><strong>${esc(x.title)}</strong><p>${esc(x.body||'')}</p></article>`).join(''):'<div class="empty-state">Заметок пока нет.</div>';document.querySelectorAll('.note-card').forEach(c=>c.addEventListener('click',e=>{if(e.target.closest('.note-delete'))return;openNoteDialog(notes.find(x=>x.id===c.dataset.noteId))}));document.querySelectorAll('.note-delete').forEach(b=>b.addEventListener('click',async()=>{if(confirm('Удалить заметку?')){await workspaceRemove(b.dataset.id);await loadData();}}));}
  function openTaskDialog(x=null){document.getElementById('taskEditId').value=x?.id||'';document.getElementById('taskTitleInput').value=x?.title||'';document.getElementById('taskBodyInput').value=x?.body||'';document.getElementById('taskStatusInput').value=x?.status||'backlog';document.getElementById('taskPriorityInput').value=x?.priority||'medium';document.getElementById('taskDueInput').value=x?.dueDate||'';document.getElementById('taskDialog').showModal();}
  function openCheckItemDialog(parent){document.getElementById('checkItemParentInput').value=parent;document.getElementById('checkItemTitleInput').value='';document.getElementById('checkItemDialog').showModal();}
  function openNoteDialog(x=null){document.getElementById('noteEditId').value=x?.id||'';document.getElementById('noteTitleInput').value=x?.title||'';document.getElementById('noteBodyInput').value=x?.body||'';document.getElementById('notePinnedInput').checked=Boolean(x?.pinned);document.getElementById('noteDialog').showModal();}
  async function addAutoTaskToKanban(id){const x=autoTasks().find(t=>t.id===id);if(!x)return;const existing=workspaceBy('kanban').some(c=>c.title===x.title);if(existing){showAlert('Такая рекомендация уже есть в канбане.');return;}await workspaceSave({id:`kanban-${Date.now()}-${hash(x.title)}`,kind:'kanban',title:x.title,body:x.reason||'',priority:x.priority,status:'backlog'});showAlert('Рекомендация добавлена в канбан.','success');await loadData();}
  async function pushRecommendationsToKanban(){for(const x of autoTasks().slice(0,8)){if(!workspaceBy('kanban').some(c=>c.title===x.title))await workspaceSave({id:`kanban-${Date.now()}-${hash(x.title)}`,kind:'kanban',title:x.title,body:x.reason||'',priority:x.priority,status:'backlog'});}showAlert('Текущие рекомендации добавлены в бэклог.','success');await loadData();}
  const checklistTemplates={weekly:['Проверить трафик и заявки за неделю','Проверить ошибки Вебмастера','Разобрать расходы и CPA рекламы','Посмотреть сильные/слабые публикации','Проверить UniSender и клики','Зафиксировать 3 действия на следующую неделю'],ads:['Проверить цель и UTM','Проверить посадочную страницу','Проверить лимиты бюджета','Проверить аудитории/фразы','Проверить креативы и маркировку','Через 3–7 дней зафиксировать промежуточный вывод'],seo:['Проверить индексацию','Проверить Fatal/Critical','Посмотреть запросы с падением','Посмотреть запросы 4–15 позиции','Проверить CTR сниппетов','Выбрать страницы для следующей итерации'],content:['Проверить цель публикации','Сформулировать хук','Проверить визуал','Добавить UTM в ссылку','Опубликовать','Через 24–72 часа записать результат']};
  async function createChecklistTemplate(key){const items=checklistTemplates[key];if(!items)return;const titles={weekly:'Еженедельный маркетинговый контроль',ads:'Запуск рекламной кампании',seo:'SEO-проверка',content:'Публикация контента'},id=`checklist-${Date.now()}-${key}`;await workspaceSave({id,kind:'checklist',title:titles[key],priority:'medium'});for(let i=0;i<items.length;i++)await workspaceSave({id:`checkitem-${Date.now()}-${key}-${i}`,kind:'checkitem',parentId:id,title:items[i],sortOrder:i});await loadData();}


  function reportData(days){const site=siteSummary(days),prev=siteSummary(days,days),seo=seoSummary(),gsc=gscSummary(days),ads=aggregateAds(days),social=socialSummary(days),email=emailSummary(days),business=businessSummary(days),performance=channelPerformance(days),pack=insights(days);return {generatedAt:new Date().toISOString(),days,range:{...selectedRange},score:marketingScore(days),site,sitePrevious:prev,business,seo,gsc,performance,ads,adTotals:adTotals(ads),social,email,recentEmails:lastThreeEmails(),issues:pack.issues,positives:pack.positives,businessPlan:businessRecommendations(days),seoPlan:seoRecommendations(),adPlan:adsRecommendations(days),socialPlan:socialContentInsights(days,socialPostRows(days),socialChannels(days)),emailPlan:emailRecommendations(days),tasks:autoTasks(),comment:managerText(days),syncLog:state.syncLog};}
  function selectedSections(){return [...document.querySelectorAll('.reportCheck:checked')].map(x=>x.value);}
  function renderReports(){const days=rangeDays(),d=reportData(days),preview=[`<div class="preview-range"><span>Период</span><strong>${esc(rangeLabel())}</strong></div>`];preview.push(`<div class="preview-score"><strong>${d.score}/100</strong><span>Индекс маркетинга</span></div>`);const perfTop=(d.performance||[]).find(x=>x.score!==null);if(perfTop)preview.push(`<div class="preview-row"><span>Лидер каналов</span><strong>${esc(perfTop.name)} · ${perfTop.score}/100</strong></div>`);if(d.site)preview.push(`<div class="preview-row"><span>Визиты</span><strong>${fmt.format(d.site.visits)}</strong></div><div class="preview-row"><span>Заявки</span><strong>${fmt.format(d.site.formSubmits)}</strong></div>`);if(d.business)preview.push(`<div class="preview-row"><span>Яндекс Карты — действия</span><strong>${fmt.format(d.business.targetActions)}</strong></div>`);if(d.seo)preview.push(`<div class="preview-row"><span>SEO клики</span><strong>${fmt.format(d.seo.clicks)}</strong></div>`);if(d.adTotals.spend)preview.push(`<div class="preview-row"><span>Расход рекламы</span><strong>${money.format(d.adTotals.spend)}</strong></div>`);preview.push(`<div class="preview-row"><span>Проблемы высокого приоритета</span><strong>${d.issues.filter(x=>x.level==='high').length}</strong></div>`);document.getElementById('reportPreview').innerHTML=preview.join('');document.getElementById('managerComment').innerHTML=d.comment.map(x=>`<p>${esc(x)}</p>`).join('')||'<div class="empty-state">Недостаточно данных.</div>';}
  function tableHtml(headers,rows){return `<table class="pdf-table"><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;}
  function buildReportHtml(){const days=rangeDays(),d=reportData(days),sel=selectedSections(),title=esc(document.getElementById('reportName').value||'Маркетинговый отчёт'),k=(l,v,n='')=>`<div class="pdf-kpi"><span>${esc(l)}</span><strong>${v}</strong><small>${esc(n)}</small></div>`;let h=`<div class="pdf-report"><div class="pdf-brand">CS Marketing by skayfall</div><h1>${title}</h1><div class="report-date">${rangeLabel()} · сформирован ${new Date().toLocaleString('ru-RU')}</div>`;
    if(sel.includes('summary')){h+=`<h2>Резюме</h2><div class="pdf-kpis">${k('Индекс маркетинга',`${d.score}/100`)}${k('Визиты',d.site?fmt.format(d.site.visits):'—')}${k('Заявки',d.site?fmt.format(d.site.formSubmits):'—')}${k('SEO-клики',d.seo?fmt.format(d.seo.clicks):'—')}${k('Расход рекламы',d.adTotals.spend?money.format(d.adTotals.spend):'—')}</div><div class="pdf-comment">${d.comment.map(x=>`<p>${esc(x)}</p>`).join('')}</div>`;}
    if(sel.includes('performance')){const pr=(d.performance||[]).filter(x=>x.score!==null).slice(0,8);h+=`<h2>Эффективность каналов</h2>`;if(pr.length)h+=tableHtml(['Место','Канал','Индекс','Результат','Качество','Затраты'],pr.map((x,i)=>`<tr><td>${i+1}</td><td>${esc(x.name)}</td><td>${x.score}/100</td><td>${esc(x.primary)}</td><td>${esc(x.quality)}</td><td>${esc(x.cost)}</td></tr>`));else h+='<p>Недостаточно данных для рейтинга каналов.</p>';}
    if(sel.includes('site')&&d.site){const cr=d.site.visits?d.site.formSubmits/d.site.visits*100:0;h+=`<h2>Сайт</h2><div class="pdf-kpis">${k('Посетители',fmt.format(d.site.users))}${k('Отказы',pct(d.site.bounce))}${k('Глубина',d.site.depth.toFixed(2))}${k('Время',duration(d.site.duration))}${k('CR формы',pct(cr))}</div>`;const rows=(state.sources||[]).slice(0,8).map(x=>`<tr><td>${esc(ruLabel(x.name,'source'))}</td><td>${fmt.format(x.visits)}</td><td>${pct(x.bounce)}</td><td>${fmt.format(x.conversions)}</td></tr>`);h+=`<h3>Источники</h3>${tableHtml(['Источник','Визиты','Отказы','Цели'],rows)}`;}
    if(sel.includes('business')&&d.business){h+=`<h2>Яндекс Карты</h2><div class="pdf-kpis">${k('Визиты в профиль',fmt.format(d.business.profileViews))}${k('Посетители профиля',fmt.format(d.business.targetClients))}${k('Доступные действия',fmt.format(d.business.targetActions))}${k('Маршруты',fmt.format(d.business.routes))}${k('Звонки',fmt.format(d.business.calls))}${k('CTA / сайт',fmt.format(d.business.websiteClicks))}</div>`;const br=(state.businessQueries||[]).slice(0,8).map(x=>`<tr><td>${esc(ruLabel(x.query,'source'))}</td><td>${fmt.format(x.visits)}</td></tr>`);if(br.length)h+=`<h3>Источники визитов в профиль</h3>${tableHtml(['Источник','Визиты'],br)}`;}
    if(sel.includes('seo')&&(d.seo||d.gsc)){h+=`<h2>SEO</h2>`;if(d.seo){h+=`<h3>Яндекс</h3><div class="pdf-kpis">${k('Показы',fmt.format(d.seo.shows))}${k('Клики',fmt.format(d.seo.clicks))}${k('CTR',pct(d.seo.ctr))}${k('Позиция',d.seo.position?d.seo.position.toFixed(1):'—')}${k('В поиске',fmt.format(d.seo.searchablePages||0))}</div>`;const rows=(state.seo||[]).slice(0,10).map(q=>`<tr><td>${esc(q.query)}</td><td>${fmt.format(q.shows)}</td><td>${fmt.format(q.clicks)}</td><td>${pct(q.ctr)}</td><td>${q.position.toFixed(1)}</td><td>${q.delta>0?'+':''}${q.delta.toFixed(1)}</td></tr>`);h+=tableHtml(['Запрос','Показы','Клики','CTR','Позиция','Δ'],rows);}if(d.gsc){h+=`<h3>Google</h3><div class="pdf-kpis">${k('Показы',fmt.format(d.gsc.impressions))}${k('Клики',fmt.format(d.gsc.clicks))}${k('CTR',pct(d.gsc.ctr))}${k('Позиция',d.gsc.position?d.gsc.position.toFixed(1):'—')}</div>`;const gr=(state.gscQueries||[]).slice(0,10).map(q=>`<tr><td>${esc(q.query)}</td><td>${fmt.format(q.impressions)}</td><td>${fmt.format(q.clicks)}</td><td>${pct(q.ctr)}</td><td>${num(q.position).toFixed(1)}</td></tr>`);h+=tableHtml(['Запрос Google','Показы','Клики','CTR','Позиция'],gr);}}
    if(sel.includes('ads')){h+=`<h2>Реклама</h2><div class="pdf-kpis">${k('Расход',money.format(d.adTotals.spend))}${k('Клики',fmt.format(d.adTotals.clicks))}${k('CTR',pct(d.adTotals.ctr))}${k('Конверсии',fmt.format(d.adTotals.conversions))}${k('CPA',d.adTotals.cpa!==null?money.format(d.adTotals.cpa):'—')}</div>`;const rows=d.ads.slice(0,12).map(x=>`<tr><td>${esc(x.channel)}</td><td>${esc(x.name)}</td><td>${money.format(x.spend)}</td><td>${fmt.format(x.clicks)}</td><td>${fmt.format(x.conversions)}</td><td>${x.cpa!==null?money.format(x.cpa):'—'}</td></tr>`);h+=tableHtml(['Канал','Кампания','Расход','Клики','Конверсии','CPA'],rows);}
    if(sel.includes('social')&&d.social){h+=`<h2>Соцсети</h2><div class="pdf-kpis">${k('Каналы',fmt.format(d.social.channels))}${k('Публикации',fmt.format(d.social.posts))}${k('Просмотры',fmt.format(d.social.views))}${k('Взаимодействия',fmt.format(d.social.interactions))}${k('ER',pct(d.social.er))}</div>`;const sr=d.social.byChannel.map(x=>`<tr><td>${esc(x.channel)}</td><td>${fmt.format(x.posts)}</td><td>${fmt.format(x.views)}</td><td>${fmt.format(x.interactions)}</td><td>${fmt.format(Math.round(x.avgViews||0))}</td></tr>`);h+=tableHtml(['Канал','Публикации','Просмотры','Взаимодействия','Среднее / пост'],sr);const sp=socialPostRows(days).sort((a,b)=>b.index-a.index).slice(0,5).map(x=>`<tr><td>${esc(x.channel)}</td><td>${esc(truncate(x.title,70))}</td><td>${esc(x.topic)}</td><td>${fmt.format(x.views)}</td><td>${x.index.toFixed(0)}</td></tr>`);if(sp.length)h+=`<h3>Сильные публикации</h3>${tableHtml(['Канал','Публикация','Тема','Просмотры','Индекс'],sp)}`;}
    if(sel.includes('email')&&d.email){h+=`<h2>Email</h2><div class="pdf-kpis">${k('Рассылки за период',fmt.format(d.email.campaigns))}${k('Доставляемость',pct(d.email.delivery))}${k('Открытия',pct(d.email.openRate))}${k('CTR',pct(d.email.ctr))}${k('Клики среди открывших',pct(d.email.ctor))}</div>`;const er=(d.recentEmails||[]).slice(0,3).map(x=>{const delivery=x.sent?x.delivered/x.sent*100:0,or=x.delivered?x.opened/x.delivered*100:0,ctr=x.delivered?x.clicked/x.delivered*100:0;return `<tr><td>${esc(x.name)}</td><td>${dateRu(x.date)}</td><td>${fmt.format(x.sent)}</td><td>${pct(delivery)}</td><td>${pct(or)}</td><td>${pct(ctr)}</td></tr>`});if(er.length)h+=`<h3>Три последние рассылки</h3>${tableHtml(['Рассылка','Дата','Отправлено','Доставляемость','Открываемость','CTR'],er)}`;}
    if(sel.includes('plan')){const plan=[...d.issues,...d.businessPlan,...d.seoPlan,...d.adPlan,...d.socialPlan,...d.emailPlan].filter((x,i,a)=>a.findIndex(y=>y.title===x.title)===i).slice(0,12);h+=`<h2>План действий</h2><ol class="pdf-plan">${plan.map(x=>`<li><strong>${esc(x.title)}</strong><span>${esc(x.action||x.text)}</span></li>`).join('')}</ol>`;}
    return h+'</div>';
  }
  async function downloadPdf(){const box=document.getElementById('reportCanvas');box.innerHTML=buildReportHtml();if(window.html2pdf)await html2pdf().set({margin:[8,8,8,8],filename:`cs-marketing-${iso(new Date())}.pdf`,image:{type:'jpeg',quality:.96},html2canvas:{scale:2,useCORS:true},jsPDF:{unit:'mm',format:'a4',orientation:'portrait'}}).from(box.firstElementChild).save();else window.print();}
  function downloadBlob(content,name,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type}));a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1000);}
  function downloadComment(){const days=rangeDays(),text=managerText(days).join('\n\n');downloadBlob('\uFEFF'+text,`cs-marketing-comment-${iso(new Date())}.txt`,'text/plain;charset=utf-8');}
  function downloadJson(){const days=rangeDays();downloadBlob(JSON.stringify(reportData(days),null,2),`cs-marketing-${iso(new Date())}.json`,'application/json');}
  function downloadCsv(){const days=rangeDays(),d=reportData(days),rows=[['section','metric','value'],['site','visits',d.site?.visits??''],['site','users',d.site?.users??''],['site','forms',d.site?.formSubmits??''],['site','email_clicks',d.site?.emailClicks??''],['business','profile_views',d.business?.profileViews??''],['business','target_actions',d.business?.targetActions??''],['seo','shows',d.seo?.shows??''],['seo','clicks',d.seo?.clicks??''],['google_seo','impressions',d.gsc?.impressions??''],['google_seo','clicks',d.gsc?.clicks??''],['google_seo','ctr',d.gsc?.ctr??''],['channels','leader',(d.performance||[]).find(x=>x.score!==null)?.name??''],['channels','leader_score',(d.performance||[]).find(x=>x.score!==null)?.score??''],['ads','spend',d.adTotals.spend],['ads','clicks',d.adTotals.clicks],['ads','conversions',d.adTotals.conversions],['social','views',d.social?.views??''],['social','posts',d.social?.posts??''],['email','open_rate',d.email?.openRate??''],['email','ctr',d.email?.ctr??'']];downloadBlob('\uFEFF'+rows.map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(';')).join('\n'),`cs-marketing-${iso(new Date())}.csv`,'text/csv;charset=utf-8');}

  const integrations=[
    ['metrika','Яндекс Метрика','Сайт: посещаемость, поведение, цели, UTM, поисковые фразы'],['webmaster','Яндекс Вебмастер','SEO Яндекса: запросы, позиции, индексация, диагностика'],['searchconsole','Google Search Console','SEO Google: клики, показы, CTR, позиции, запросы, страницы и устройства'],['ybusiness','Яндекс Бизнес / Карты','Автоматический счётчик профиля в Метрике: визиты, пользователи, звонки, маршруты и другие системные действия'],['direct','Яндекс Директ','Кампании, расходы, клики, конверсии, поведение после клика'],['vkads','VK Реклама (ads.vk.com)','Рекламный контур: кампании, расходы и статистика; access token обновляется автоматически'],['vksocial','VK — публичный контент','При каждом обновлении приложение проверяет https://vk.ru/centr_santechniki; API сообщества используется только как дополнительный источник'],['telegram','Telegram — публичный контент','При каждом обновлении проверяется https://t.me/CS_trade_official и сохраняются названия постов и доступные просмотры'],['maxsocial','MAX — публичный контент','При каждом обновлении проверяется https://max.ru/id7724208038_biz; Bot API используется дополнительно, если настроен'],['dzen','Дзен — публичный контент','При каждом обновлении проверяется https://dzen.ru/centr_santehniki и сохраняются доступные метрики публикаций'],['unisender','UniSender','Рассылки, доставляемость, открытия, клики и ссылки']
  ];
  function renderIntegrations(){const grid=document.getElementById('integrationGrid');if(!grid)return;grid.innerHTML=integrations.map(([id,name,desc])=>{const s=apiStatus.integrations?.[id]||{},ok=Boolean(s.configured??s.connected),cls=!ok?'warn':s.status==='error'?'bad':s.status==='partial'||s.status==='pending'?'warn':'good',label=!ok?'Нужны доступы':s.status?statusLabel(s.status):s.mode==='public-web'?'Публичная страница':'Не проверено';return `<article class="integration-card"><div class="integration-title"><strong>${name}</strong>${pill(label,cls)}</div><p>${esc(desc)}</p><div class="integration-meta">${s.lastSync?`Последняя синхронизация: ${esc(dateTimeRu(s.lastSync))}`:'Синхронизация ещё не выполнялась'}${s.message?`<br>${esc(s.message)}`:''}${s.missing?.length?`<br>Не хватает: ${s.missing.map(esc).join(', ')}`:''}</div><button class="secondary-btn sync-one" data-source="${id}" ${ok?'':'disabled'}>Синхронизировать</button></article>`}).join('');grid.querySelectorAll('.sync-one').forEach(b=>b.addEventListener('click',()=>syncOne(b.dataset.source)));updateSyncButtonStates();
    const required=[['ADMIN_PASSWORD','Secret','авторизация'],['ADMIN_USERNAME','Text','логин'],['SESSION_SECRET','Secret','сессия'],['SITE_URL','Text','поиск счётчика/хоста'],['YANDEX_TOKEN','Secret','Метрика + Вебмастер + Директ'],['UNISENDER_API_KEY','Secret','UniSender'],['VK_ADS_CLIENT_ID','Text','VK Реклама OAuth'],['VK_ADS_CLIENT_SECRET','Secret','VK Реклама OAuth']];
    const optional=[['METRIKA_COUNTER_ID','Text','основной счётчик сайта: сохраняет статистику сайта отдельно от розничных счётчиков'],['WEBMASTER_HOST_ID','Text','ID сайта в Яндекс Вебмастере'],['METRIKA_RETAIL_COUNTER_IDS','Text','ID дополнительных розничных счётчиков через запятую; не смешиваются со статистикой сайта'],['GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_JSON','Secret','рекомендуемый вариант: весь JSON сервисного аккаунта Search Console одной переменной'],['GOOGLE_SEARCH_CONSOLE_EMAIL','Text','альтернатива JSON: client_email сервисного аккаунта'],['GOOGLE_SEARCH_CONSOLE_PRIVATE_KEY','Secret','альтернатива JSON: private_key сервисного аккаунта'],['GOOGLE_SEARCH_CONSOLE_PROPERTY','Text','опционально: sc-domain:cs-trade.ru или точный URL-prefix ресурса'],['VK_COMMUNITY_TOKEN','Secret','опционально: расширенная статистика VK-сообщества'],['TELEGRAM_CHANNEL_URL','Text','опционально: другой публичный Telegram URL'],['MAX_BOT_TOKEN','Secret','опционально: расширение MAX через Bot API'],['MAX_CHANNEL_ID','Text','опционально: ID канала MAX для Bot API'],['VK_SERVICE_TOKEN','Secret','read-токен VK для wall.get; основной вариант для автоматической загрузки постов'],['VK_CLIENT_TOKEN','Secret','альтернативное имя read-токена VK; приложение поддерживает его наравне с VK_SERVICE_TOKEN'],['VK_APP_ID','Text','опционально: ID приложения VK; вместе с VK_APP_SECRET позволяет получать серверный токен автоматически'],['VK_APP_SECRET','Secret','опционально: защищённый ключ приложения VK'],['VK_USER_TOKEN','Secret','опционально: пользовательский read-token для постов VK'],['VK_COMMUNITY_URL','Text','опционально: публичная страница VK для резервного чтения постов'],['VK_GROUP_ID','Text','опционально: ID сообщества, если автоопределение не сработало']];
    const all=[...required,...optional];document.getElementById('credentialChecklist').innerHTML=all.map(([k,t,use])=>`<tr><td><code>${k}</code></td><td>${t}</td><td>${apiStatus.runtime?.[k]?pill('Есть','good'):pill(optional.some(x=>x[0]===k)?'Опционально':'Нет',optional.some(x=>x[0]===k)?'info':'bad')}</td><td>${esc(use)}</td></tr>`).join('');const missing=required.filter(([k])=>!apiStatus.runtime?.[k]).map(x=>x[0]);document.getElementById('runtimeSummary').innerHTML=missing.length?`Не хватает обязательных параметров: <strong>${missing.map(esc).join(', ')}</strong>`:'<strong>Все обязательные параметры текущей конфигурации присутствуют.</strong>';
    document.getElementById('syncLogTable').innerHTML=(state.syncLog||[]).length?(state.syncLog||[]).map(x=>`<tr><td>${esc(x.source)}</td><td>${esc(dateTimeRu(x.lastSync))}</td><td>${pill(statusLabel(x.status),x.status==='ok'?'good':x.status==='error'?'bad':'warn')}</td><td>${esc(x.message||'')}</td></tr>`).join(''):'<tr><td colspan="4" class="empty-cell">Журнал пока пуст.</td></tr>';renderHealth();}

  function renderAll(){renderOverview();renderPerformance();renderSite();renderBusiness();renderSeo();renderAds();renderSocial();renderEmail();renderTasks();renderReports();renderIntegrations();}
  function navigate(view){document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id===view));if(view==='retail')window.CSRetail?.load(selectedRange.from,selectedRange.to);document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===view));const copy={overview:['Обзор','Состояние сайта, обращения и то, как люди вас находят.'],performance:['Эффективность','Пьедестал каналов: где больше результата, качества и отдачи от усилий и бюджета.'],site:['Сайт','Полная Метрика: поведение, источники, страницы, цели, UTM и поисковые фразы.'],retail:['Розница','ВсеИнструменты: продажи, посещения розничного раздела и переходы к товарам.'],business:['Яндекс Карты','Профиль компании: посещаемость, целевые действия, маршруты и запросы из Яндекс Бизнеса.'],seo:['SEO','Яндекс Вебмастер + Google Search Console: запросы, позиции, CTR, индексация и план изменений.'],ads:['Реклама','Яндекс Директ и VK Реклама: деньги, качество трафика и результат.'],social:['Соцсети','VK, Telegram, MAX и Дзен: публикации, просмотры, темы, форматы и рекомендации по каждому посту.'],email:['Email','UniSender: доставляемость, открытия, клики, ссылки и качество рассылок.'],tasks:['Рабочее пространство','Канбан, чек-листы, заметки и рекомендации, связанные с реальной аналитикой.'],reports:['Отчёты','Сводный PDF, комментарий по данным и выгрузки для дальнейшего анализа.'],integrations:['Интеграции','Состояние API, runtime-параметры и журнал синхронизаций.']}[view];document.getElementById('pageTitle').textContent=copy[0];document.getElementById('pageSubtitle').textContent=copy[1];document.getElementById('sidebar').classList.remove('open');}
  function shortUrl(v){try{const u=new URL(v);return u.pathname==='/'?u.hostname:`${u.hostname}${u.pathname}`;}catch{return truncate(v,58)}}
  function truncate(s,n){const x=String(s||'');return x.length>n?`${x.slice(0,n-1)}…`:x;}
  function hash(s){let h=2166136261;for(const c of String(s)){h^=c.charCodeAt(0);h=Math.imul(h,16777619)}return (h>>>0).toString(36);}

  document.getElementById('loginForm').addEventListener('submit',login);
  document.getElementById('logoutBtn').addEventListener('click',logout);
  document.querySelectorAll('.nav-item').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.view)));
  document.getElementById('mobileMenuBtn').addEventListener('click',()=>document.getElementById('sidebar').classList.toggle('open'));

  document.getElementById('seoSearch').addEventListener('input',renderSeoTable);
  document.getElementById('seoTableToggle')?.addEventListener('click',()=>{seoTableExpanded=!seoTableExpanded;renderSeoTable();});
  document.getElementById('syncBtn').addEventListener('click',async()=>{await Promise.all([fetchStatus(),loadData()]);showAlert('Сохранённые данные перечитаны. Для свежих цифр запустите синхронизацию нужного источника.','success');});
  document.getElementById('overviewMetrikaSyncBtn')?.addEventListener('click',()=>syncOne('metrika'));
  document.getElementById('syncAllBtn').addEventListener('click',syncAll);
  document.getElementById('quickReportBtn').addEventListener('click',()=>{navigate('reports');renderReports()});
  document.getElementById('generateReportBtn').addEventListener('click',downloadPdf);
  document.getElementById('downloadCommentBtn').addEventListener('click',downloadComment);
  document.getElementById('downloadJsonBtn').addEventListener('click',downloadJson);
  document.getElementById('downloadCsvBtn').addEventListener('click',downloadCsv);

  document.getElementById('reportName').addEventListener('input',renderReports);
  document.querySelectorAll('.reportCheck').forEach(x=>x.addEventListener('change',renderReports));
  document.getElementById('addTaskBtn').addEventListener('click',()=>openTaskDialog());
  document.getElementById('taskForm').addEventListener('submit',async e=>{e.preventDefault();try{const id=document.getElementById('taskEditId').value||`kanban-${Date.now()}`;await workspaceSave({id,kind:'kanban',title:document.getElementById('taskTitleInput').value.trim(),body:document.getElementById('taskBodyInput').value.trim(),status:document.getElementById('taskStatusInput').value,priority:document.getElementById('taskPriorityInput').value,dueDate:document.getElementById('taskDueInput').value||null});document.getElementById('taskDialog').close();await loadData();}catch(ex){showAlert(ex.message||'Не удалось сохранить карточку','error')}});
  document.getElementById('pushAutoToKanbanBtn').addEventListener('click',pushRecommendationsToKanban);
  document.getElementById('addChecklistBtn').addEventListener('click',()=>{document.getElementById('checklistTitleInput').value='';document.getElementById('checklistDialog').showModal()});
  document.getElementById('checklistForm').addEventListener('submit',async e=>{e.preventDefault();const title=document.getElementById('checklistTitleInput').value.trim();if(!title)return;await workspaceSave({id:`checklist-${Date.now()}`,kind:'checklist',title});document.getElementById('checklistDialog').close();await loadData();});
  document.getElementById('checkItemForm').addEventListener('submit',async e=>{e.preventDefault();const title=document.getElementById('checkItemTitleInput').value.trim(),parentId=document.getElementById('checkItemParentInput').value;if(!title||!parentId)return;await workspaceSave({id:`checkitem-${Date.now()}`,kind:'checkitem',parentId,title});document.getElementById('checkItemDialog').close();await loadData();});
  document.querySelectorAll('.template-btn').forEach(b=>b.addEventListener('click',()=>createChecklistTemplate(b.dataset.template)));
  document.getElementById('addNoteBtn').addEventListener('click',()=>openNoteDialog());
  document.getElementById('noteForm').addEventListener('submit',async e=>{e.preventDefault();const title=document.getElementById('noteTitleInput').value.trim();if(!title)return;await workspaceSave({id:document.getElementById('noteEditId').value||`note-${Date.now()}`,kind:'note',title,body:document.getElementById('noteBodyInput').value.trim(),pinned:document.getElementById('notePinnedInput').checked});document.getElementById('noteDialog').close();await loadData();});
  document.getElementById('noteSearch').addEventListener('input',()=>renderNotes(workspaceBy('note')));
  document.querySelectorAll('.dialog-close').forEach(b=>b.addEventListener('click',()=>document.getElementById(b.dataset.dialog)?.close()));
  document.getElementById('openBusinessViewBtn').addEventListener('click',()=>navigate('business'));
  document.getElementById('saveGoalSettingsBtn').addEventListener('click',async()=>{try{await saveGoalSettings()}catch(e){showAlert(e.message||'Не удалось сохранить основные цели','error')}});
  document.querySelectorAll('.sync-source-btn').forEach(b=>b.addEventListener('click',()=>syncOne(b.dataset.syncSource)));


  document.querySelectorAll('.workspace-tab').forEach(b=>b.addEventListener('click',()=>setWorkspaceTab(b.dataset.workspaceTab)));
  setWorkspaceTab('today');
  document.getElementById('businessProfileSettingsBtn')?.addEventListener('click',async()=>{document.getElementById('businessProfileDialog').showModal();await loadBusinessCandidates(false);});
  document.getElementById('refreshBusinessCandidatesBtn')?.addEventListener('click',()=>loadBusinessCandidates(true));
  document.getElementById('businessProfileForm')?.addEventListener('submit',saveBusinessProfile);

  function refreshDateBounds(){
    const from=document.getElementById('dateFrom'),to=document.getElementById('dateTo');if(!from||!to)return;
    const now=new Date(),min=new Date(now);min.setDate(min.getDate()-365);
    from.min=to.min=localISO(min);from.max=to.max=localISO(now);
  }
  function initDateRangeControls(){
    const from=document.getElementById('dateFrom'),to=document.getElementById('dateTo');if(!from||!to)return;
    refreshDateBounds();from.value=selectedRange.from;to.value=selectedRange.to;
    const label=document.getElementById('activeRangeLabel');if(label)label.textContent=rangeLabel();const rlabel=document.getElementById('reportRangeLabel');if(rlabel)rlabel.textContent=rangeLabel();
    const commit=changed=>{
      refreshDateBounds();
      if(!from.value||!to.value)return;
      if(from.value>to.value){if(changed===from)to.value=from.value;else from.value=to.value;}
      if(!from.validity.valid||!to.validity.valid)return;
      void applyDateRange(from.value,to.value);
    };
    from.addEventListener('change',()=>commit(from));to.addEventListener('change',()=>commit(to));
    for(const input of [from,to]){input.addEventListener('focus',refreshDateBounds);input.addEventListener('pointerdown',refreshDateBounds);}
    window.addEventListener('focus',refreshDateBounds);
    document.addEventListener('visibilitychange',refreshDateBounds);
    setInterval(refreshDateBounds,60000);
    const presets=[...document.querySelectorAll('[data-range-preset]')];
    if(presets.length&&!document.querySelector('[data-range-preset="0"]')){
      const month=presets[0].cloneNode(false);month.removeAttribute('id');month.dataset.rangePreset='0';month.textContent='Месяц';month.title='С начала текущего месяца по сегодня';presets[presets.length-1].after(month);
    }
    document.querySelectorAll('[data-range-preset]').forEach(b=>b.addEventListener('click',()=>setPreset(num(b.dataset.rangePreset))));
  }
  initDateRangeControls();
  document.addEventListener('visibilitychange',async()=>{
    if(document.visibilityState!=='visible'||!currentUser||syncBusy||Date.now()-lastForegroundRefresh<10*60000)return;
    lastForegroundRefresh=Date.now();
    await Promise.all([fetchStatus(),loadData()]);
    // Focus/visibility changes only refresh cached views, never start expensive sync.
    checkVersion();
  });
  initAuth();
})();
