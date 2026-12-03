(() => {
  'use strict';
  const { products, records, dateEnd } = window.REVIEW_FIXTURES;
  const STORAGE = 'qianchuan-selling-point-review-v1';
  const readSaved = () => {
    try {
      const v = JSON.parse(localStorage.getItem(STORAGE) || '{}');
      return v && typeof v === 'object' ? v : {};
    } catch { return {}; }
  };
  const saved = readSaved();
  const $ = id => document.getElementById(id);
  const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const esc = x => String(x ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const nf = new Intl.NumberFormat('zh-CN');
  const num = n => nf.format(n);
  const pct = n => n === null ? '—' : n.toFixed(2)+'%';
  const yuan = n => n === null ? '—' : '¥'+num(Math.round(n));
  const time = (n,tenth=true) => '00:'+String(Math.floor(n || 0)).padStart(2,'0')+(tenth?'.'+Math.floor((Math.max(0,n || 0)+.0001)%1*10):'');
  const isMobile = () => matchMedia('(max-width:760px)').matches;
  const media = (name, ext) => `media/${name}.${ext}`;
  const state = {
    product:'cup',account:'all',days:30,page:'compare',point:'防漏',material:'QC-072',offset:6.4,sort:'rate',descending:true,
    search:'',performance:'',secondary:'',listPage:0,draft:null,lastReview:null,editId:null,editReturn:null,back:'compare',
  };
  const PRODUCT = () => products[state.product];
  const points = () => PRODUCT().points.map(x=>x[0]);
  const recordsForScope = () => records.filter(r=>r.product===state.product && (state.account==='all'||r.account===state.account) && r.age<state.days).map(record => {
    const override = saved[record.id];
    if (!override || !points().includes(override.primary) || !Array.isArray(override.secondary)) return record;
    return { ...record, primary:override.primary, secondary:[...new Set(override.secondary)].filter(p=>points().includes(p)&&p!==override.primary), reviewed:true };
  });
  const reviewQueue = rows => rows.filter(r=>!r.primary);
  const selectedRows = (rows,point) => rows.filter(r=>r.primary===point);
  const summarize = rows => {
    const s = rows.reduce((a,r)=>({clicks:a.clicks+r.clicks,orders:a.orders+r.orders,spend:a.spend+r.spend}),{clicks:0,orders:0,spend:0});
    return { ...s,count:rows.length,rate:s.clicks ? s.orders/s.clicks*100 : null,cpa:s.orders?s.spend/s.orders:null };
  };
  const allGroups = rows => points().map(name=>({name,...summarize(selectedRows(rows,name))}));
  const compareMetric = (a,b) => {
    const av=a[state.sort], bv=b[state.sort];
    if (av === null) return bv === null ? 0 : 1;
    if (bv === null) return -1;
    return (state.descending?bv-av:av-bv) || points().indexOf(a.name)-points().indexOf(b.name);
  };
  function orderedGroups(rows) {
    const all=allGroups(rows);
    const ranked=all.filter(g=>g.count>=10).sort(compareMetric);
    const observations=all.filter(g=>g.count<10).sort((a,b)=>(b.rate??-1)-(a.rate??-1));
    const display=ranked.map((g,i)=>({...g,index:i+1}));
    // The strong-but-small signal stays easy to spot alongside the leader; it has no rank.
    if (observations.length && display.length && state.sort==='rate' && state.descending && observations[0].count && observations[0].rate>display[0].rate) {
      display.splice(1,0,observations.shift());
    }
    return [...display,...observations];
  }
  function metrics(r) {
    const s=summarize([r]);
    return `<dl class="metrics"><div><dt>点击</dt><dd>${num(r.clicks)}</dd></div><div><dt>成交</dt><dd>${num(r.orders)}</dd></div><div><dt>转化率</dt><dd>${pct(s.rate)}</dd></div><div><dt>成本</dt><dd>${yuan(s.cpa)}</dd></div></dl>`;
  }
  function thumb(r) {
    return `<span class="row-thumb"><img loading="lazy" src="${media(r.media,'webp')}" alt="">${icon('play')}<time>${time(r.duration,false)}</time></span>`;
  }
  function titlebar(title,description) {
    return `<div class="view-head"><h1>${title}</h1>${description?`<p>${description}</p>`:''}</div>`;
  }
  function empty(txt='当前条件下没有匹配素材。') { return '<p class="empty">'+txt+'</p>'; }
  function attr(sel) {return sel ? ' aria-current="page"' : '';}

  function renderCompare(rows) {
    const groups=orderedGroups(rows);
    const hdr=(title,key,extra='')=>`<th scope="col" aria-sort="${state.sort===key?(state.descending?'descending':'ascending'):'none'}"><button type="button" data-sort="${key}">${title}${state.sort===key?(state.descending?' ↓':' ↑'):extra}</button></th>`;
    const max=Math.max(4.75,...groups.map(g=>g.rate||0));
    const small=groups.filter(g=>g.count && g.count<10);
    return titlebar('卖点对比','同一商品 · 按主卖点聚合（每条素材只归一个主卖点）')+
      `<table class="compare-table" aria-label="按主卖点对比">
        <thead><tr><th scope="col">主卖点</th>${hdr('素材数','count')}${hdr('点击','clicks',icon('info'))}${hdr('成交','orders',icon('info'))}${hdr('转化率','rate')}${hdr('成交成本','cpa')}</tr></thead>
        <tbody>${groups.map(g=>`<tr class="${g.name===state.point?'is-selected ':''}${g.index?'':'is-observation'}" data-point-row="${esc(g.name)}">
          <td><button type="button" class="point-btn" data-point="${esc(g.name)}" aria-pressed="${g.name===state.point}" aria-label="${esc(g.name)}：${g.count} 条素材，${pct(g.rate)}${g.index?'':'，观察组，不参与排名'}">
            <span class="near-index" aria-hidden="true">${g.index||'·'}</span><strong>${esc(g.name)}</strong>${g.index?'':`<span class="spot">${g.count?'小样本':'无样本'}</span>`}<span class="mobile-row-meta">${g.count} 条素材 · ${num(g.orders)} 成交</span></button>
          </td>
          <td>${g.count}</td><td>${num(g.clicks)}</td><td>${num(g.orders)}</td>
          <td class="conversion-cell"><span class="rate-value">${pct(g.rate)}</span><span class="rate-bar" aria-hidden="true"><i style="width:${Math.round((g.rate||0)/max*100)}%"></i></span></td><td>${yuan(g.cpa)}</td>
        </tr>`).join('')}</tbody>
      </table>
      <p class="footnote">${icon('info')}<span>${small.length?`${esc(small.map(g=>g.name).join('、'))}样本量较低（&lt; 10 条），仅供观察，不参与排名。`:'少于 10 条素材的卖点只做观察，不参与排名。'}${reviewQueue(rows).length?`另有 ${reviewQueue(rows).length} 条待复核未计入。`:''}</span></p>`;
  }

  function listData(rows) {
    const q=state.search.trim().toLowerCase();
    return (state.point?selectedRows(rows,state.point):rows.filter(r=>r.primary)).filter(r=>
      (!q || [r.id,r.title,...r.lines.map(l=>l[1])].join(' ').toLowerCase().includes(q)) &&
      (!state.secondary||r.secondary.includes(state.secondary)) &&
      (!state.performance|| (state.performance==='converted' ? r.orders>0 : state.performance==='low' ? summarize([r]).rate<2 : summarize([r]).rate>=3))
    ).sort((a,b)=>b.clicks-a.clicks || a.id.localeCompare(b.id));
  }
  const pageSize=8;
  function renderList(rows) {
    const inGroup=state.point?selectedRows(rows,state.point):rows.filter(r=>r.primary);
    return `<div class="view-head">
      <div class="crumb"><button type="button" data-nav="compare">${icon('back')}卖点对比</button>${state.point?`<span>/</span><button type="button" data-all>全部素材</button>`:''}</div>
      <h1>${state.point?esc(state.point)+' · 素材列表':'素材列表'}</h1><p>${inGroup.length} 条素材 · 同一商品下的可复核证据</p>
    </div>
    <div class="filters">
      <label class="searchbox">${icon('search')}<input type="search" id="search" aria-label="搜索素材、ID 或原话" placeholder="搜索素材名称 / ID / 原话" value="${esc(state.search)}"></label>
      <select id="performance" aria-label="投放效果"><option value="">投放效果：全部</option><option value="converted">有成交</option><option value="high">转化率 ≥ 3%</option><option value="low">转化率 &lt; 2%</option></select>
      <select id="secondaryFilter" aria-label="次卖点"><option value="">次卖点：全部</option>${points().map(p=>`<option value="${esc(p)}">${esc(p)}</option>`).join('')}</select>
    </div><div id="materialsRegion">${renderMaterials(rows)}</div>`;
  }
  function renderMaterials(rows, pending=false) {
    const all=pending?reviewQueue(rows):listData(rows);
    const last=Math.max(0,Math.ceil(all.length/pageSize)-1);
    state.listPage=Math.min(state.listPage,last);
    const current=all.slice(state.listPage*pageSize,(state.listPage+1)*pageSize);
    if (!all.length) return empty(pending?'当前范围没有待复核素材。':'当前条件下没有匹配素材。');
    return `<table class="material-list" aria-label="${pending?'待复核素材':'素材明细'}"><thead><tr><th scope="col">素材名称 / ID</th><th scope="col">点击</th><th scope="col">成交</th><th scope="col">转化率</th></tr></thead><tbody>
      ${current.map(r=>`<tr class="${r.id===state.material?'is-selected':''}" data-material="${r.id}"><td><button type="button" class="row-select" data-id="${r.id}" aria-pressed="${r.id===state.material}">${thumb(r)}<span>${esc(r.title)}<small>${r.id}${pending&&r.suggested?' · 建议 '+esc(r.suggested):''}</small></span></button></td><td>${num(r.clicks)}</td><td>${num(r.orders)}</td><td>${pct(summarize([r]).rate)}</td></tr>`).join('')}
    </tbody></table>
    <div class="list-pager"><button type="button" class="button" data-page="-1"${!state.listPage?' disabled':''}>上一页</button><span>${state.listPage+1} / ${last+1} · ${all.length} 条</span><button type="button" class="button" data-page="1"${state.listPage===last?' disabled':''}>下一页</button></div>`;
  }
  function video(r) {
    return `<div class="media">
      <video id="replay" muted playsinline preload="metadata" poster="${media(r.media,'webp')}" src="${media(r.media,'mp4')}" aria-label="${esc(r.title)}演示画面"></video>
      <div class="media-shade"></div>
      <div class="player"><button type="button" id="play" class="icon-btn" aria-label="播放">${icon('play')}</button><output id="playTime">${time(state.offset).slice(1)} / ${time(r.duration).slice(1)}</output><button type="button" id="fullscreen" class="icon-btn" aria-label="全屏">${icon('full')}</button>
      <input id="scrub" type="range" aria-label="播放进度" min="0" max="${r.duration}" step="0.1" value="${state.offset}"></div>
    </div>`;
  }
  function transcript(r) {
    return `<div class="transcript"><h3 class="creative-title">${esc(r.title)} / ${r.id}<button type="button" aria-label="素材来源说明" class="mini-link" data-source>${icon('expand')}</button></h3>
      ${metrics(r)}<div class="text-lines"><h3>转写文案</h3>${r.lines.map(([sec,txt],i)=>`<button type="button" class="line" data-second="${sec}" data-line="${i}"><time><span class="here" aria-hidden="true">▶</span>${time(sec)}</time><span>${esc(txt)}</span></button>`).join('')}</div>
      <div class="tags"><span class="tag is-main">主卖点 <b>${esc(r.primary||'待复核')}</b></span>${r.secondary.length?`<span class="tag">次卖点 <b>${r.secondary.map(esc).join(' · ')}</b></span>`:''}</div>
      <p class="source-note">样例画面 · 对应文稿为预置示例</p>
    </div>`;
  }
  function proofRows(rows) {
    if (state.page==='review') return reviewQueue(rows);
    if (state.page==='list' || state.page==='evidence'&&state.back==='list') return listData(rows);
    return state.point?selectedRows(rows,state.point):rows.filter(r=>r.primary);
  }
  function renderProof(rows) {
    const scope=proofRows(rows);
    const row=scope.find(r=>r.id===state.material)||scope[0];
    if (!row) return '<h2>卖点证据</h2>'+empty('该卖点在当前筛选中没有可回看的素材。');
    if (row.id!==state.material) { state.material=row.id;state.offset=0; }
    const idx=scope.indexOf(row);
    const group=row.primary||state.point;
    return `<header class="proof-titlebar"><h2>卖点证据${group?' · '+esc(group):''} <small>${scope.length} 条素材</small></h2><button type="button" class="button" data-list-group="${esc(group||'')}">查看全部 →</button></header>
    <div class="proof-content">${video(row)}${transcript(row)}</div><nav class="proof-pagination" aria-label="素材证据翻页"><button type="button" data-step="-1"${idx<=0?' disabled':''}>${icon('back')} 上一条</button><output>${idx+1} / ${scope.length}</output><button type="button" data-step="1"${idx>=scope.length-1?' disabled':''}>下一条 ${icon('next')}</button></nav>`;
  }

  function ensureDraft(row) {
    if (state.draft?.id===row.id) return;
    state.draft={id:row.id,primary:row.primary||row.suggested||points()[0],secondary:[...row.secondary]};
  }
  function showDiff(before,after,isPercentage=false) {
    if (before===null || after===null) return '<span>—</span>';
    const delta=isPercentage?Math.round((after-before)*100)/100:Math.round(after-before);
    if (!delta) return '<span>—</span>';
    return `<span class="${delta>=0?'positive':'negative'}">${isPercentage?'':(delta>=0?'↑ ':'↓ ')}${delta>0?'+':''}${isPercentage?delta.toFixed(2)+'pp':num(delta)}</span>`;
  }
  function diffPanel(before,after,point,committed=false) {
    const values=[['素材数','count',num],['点击','clicks',num],['成交','orders',num],['转化率','rate',pct],['成交成本','cpa',yuan]];
    return `<header><h3>分组统计（${esc(point)}）</h3><span class="soft-label">${committed?'已更新':'更新后'}</span></header><dl>${values.map(([label,k,formatter])=>`<div class="delta-row"><dt>${label}</dt><dd>${formatter(after[k])}</dd>${showDiff(before[k],after[k],k==='rate')}</div>`).join('')}</dl>`;
  }
  function draftDelta(rows, row) {
    const group=selectedRows(rows,state.draft.primary);
    const next=[...group.filter(r=>r.id!==row.id),row];
    return diffPanel(summarize(group),summarize(next),state.draft.primary);
  }
  function renderReview(rows) {
    const queue=reviewQueue(rows);
    const edit=state.editId?rows.find(r=>r.id===state.editId && r.primary):null;
    const confirmation=state.lastReview && rows.some(r=>r.id===state.lastReview.id) ? state.lastReview : null;
    const row=edit||queue.find(r=>r.id===state.material)||queue[0];
    if (!row) return (confirmation?`<section class="review-summary">${diffPanel(confirmation.before,confirmation.after,confirmation.point,true)}</section>`:'')+empty('待复核素材已经处理完毕。');
    if (row.id!==state.material) {state.material=row.id;state.offset=0;}
    ensureDraft(row);
    return `<header class="proof-titlebar"><h2>确认主卖点 <small>${row.id}</small></h2><span class="spot">待复核</span></header>
      <div class="review-eval">${video(row)}${transcript(row)}</div>
      ${confirmation?`<section class="review-summary" aria-label="刚保存的统计">${diffPanel(confirmation.before,confirmation.after,confirmation.point,true)}</section>`:''}
      <form id="reviewForm" class="review-form">
        <div class="review-inputs"><label for="primaryReview"><strong>主卖点（唯一）</strong></label><select id="primaryReview" required>${points().map(p=>`<option value="${esc(p)}"${p===state.draft.primary?' selected':''}>${esc(p)}</option>`).join('')}</select>
        <strong id="secondaryHeading">次卖点（可多选）</strong><div class="check-grid" aria-labelledby="secondaryHeading" id="reviewChecks">${checks()}</div>
        <div class="review-actions"><button type="button" class="button" data-cancel-review>取消</button><button type="submit" class="button solid">保存并更新</button></div></div>
        <section class="review-summary" id="draftSummary" aria-label="更新后分组统计">${draftDelta(rows,row)}</section>
      </form>`;
  }
  function checks() {
    return points().filter(p=>p!==state.draft.primary).map(p=>`<label><input type="checkbox" data-review-secondary value="${esc(p)}"${state.draft.secondary.includes(p)?' checked':''}>${esc(p)}</label>`).join('');
  }
  function rules() {
    return titlebar('分组规则','同商品、同账户范围、同一时间窗口。')+
      `<article><h2>先匹配素材，再确认卖点</h2><p>真实业务中，先在授权账户读取素材与投放数据，再转写口播、识别卖点，并按素材 ID 匹配。这个公开演示只读取离线预置数据与示意片段，不连接千川、不在线转写。</p></article>
      <article><h2>只把消耗与成交算一次</h2><ul><li>一条素材只拥有一个主卖点。次卖点可多选，仅供检索和复核。</li><li>待复核素材没有确定主卖点，不纳入分组统计与排序。确认后按当前范围实时重算。</li><li>转化率 = 组内成交合计 ÷ 点击合计；成交成本 = 组内消耗合计 ÷ 成交合计。分母为零显示「—」。</li><li>少于 10 条的组单独观察，不参与正式排名。此阈值是演示规则，不等同统计显著性。</li></ul></article>
      <article><h2>日期口径</h2><p>固定样例截止到 ${dateEnd}。日期控件变更的是这批样例的观察范围；复核修改只留在当前浏览器。可从「⋯」或顶栏信息按钮恢复。</p></article>`;
  }
  function findings(rows) {
    const all=allGroups(rows);
    const formal=all.filter(g=>g.count>=10 && g.rate!==null);
    const leader=formal.slice().sort((a,b)=>b.rate-a.rate)[0];
    const cheap=formal.filter(g=>g.cpa!==null).sort((a,b)=>a.cpa-b.cpa)[0];
    const watch=all.filter(g=>g.count>0&&g.count<10).sort((a,b)=>(b.rate??-1)-(a.rate??-1));
    return titlebar('分析结论',`${PRODUCT().name} · 仅基于当前筛选范围`)+
      `<div class="findings-card"><article><h2>转化率领先</h2>${leader?`<strong>${esc(leader.name)} · ${pct(leader.rate)}</strong><p>${leader.count} 条素材，${num(leader.orders)} 次成交 / ${num(leader.clicks)} 次点击。</p><button class="button" type="button" data-list-group="${esc(leader.name)}">回看证据 →</button>`:'<p>当前没有达到样本线的卖点。</p>'}</article>
      <article><h2>成交成本较低</h2>${cheap?`<strong>${esc(cheap.name)} · ${yuan(cheap.cpa)}</strong><p>当前正式组内最低，每次成交的实际聚合成本。</p><button class="button" type="button" data-list-group="${esc(cheap.name)}">回看证据 →</button>`:'<p>当前没有可算成本的正式组。</p>'}</article></div>
      <article><h2>单独观察</h2><p>${watch.length?watch.map(g=>esc(g.name)+' '+pct(g.rate)+'（'+g.count+' 条）').join('、'):'当前没有小样本组。'}</p></article>
      <article><h2>下一步核验</h2><p>先回看素材与口播对应处，核对受众、投放时间和曝光差异。${reviewQueue(rows).length?` 当前还有 ${reviewQueue(rows).length} 条待复核，未进入统计。`:''}</p><button class="button" type="button" data-nav="review">查看待复核</button></article>`;
  }
  function renderPeek(rows) {
    const pool=proofRows(rows);
    const r=pool.find(r=>r.id===state.material)||pool[0];
    if (!r) return '';
    return `<button type="button" class="peek-btn" data-nav="evidence">${thumb(r)}<span><strong>${esc(r.title)} / ${r.id}</strong><small>${esc(r.primary||'待复核')} · ${pct(summarize([r]).rate)} 转化率</small></span>${icon('next')}</button>`;
  }

  function render() {
    const focused = document.activeElement;
    const preserved = focused?.dataset.point ? ['point',focused.dataset.point] : focused?.dataset.id ? ['id',focused.dataset.id] : null;
    const rows = recordsForScope();
    const pending=reviewQueue(rows).length;
    const total=records.filter(r=>r.product===state.product).length;
    $('product').value=state.product;$('account').value=state.account;$('dateRange').value=String(state.days);
    $('scopeThumb').src=media(PRODUCT().poster,'webp');
    $('datasetLabel').textContent='样例数据 · '+(rows.length===total ? total+' 条素材' : rows.length+' / '+total+' 条素材');
    $('reviewCount').textContent='('+pending+')';
    $('mobileReviewCount').textContent=pending;
    document.querySelector('.dot').hidden=!pending;
    for (const b of document.querySelectorAll('.rail-nav button,.mobile-tabs button')) {
      if (b.dataset.nav===state.page || !isMobile() && state.page==='evidence' && b.dataset.nav===state.back) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');
    }
    $('workspace').dataset.view=$('leftView').dataset.view=state.page;
    const ruleMode=state.page==='rules'||state.page==='findings';
    const isReview=state.page==='review';
    $('leftView').classList.toggle('text-panel',ruleMode);
    $('proof').classList.toggle('review-proof',isReview);
    $('proof').hidden=ruleMode;
    const left=state.page==='evidence'?state.back:state.page;
    if (left==='compare') $('leftView').innerHTML=renderCompare(rows);
    else if (left==='list') {
      $('leftView').innerHTML=renderList(rows);
      $('performance').value=state.performance;
      $('secondaryFilter').value=state.secondary;
    }
    else if (left==='review') $('leftView').innerHTML=titlebar('待复核','核对画面与口播，确认唯一主卖点后纳入统计。')+`<div id="materialsRegion">${renderMaterials(rows,true)}</div>`;
    else $('leftView').innerHTML=left==='rules'?rules():findings(rows);
    $('proof').innerHTML=ruleMode?'':isReview?renderReview(rows):renderProof(rows);
    // Evidence can pick a fallback creative when the filters change; sync list highlighting.
    $('leftView').querySelectorAll('[data-material]').forEach(tr=>{
      const selected=tr.dataset.material===state.material;
      tr.classList.toggle('is-selected',selected);
      tr.querySelector('button').setAttribute('aria-pressed',String(selected));
    });
    $('mobilePeek').innerHTML=renderPeek(rows);
    bindVideo();
    if (preserved) [...$('leftView').querySelectorAll(`[data-${preserved[0]}]`)].find(b=>b.dataset[preserved[0]]===preserved[1])?.focus({preventScroll:true});
  }

  function bindVideo() {
    const v=$('replay');
    if (!v) return;
    const scrub=$('scrub');
    const initial=state.offset;
    const seconds=[...$('proof').querySelectorAll('[data-second]')];
    const format=n=>Math.floor(n/60)+':'+String(Math.floor(n)%60).padStart(2,'0')+'.'+Math.floor((n+.0001)%1*10);
    const update=(t) => {
      scrub.value=t;
      $('playTime').value=`${format(t)} / ${format(Number(scrub.max))}`;
      let row=seconds[0];
      for (const b of seconds) if (Number(b.dataset.second)<=t+.03) row=b;
      seconds.forEach(b=> {
        b.classList.toggle('is-active',b===row);
        if (b===row) b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');
      });
    };
    function seek(t) {
      state.offset=t;
      if (v.readyState) v.currentTime=Math.min(t, Number.isFinite(v.duration)?v.duration:t);
      update(t);
    }
    update(initial);
    v.addEventListener('loadedmetadata',()=>seek(state.offset),{once:true});
    v.addEventListener('timeupdate',()=>{if ($('replay')===v) {state.offset=v.currentTime;update(v.currentTime);}});
    function playSwitch() {
      if (v.paused) {
        if (v.ended) seek(0);
        v.play().catch(()=>toast('片段未能播放。请确认媒体文件在页面旁。'));
      } else v.pause();
    }
    const syncButton = () => {
      const btn=$('play');
      if ($('replay')!==v || !btn) return;
      btn.innerHTML=icon(v.paused?'play':'pause');
      btn.setAttribute('aria-label',v.paused?'播放':'暂停');
    };
    v.addEventListener('play',syncButton);v.addEventListener('pause',syncButton);v.addEventListener('ended',syncButton);
    v.addEventListener('error',()=>{if ($('replay')===v) toast('当前片段无法加载，请检查解压后的媒体目录。');});
    v.addEventListener('click',playSwitch);
    $('play').addEventListener('click',playSwitch);
    scrub.addEventListener('input',()=>seek(Number(scrub.value)));
    $('fullscreen').addEventListener('click',()=>{
      const holder=v.closest('.media');
      if (document.fullscreenElement) document.exitFullscreen?.();
      else if (holder?.requestFullscreen) holder.requestFullscreen().catch(()=>toast('当前浏览器不支持全屏。'));
      else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
      else toast('当前浏览器不支持全屏。');
    });
    seconds.forEach(b=> b.addEventListener('click',()=>seek(Number(b.dataset.second))));
  }

  function navigate(view,options={}) {
    const old=state.page;
    if (view==='evidence') state.back=old==='list'?'list':'compare';
    if (view==='list' && old==='evidence' && state.back==='list' && !options.keepScope) {
      // A mobile tab returns to the actual list, including its search and filters.
    } else if (view==='list') {
      state.point=options.keepScope?options.point:'';
      state.search='';state.performance='';state.secondary='';state.listPage=0;
    }
    if (view==='compare' && !state.point) {
      const row=recordsForScope().find(r=>r.id===state.material);
      state.point=row?.primary||points()[0];
    }
    if (view==='review' && old!=='review') {
      state.draft=null;state.lastReview=null;state.editId=null;state.editReturn=null;state.listPage=0;
    }
    state.page=view;
    if (options.closeMenu!==false) setMenu(false);
    render();
    if (isMobile()) window.scrollTo(0,0);
  }
  function setMenu(open) {
    $('scope').classList.toggle('is-open',open);
    $('mobileMenu').setAttribute('aria-expanded',String(open));
  }
  let toastId;
  function toast(text) {
    clearTimeout(toastId);
    $('toast').textContent=text;$('toast').hidden=false;
    toastId=setTimeout(()=>$('toast').hidden=true,3600);
  }
  function openNotes(mode) {
    const current=recordsForScope().find(r=>r.id===state.material);
    $('notesTitle').textContent=mode==='source'?'素材来源 · '+(current?.id||'样例'):'样例与计算口径';
    $('notesBody').innerHTML=mode==='source'
      ? '<p>这一段是本地演示画面，口播文稿和时间点为预置示例，用来演练从素材证据回到分组指标的流程。不提供真实投放视频，也不代表真实商品性能。</p>'+ (current?.primary?'<p><button type="button" class="button" data-edit-group>调整主卖点</button></p>':'')
      : `<p>本页面使用预置数据、文稿和本地演示画面。固定样例截止日期：${dateEnd}。所有排名都基于现有筛选；小样本和待复核单独处理。</p><p>确认的卖点保存在当前浏览器，不会上传。</p><p><button type="button" class="button" data-reset>恢复本地样例配置</button></p>`;
    $('notesDialog').showModal();
  }
  function filterChanged() {
    state.days=Number($('dateRange').value);
    state.product=$('product').value;
    state.account=$('account').value;
    if (!points().includes(state.point) && state.page!=='list') state.point=points()[0];
    if (state.point && !points().includes(state.point)) state.point='';
    if (state.secondary && !points().includes(state.secondary)) state.secondary='';
    state.lastReview=null;state.draft=null;state.editId=null;state.editReturn=null;state.listPage=0;
    render();
  }
  for (const id of ['dateRange','product','account']) $(id).addEventListener('change',filterChanged);
  $('mobileMenu').addEventListener('click',()=>setMenu($('mobileMenu').getAttribute('aria-expanded')!=='true'));
  $('mobileBack').addEventListener('click',()=>navigate(state.page==='evidence'?state.back:'compare'));
  $('about').addEventListener('click',()=>openNotes('settings'));
  $('notesDialog').querySelector('[data-close]').addEventListener('click',()=>$('notesDialog').close());
  $('notesDialog').addEventListener('click',e=>{if(e.target===$('notesDialog'))$('notesDialog').close();});
  document.addEventListener('click',e=>{
    const b=e.target.closest('button');
    if (b?.dataset.nav) {navigate(b.dataset.nav);return;}
    if (b?.hasAttribute('data-all')) {navigate('list');return;}
    if (b?.dataset.listGroup!==undefined) {navigate('list',{keepScope:true,point:b.dataset.listGroup});return;}
    if (b?.hasAttribute('data-source')) {openNotes('source');return;}
    if (b?.hasAttribute('data-edit-group')) {
      state.editReturn={page:state.page,point:state.point,listPage:state.listPage};
      state.editId=state.material;state.page='review';state.draft=null;state.lastReview=null;
      $('notesDialog').close();render();
      if(isMobile()) $('proof').scrollIntoView({block:'start'});
      return;
    }
    if (b?.hasAttribute('data-reset')) {
      if (b.dataset.confirm!=='yes') {b.dataset.confirm='yes';b.textContent='确认清除本地复核';return;}
      for (const id of Object.keys(saved)) delete saved[id];
      try {localStorage.removeItem(STORAGE);} catch {}
      state.lastReview=null;state.draft=null;
      $('notesDialog').close();render();toast('已恢复样例数据。');return;
    }
    if (b?.dataset.sort) {
      state.descending=state.sort===b.dataset.sort?!state.descending:b.dataset.sort!=='cpa';
      state.sort=b.dataset.sort;render();
      $('leftView').querySelector(`[data-sort="${state.sort}"]`)?.focus({preventScroll:true});return;
    }
    if (b?.dataset.step) {
      const scope=proofRows(recordsForScope());
      const next=scope[scope.findIndex(r=>r.id===state.material)+Number(b.dataset.step)];
      if(next){state.material=next.id;state.offset=0;render();}
      $('proof').querySelector(`[data-step="${b.dataset.step}"]:not([disabled])`)?.focus({preventScroll:true});return;
    }
    if (b?.dataset.page) {
      state.listPage+=Number(b.dataset.page);
      const el=$('materialsRegion');if(el) el.innerHTML=renderMaterials(recordsForScope(),state.page==='review');
      el?.querySelector(`[data-page="${b.dataset.page}"]:not([disabled])`)?.focus({preventScroll:true});return;
    }
    if (b?.hasAttribute('data-cancel-review')) {
      state.draft=null;state.lastReview=null;
      if (state.editReturn) {Object.assign(state,state.editReturn);state.editId=null;state.editReturn=null;}
      render();toast('未保存复核修改。');return;
    }
    const point=e.target.closest('[data-point-row]')?.dataset.pointRow;
    if (point!==undefined) {
      const same=point===state.point;
      state.point=point;
      if (!same) {state.material='';state.offset=0;}
      if (isMobile()) navigate('list',{keepScope:true,point});
      else render();
      return;
    }
    const id=e.target.closest('[data-material]')?.dataset.material;
    if (id!==undefined) {
      state.editId=null;state.editReturn=null;
      const same=id===state.material;
      state.material=id;
      if(!same) {state.offset=0;state.draft=null;state.lastReview=null;}
      if(state.page==='list'&&isMobile()) navigate('evidence');
      else render();
    }
  });
  document.addEventListener('input',e=>{
    if(e.target.id!=='search') return;
    state.search=e.target.value;state.listPage=0;
    updateListResults();
  });
  document.addEventListener('change',e=>{
    if (['performance','secondaryFilter'].includes(e.target.id)) {
      if(e.target.id==='performance') state.performance=e.target.value;else state.secondary=e.target.value;
      state.listPage=0;updateListResults();
    } else if(e.target.id==='primaryReview'&&state.draft) {
      state.draft.primary=e.target.value;
      state.draft.secondary=state.draft.secondary.filter(p=>p!==state.draft.primary);
      $('reviewChecks').innerHTML=checks();
      const rows=recordsForScope(), row=rows.find(r=>r.id===state.draft.id);
      if(row) $('draftSummary').innerHTML=draftDelta(rows,row);
    } else if(e.target.hasAttribute('data-review-secondary')&&state.draft) {
      if(e.target.checked) state.draft.secondary=[...new Set([...state.draft.secondary,e.target.value])];
      else state.draft.secondary=state.draft.secondary.filter(p=>p!==e.target.value);
    }
  });

  function updateListResults() {
    const rows=recordsForScope();
    const listing=listData(rows);
    if (!listing.some(r=>r.id===state.material)) {state.material=listing[0]?.id||'';state.offset=0;}
    if ($('materialsRegion')) $('materialsRegion').innerHTML=renderMaterials(rows);
    $('proof').innerHTML=renderProof(rows);
    $('mobilePeek').innerHTML=renderPeek(rows);
    bindVideo();
  }

  document.addEventListener('submit',e=>{
    if(e.target.id!=='reviewForm') return;
    e.preventDefault();
    const rows=recordsForScope(), row=rows.find(r=>r.id===state.draft?.id && (!r.primary||r.id===state.editId));
    if(!row || !points().includes(state.draft.primary)) return;
    const {primary,secondary}=state.draft;
    const before=selectedRows(rows,primary);
    saved[row.id]={primary,secondary:secondary.filter(p=>p!==primary)};
    let persisted=true;
    try {localStorage.setItem(STORAGE,JSON.stringify(saved));} catch {persisted=false;}
    state.lastReview={id:row.id,point:primary,before:summarize(before),after:summarize([...before.filter(r=>r.id!==row.id),row])};
    state.draft=null;
    if (state.editReturn) {Object.assign(state,state.editReturn);state.editId=null;state.editReturn=null;}
    render();
    toast(`${row.id} 已确认归入「${primary}」。`+(persisted?'':' 本浏览器未允许保存，刷新后会恢复。'));
  });

  window.addEventListener('keydown',e=>{
    if(e.key==='Escape' && window.parent!==window && !$('notesDialog').open) window.parent.postMessage({type:'rizet-demo-close'},'*');
  });
  render();
})();
