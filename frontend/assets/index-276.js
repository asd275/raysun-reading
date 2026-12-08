/* inline */

/* ===== 数据引导：高中与小初目录分开加载，文章仍按需加载（异步 + 骨架先行，不再阻塞首屏） ===== */
const CONTENT_REV = '20261011-primary-semantic-short-v2';
function withContentRevision(url){ return url + (url.indexOf('?') === -1 ? '?' : '&') + 'v=' + encodeURIComponent(CONTENT_REV); }
window.__CONTENT_REV__ = CONTENT_REV;
(function(){
  var localHost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  var BASE = localHost ? 'content/' : 'https://raysun-audio-1339311273.cos.ap-beijing.myqcloud.com/content/';
  window.__CONTENT_BASE__ = BASE;
  window.__CATALOGS__ = { high:null, primary:null };   // null = 加载中（调用处均有空值保护）

  // 骨架先行：立即插入两个“目录加载中”占位，秒点目录也有内容、不白屏
  var wrap = document.querySelector('.wrap');
  function pendingHTML(id, label, sub){
    return '<section class="view primary-catalog" id="' + id + '" hidden><div class="primary-catalog-inner">' +
      '<p class="cover-eyebrow">Loading</p><h1>' + label + '</h1><p class="primary-status">' + sub + '</p>' +
      '</div></section>';
  }
  if (wrap){
    wrap.insertAdjacentHTML('beforeend', pendingHTML('view-catalog-high', '高中目录加载中…', '正在获取目录数据，请稍候'));
    wrap.insertAdjacentHTML('beforeend', pendingHTML('view-catalog-primary', '小学 · 初中加载中…', '正在获取目录数据，请稍候'));
  }

  function fetchCatalog(url){
    return fetch(withContentRevision(url), {cache:'no-store'}).then(function(r){
      if (!r.ok) throw new Error('数据加载失败: ' + url + ' (' + r.status + ')');
      return r.json();
    });
  }
  function showDataError(e, file){
    var d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:0;right:0;top:0;padding:14px 16px;background:#c0392b;color:#fff;font:14px/1.5 sans-serif;z-index:9999;';
    d.textContent = '内容数据加载失败：' + e.message + '（' + file + '）。请确认 COS 桶 content/ 目录已上传。';
    document.body.appendChild(d);
  }

  // 高中目录（独立成败，互不影响）
  fetchCatalog(BASE + 'catalog.json').then(function(high){
    window.__CATALOGS__.high = high;
    var h = document.getElementById('view-catalog-high');
    if (h && high.coverSection){
      var wasActive = !h.hidden;
      var highHtml = high.coverSection.replace('id="view-cover"', 'id="view-catalog-high" hidden');
      h.outerHTML = highHtml;
      if (wasActive){ var nh = document.getElementById('view-catalog-high'); if (nh) nh.hidden = false; }
    }
    document.dispatchEvent(new CustomEvent('catalogs-ready'));
  }).catch(function(e){ showDataError(e, 'catalog.json'); });

  // 小学 · 初中目录
  fetchCatalog(BASE + 'catalog-primary.json').then(function(primary){
    window.__CATALOGS__.primary = primary;
    var p = document.getElementById('view-catalog-primary');
    if (p && primary.coverSection){
      var wasActive = !p.hidden;
      p.outerHTML = primary.coverSection;
      if (wasActive){ var np = document.getElementById('view-catalog-primary'); if (np) np.hidden = false; }
    }
  }).catch(function(e){
    window.__CATALOGS__.primary = {version:1,updated:'',sidebar:'',coverCards:'',articleKeys:[]};
    var p = document.getElementById('view-catalog-primary');
    if (p) p.outerHTML = '<section class="view primary-catalog" id="view-catalog-primary" hidden><div class="primary-catalog-inner"><p class="cover-eyebrow">70 Passages · Primary &amp; Junior High 1600 Words</p><h1>小学 · 初中 1600 核心词汇</h1><p class="primary-status">70 篇短文正在逐篇整理。文章、短句音频与生词索引准备完成后，会在这里陆续开放。</p><button type="button" class="route-button route-button-secondary" data-route="catalog-primary" data-retry-primary>重新加载</button><button type="button" class="route-button route-button-secondary" data-route="home">返回总首页</button></div></section>';
  });
})();

/* inline */

  // ===== APK 原生 edge-to-edge（透明全屏终极方案）：滚动容器避让 =====
  // MainActivity 注入 NATIVE_UI：初始用 dimension 兜底，insets 到位后由
  // window.__applyInsets 精确校正（含刘海/手势条）；--sb-top/--nb-bot 供 CSS 避让
  (function(){
    if (!window.NATIVE_UI) return;
    try{
      document.documentElement.classList.add('native');
      document.body.classList.add('native');
      const root = document.documentElement;
      const dpr = window.devicePixelRatio || 1;
      root.style.setProperty('--sb-top', (window.NATIVE_UI.statusBarHeight() / dpr) + 'px');
      root.style.setProperty('--nb-bot', (window.NATIVE_UI.navBarHeight() / dpr) + 'px');
    }catch(e){}
  })();
  // 原生 insets 校正推送（设备像素）
  window.__applyInsets = function(sbPx, nbPx){
    try{
      const dpr = window.devicePixelRatio || 1;
      document.documentElement.style.setProperty('--sb-top', (sbPx / dpr) + 'px');
      document.documentElement.style.setProperty('--nb-bot', (nbPx / dpr) + 'px');
    }catch(e){}
  };
  // ===== 路由切换 =====
  
  function getViews(){ return document.querySelectorAll('.view'); }
  function getSideItems(){ return document.querySelectorAll('.side-item'); }
  const menuBtn = document.getElementById('menuBtn');
  const sideOverlay = document.getElementById('sideOverlay');

  const SHELL_ROUTES = ['home','catalog-high','catalog-primary'];
  const PRIMARY_KEY_PREFIX = 'pj-c1'; // 未来小初文章键从 pj-c1 到 pj-c70，界面仍显示 C1 到 C70。
  let currentView = 'home';
  let currentSeries = 'high';
  window.__RAYSUN_ROUTE__ = currentView;
  function isShellRoute(key){ return SHELL_ROUTES.indexOf(key) !== -1; }
  function seriesForRoute(key){ return key.indexOf('pj-c') === 0 || key === 'catalog-primary' ? 'primary' : 'high'; }
  // URL路径映射：route key <-> 地址栏路径
  function routeToPath(key){
    if (key === 'home') return '/';
    if (key === 'catalog-high') return '/high';
    if (key === 'catalog-primary') return '/primary';
    if (/^c\d+$/.test(key)) return '/' + key;
    if (/^pj-c\d+$/.test(key)) return '/' + key;
    return '/';
  }
  function pathToRoute(path){
    path = path.replace(/\/+$/, '');
    if (path === '' || path === '/') return 'home';
    if (path === '/high') return 'catalog-high';
    if (path === '/primary') return 'catalog-primary';
    if (/^\/c\d+$/.test(path)) return path.substring(1);
    if (/^\/pj-c\d+$/.test(path)) return path.substring(1);
    return 'home';
  }
  function isKnownArticleRoute(key){
    const cat = window.__CATALOGS__ && window.__CATALOGS__[seriesForRoute(key)];
    return !!(cat && cat.articleKeys && cat.articleKeys.indexOf(key) !== -1);
  }
  function renderSidebar(series){
    const cat = window.__CATALOGS__ && window.__CATALOGS__[series];
    if (sideList) sideList.innerHTML = cat && cat.sidebar ? cat.sidebar : '';
  }
  function revealCatalogTitle(key){
    if (key !== 'catalog-high') return;
    const title = document.querySelector('#view-catalog-high #realTitle');
    if (title) title.classList.add('title-show');
  }
  // 侧边栏打开时锁定背景滚动（position:fixed + scrollY 补偿，WebView 全平台可靠），关闭还原
  function lockScroll(){
    const y = window.scrollY;
    const b = document.body;
    b.dataset.lockY = y;
    b.style.position = 'fixed';
    b.style.top = '-' + y + 'px';
    b.style.left = '0'; b.style.right = '0'; b.style.width = '100%';
  }
  function unlockScroll(){
    const b = document.body;
    const y = Number(b.dataset.lockY || 0);
    b.style.position = ''; b.style.top = ''; b.style.left = ''; b.style.right = ''; b.style.width = '';
    /* v70：关闭菜单时瞬间恢复滚动位置（临时禁用 html 的 smooth），
       避免继承 scroll-behavior:smooth 造成的 0.7s 平滑滚动拖拽感 */
    const h = document.documentElement;
    const prev = h.style.scrollBehavior;
    h.style.scrollBehavior = 'auto';
    window.scrollTo(0, y);
    h.style.scrollBehavior = prev;
  }
  // 侧边栏渐隐遮罩：滚动中显示上下渐变（边缘条目被柔化擦除），停稳在顶/底时淡出（条目完整可见）
  const sideList = document.getElementById('sidebar').querySelector('.side-list');
  function updateSideFade(){
    if (!sideList) return;
    const st = sideList.scrollTop;
    const max = sideList.scrollHeight - sideList.clientHeight;
    sideList.classList.toggle('fade-top', st > 2);
    sideList.classList.toggle('fade-bot', st < max - 2);
  }
  if (sideList) sideList.addEventListener('scroll', updateSideFade, {passive:true});
  async function showView(key){
    // stop all audio
    document.querySelectorAll('audio').forEach(a => { try{a.pause();}catch(e){} });
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    closeMenu();
    // 文章按需加载；总首页和两个目录都是静态壳层。
    if (!isShellRoute(key) && !articleCacheFor(key)[key]){
      try{ await loadArticle(key); }catch(e){ console.error(e); return; }
    }
    const nextSeries = seriesForRoute(key);
    if (!isShellRoute(key)){
      currentSeries = nextSeries;
      renderSidebar(currentSeries);
    }
    getViews().forEach(v => v.hidden = (v.id !== 'view-' + key));
    revealCatalogTitle(key);
    getSideItems().forEach(b => b.classList.toggle('active', b.dataset.view === key));
    currentView = key;
    window.__RAYSUN_ROUTE__ = key;
    const shell = isShellRoute(key);
    document.body.classList.toggle('route-shell', shell);
    document.body.classList.toggle('showing-home', key === 'home');
    document.body.classList.toggle('showing-cover', key === 'catalog-high' || key === 'catalog-primary');
    if (shell) closeMenu();
    window.scrollTo(0, 0);
    // reset player UI
    player.classList.remove('active','playing');
    curLabel.textContent = '';
    currentIdx = -1; chainMode = false;
    clearHL();
    // 总首页与目录无音频，隐藏播放条与菜单；文章页恢复。
    player.classList.toggle('hidden', shell);
    if (!shell) preloadNeighbors(key);
    return true;
  }
  async function routeTo(key, options){
    options = options || {};
    if (!document.getElementById('view-' + key) && isShellRoute(key)) return false;
    const ok = await showView(key);
    if (!ok) return false;
    const path = routeToPath(key);
    if (!options.replace && !options.fromPop){
      try{ history.pushState({v:key, series:seriesForRoute(key)}, '', path); }catch(e){}
    } else if (options.replace){
      try{ history.replaceState({v:key, series:seriesForRoute(key)}, '', path); }catch(e){}
    }
    return true;
  }
  window.__routeTo = routeTo;
  function syncActive(){ getSideItems().forEach(b => b.classList.toggle('active', b.dataset.view === currentView)); }
  // ===== 推拉式目录（跟手拖拽 + 半推留残影） =====
  // .wrap 是全部正文容器；menuBtn/player/tip 在 .wrap 外不随推
  const wrap = document.querySelector('.wrap');
  // 菜单打开时 wrap 被 pointer-events:none 禁用点击，但 Tab 焦点仍可进入；
  // 将 wrap 内可聚焦元素临时移出 Tab 序列，关闭菜单后还原
  function setWrapInert(disabled){
    if (!wrap) return;
    wrap.querySelectorAll('button, [tabindex]').forEach(el => {
      if (disabled){
        if (el.dataset.wrapTab === undefined){
          el.dataset.wrapTab = el.getAttribute('tabindex') || '';
          el.setAttribute('tabindex', '-1');
        }
      } else {
        if (el.dataset.wrapTab !== undefined){
          if (el.dataset.wrapTab === '') el.removeAttribute('tabindex');
          else el.setAttribute('tabindex', el.dataset.wrapTab);
          delete el.dataset.wrapTab;
        }
      }
    });
  }
  // 推拉量：平板横屏 = wrap 恰好推到目录右缘（目录贴左、文章铺满剩余宽度，不漂中间、无大片留白）；
  // 手机 = 全推 92%（留 48px 残影提示，文章几乎全部推出屏幕）
  function maxPush(){
    if (window.innerWidth >= 1100){
      return Math.max(0, Math.round(sidebarW - wrapL0));
    }
    return Math.max(0, Math.round(sidebarW - wrapL0));
  }
  let wrapL0 = 0;
  function measureWrap(){ wrapL0 = wrap.getBoundingClientRect().left; }
  // 侧边栏宽度由 JS 计算并内联设置（不依赖 CSS min()/calc() 嵌套——真机旧 WebView 不支持时
  // width 整条失效回退基础值 → 列表右缘与文章左缘错位 = "滑动漂移"的真机根因）
  const sidebarEl = document.getElementById('sidebar');
  let sidebarW = 0;
  function measureSide(){
    sidebarW = window.innerWidth >= 1100
      ? Math.round(Math.min(window.innerWidth * 0.44, 540))
      : Math.round(Math.min(window.innerWidth * 0.76, 320));
    sidebarEl.style.width = sidebarW + 'px';
    if (document.body.classList.contains('menu-open')){
      // 覆盖式：内容不动，仅保持侧边栏滑入位与遮罩
      sidebarEl.style.transform = 'translateX(0)';
      document.getElementById('sideOverlay').style.opacity = '1';
      updateSideFadeW();
    }
  }
  // 残影遮罩：覆盖式下内容不动、无推拉残影，恒置 0 宽
  const sideFade = document.getElementById('sideFade');
  function updateSideFadeW(){
    if (!sideFade) return;
    sideFade.style.width = '0px';
  }
  measureWrap(); measureSide();
  window.addEventListener('resize', () => { measureWrap(); measureSide(); });
  function openMenu(){
    syncActive(); lockScroll();
    document.body.classList.add('menu-open');
    setWrapInert(true);
    // 覆盖式目录：内容(wrap)完全不动，侧边栏浮层滑入 + 半透明遮罩淡入（豆包式丝滑）
    sidebarEl.style.transition = '';   // 清除拖拽残留的 transition:none，松手归位走 CSS 0.35s 动画
    sidebarEl.style.transform = 'translateX(0)';
    document.getElementById('sideOverlay').style.opacity = '1';
    updateSideFadeW();
    updateSideFade();
  }
  function closeMenu(){
    if (document.body.classList.contains('menu-open')) unlockScroll();
    document.body.classList.remove('menu-open');
    setWrapInert(false);
    // 覆盖式：内容不动，仅侧边栏滑回 + 遮罩淡出
    sidebarEl.style.transition = '';   // 清除拖拽残留，松手归位走 CSS 0.35s 动画
    sidebarEl.style.transform = '';
    document.getElementById('sideOverlay').style.opacity = '';
    if (sideFade) sideFade.style.opacity = '';
  }
  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (document.body.classList.contains('menu-open')) closeMenu();
    else openMenu();
  });
  sideOverlay.addEventListener('click', closeMenu);
  // 跟手拖拽：右滑推文章出目录、左滑拉回；
  // 垂直滚动（dy 主导）、目录内滚动（touchstart 落在 #sidebar）、长按气泡不参与；
  // 拖拽中 .wrap 实时跟随手指，松手超过 40% 开、否则弹回
  const drag = { on:false, sx:0, sy:0, st:0, horiz:false };
  function isArticleView(){
    const cur = document.querySelector('section.view:not([hidden])');
    if (!cur) return false;
    return /^view-(pj-c|c)\d+$/.test(cur.id);
  }
  document.addEventListener('touchstart', (e) => {
    if (e.target.closest && e.target.closest('.hero-mascot')) { drag.on = false; return; }
    if (document.querySelector('#bubble.show')) { drag.on = false; return; }
    // 只有在文章界面才允许滑动打开侧边目录栏
    if (!isArticleView() && !document.body.classList.contains('menu-open')) { drag.on = false; return; }
    const t = e.touches[0];
    drag.on = true; drag.sx = t.clientX; drag.sy = t.clientY;
    // 覆盖式：起始打开量 = 当前菜单态全量/零（内容不动，拖的是侧边栏浮层）
    drag.st = document.body.classList.contains('menu-open') ? maxPush() : 0;
    drag.horiz = false;
  }, {passive:true});
  document.addEventListener('touchmove', (e) => {
    if (!drag.on) return;
    const menuOpen = document.body.classList.contains('menu-open');
    const t = e.touches[0];
    const dx = t.clientX - drag.sx, dy = Math.abs(t.clientY - drag.sy);
    if (!drag.horiz){
      if (Math.abs(dx) > 8 && Math.abs(dx) > dy * 1.2) drag.horiz = true;
      else if (dy > 8){ drag.on = false; return; }
      else return;
    }
    // 关闭态只能右滑开、打开态只能左滑关
    if (!menuOpen && dx < 0) return;
    if (menuOpen && dx > 0) return;
    e.preventDefault();
    const m = maxPush();
    const nt = Math.max(0, Math.min(m, drag.st + dx));
    const ratio = m > 0 ? nt / m : 0;
    drag.nt = nt;
    // 覆盖式：内容(wrap)不动，侧边栏按比例滑入/滑出，遮罩同步淡入/淡出
    sidebarEl.style.transition = 'none';
    sidebarEl.style.transform = 'translateX(' + ((ratio - 1) * 100).toFixed(2) + '%)';
    document.getElementById('sideOverlay').style.opacity = ratio.toFixed(3);
  }, {passive:false});
  document.addEventListener('touchend', () => {
    if (!drag.on) return;
    drag.on = false;
    if (!drag.horiz) return;
    const m = maxPush();
    const nt = drag.nt || 0;
    // 滞回：原打开态左滑过 30% 行程即关（目录内轻滑可关）；原关闭态右滑过 40% 才开（打开需更明确意图）
    if (drag.st > m * 0.5){ if (nt < m * 0.7) closeMenu(); else openMenu(); }
    else { if (nt > m * 0.4) openMenu(); else closeMenu(); }
    if (!document.body.classList.contains('menu-open')) wrap.style.willChange = '';
  });
  // 点侧边栏外任意空白处收起
  document.addEventListener('click', (e) => {
    if (!document.body.classList.contains('menu-open')) return;
    if (e.target.closest('#sidebar')) return;
    if (e.target.closest('#menuBtn')) return;
    closeMenu();
  });
  // 侧栏文章列表会随学段重绘，因此使用事件委托。
  sidebarEl.addEventListener('click', (e) => {
    const item = e.target.closest && e.target.closest('.side-item[data-view]');
    if (item && sidebarEl.contains(item)) routeTo(item.dataset.view);
  });
  document.addEventListener('click', (e) => {
    const routeButton = e.target.closest && e.target.closest('[data-route]');
    if (!routeButton) return;
    const route = routeButton.dataset.route;
    if (!route) return;
    e.preventDefault();
    if (routeButton.hasAttribute('data-retry-primary')) location.reload();
    else routeTo(route, {replace:routeButton.dataset.routeMode === 'replace'});
  });
  function getCatalogView(series){
    return document.getElementById(series === 'primary' ? 'view-catalog-primary' : 'view-catalog-high');
  }
  // 修复：目录视图由 catalog 异步注入，原实现在视图创建前绑定 click → handler 从未绑定 → 卡片全部点不开。
  // 改为 document 级事件委托，与视图创建时机解耦。
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.cover-card[data-view]');
    if (!b) return;
    const coverView = b.closest('#view-catalog-high, #view-catalog-primary');
    if (!coverView) return;
    const entry = window.__coverCardEntry;
    if (typeof entry === 'function' && entry(b, e) === true) return;
    routeTo(b.dataset.view);
  });

  // 返回键、双击空白与左滑均逐级返回：文章 → 本学段目录 → 总首页。
  function fallbackParentRoute(){
    if (currentView === 'home') return null;
    if (currentView === 'catalog-high' || currentView === 'catalog-primary') return 'home';
    return currentSeries === 'primary' ? 'catalog-primary' : 'catalog-high';
  }
  function goBackRoute(){
    const parent = fallbackParentRoute();
    if (!parent) return;
    routeTo(parent, {replace:true});
  }
  window.addEventListener('popstate', (e) => {
    const target = e.state && e.state.v ? e.state.v : fallbackParentRoute() || 'home';
    routeTo(target, {fromPop:true});
  });
  document.addEventListener('dblclick', (e) => {
    if (currentView === 'home') return;
    if (e.target.closest && e.target.closest('.seg, .seg-cn, .kw, .hero-mascot, button, a, .player, #tip, #bubble, .num')) return;
    e.preventDefault();
    goBackRoute();
  });
  let routeSwipe = null;
  document.addEventListener('touchstart', (e) => {
    if (currentView === 'home' || document.body.classList.contains('menu-open')) return;
    if (e.target.closest && e.target.closest('.hero-mascot')) return;
    const t = e.changedTouches[0]; routeSwipe = {x:t.clientX,y:t.clientY,id:t.identifier};
  }, {passive:true});
  document.addEventListener('touchend', (e) => {
    if (!routeSwipe) return;
    const t = e.changedTouches[0];
    if (t.identifier !== routeSwipe.id) return;
    const dx = t.clientX - routeSwipe.x, dy = t.clientY - routeSwipe.y;
    routeSwipe = null;
    if (dx < -70 && Math.abs(dx) > Math.abs(dy)) goBackRoute();
  }, {passive:true});

  // ===== 阅读进度不再持久化到 localStorage：恢复只靠地址栏 URL，文章从顶部开始 =====

  // ===== READ → Raysun Reading Practice 启动动画（1.8s）=====
  function playBoot(show){
    const splash = document.getElementById('bootSplash');
    const realTitle = document.getElementById('homeTitle') || document.getElementById('realTitle');
    if (!show){
      if (realTitle) realTitle.classList.add('title-show');
      if (splash && splash.parentNode) splash.parentNode.removeChild(splash);
      return;
    }
    const RM = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (RM){
      if (realTitle) realTitle.classList.add('title-show');
      if (splash.parentNode) splash.parentNode.removeChild(splash); // RM 用户直接移除，不闪不播
      return;
    }
    splash.classList.add('show'); // 决定播放才显示（防闪：未播时 splash 默认 opacity:0）
    let done = false, phase2Done = false, phase3Done = false, flipDone = false;
    const t0 = performance.now();

    function applyFlip(){
      const voc = document.getElementById('bootVoc');
      const full = document.getElementById('bootFull');
      if (!realTitle || !voc || !full) return;
      const targetVoc = realTitle.querySelector('.t-voc');
      const targetRead = realTitle.querySelector('.t-read');
      if (!targetVoc || !targetRead) return;
      function flip(el, target){
        if (!el || !target || !el.isConnected || !target.isConnected) return;
        const a = el.getBoundingClientRect();
        const b = target.getBoundingClientRect();
        if (!a.width || !b.width) return;
        const dx = b.left + b.width/2 - (a.left + a.width/2);
        const dy = b.top + b.height/2 - (a.top + a.height/2);
        el.style.transformOrigin = 'center center';
        el.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(' + (b.width/a.width) + ',' + (b.height/a.height) + ')';
      }
      flip(voc, targetVoc);
      flip(full, targetRead);
    }
    function finish(){
      if (done) return; done = true;
      if (realTitle) realTitle.classList.add('title-show');
      splash.classList.add('hide');
      setTimeout(function(){ if (splash.parentNode) splash.parentNode.removeChild(splash); }, 380);
    }
    splash.addEventListener('click', finish);
    function step(now){
      const el = now - t0;
      if (!phase2Done && el >= 280){
        phase2Done = true;
        splash.classList.add('phase2');
        requestAnimationFrame(function(){
          requestAnimationFrame(function(){
            const voc = document.getElementById('bootVoc');
            if (voc) voc.classList.add('in');
          });
        });
      }
      if (!phase3Done && el >= 520){
        phase3Done = true;
        splash.classList.add('phase3');
        const voc = document.getElementById('bootVoc');
        const full = document.getElementById('bootFull');
        const tfs = realTitle.querySelector('.t-voc');
        const trs = realTitle.querySelector('.t-read');
        if (voc && tfs) voc.style.fontSize = getComputedStyle(tfs).fontSize;
        if (full && trs) full.style.fontSize = getComputedStyle(trs).fontSize;
        requestAnimationFrame(function(){
          requestAnimationFrame(function(){
            const f = document.getElementById('bootFull');
            if (f) f.classList.add('in');
          });
        });
      }
      if (!flipDone && el >= 800){
        flipDone = true;
        applyFlip();
      }
      if (!done && el >= 1020){
        finish();
        return;
      }
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  // ===== 启动恢复：切后台被系统回收/重载后，自动回到上次文章与位置 =====
  // 注意：必须在脚本最末尾（player/currentIdx 等全部初始化后）调用，否则 TDZ 报错
  function restoreProgress(){
    // 进度恢复已改为只靠 URL：清理旧版本写入的 lastView / scrollPos 数据
    try{ localStorage.removeItem('lastView'); localStorage.removeItem('scrollPos'); }catch(e){}
    let isCold = false;
    try{ isCold = window.APP_BOOT && window.APP_BOOT.isCold(); }catch(e){}
    let showBoot = false;
    if (isCold){
      // 用户主动划掉后台后的冷启动：回到初始封面，并播放 READ 启动动画
      showBoot = true;
    } else {
      // warm（系统回收重建）：不播动画，快速回文章
      showBoot = false;
    }
    if (!window.APP_BOOT){
      // 网页版：一次会话只播一次（sessionStorage 不跨会话，刷新会再播）
      try{
        if (!sessionStorage.getItem('bootSeen')){ sessionStorage.setItem('bootSeen','1'); showBoot = true; }
      }catch(e){}
    }
    playBoot(showBoot);
    // 总首页无音频：初始停留时隐藏播放条。
    player.classList.toggle('hidden', currentView === 'home');
    // 网页在线版：根据地址栏 URL 确定初始页面（直接访问 /c1、/high 等可直达对应文章）
    if (window.__WEB_ONLINE__){
      let rotateRoute = null;
      try{ rotateRoute = sessionStorage.getItem('pendingRotateRoute'); sessionStorage.removeItem('pendingRotateRoute'); }catch(e){}
      if (rotateRoute && (isShellRoute(rotateRoute) || isKnownArticleRoute(rotateRoute))){
        routeTo(rotateRoute, {replace:true});
      } else {
        // 只根据地址栏路径确定初始页面（支持直接访问 /c1、/high 等）；无效路径回封面
        const pathRoute = pathToRoute(location.pathname);
        if (pathRoute !== 'home' && (isShellRoute(pathRoute) || isKnownArticleRoute(pathRoute))){
          routeTo(pathRoute, {replace:true});
        } else {
          routeTo('home', {replace:true});
        }
      }
      document.documentElement.style.visibility = '';
      return;
    }
    if (isCold){
      document.documentElement.style.visibility = '';
      return;
    }
    // 只根据地址栏路径确定初始页面
    const pathRoute = pathToRoute(location.pathname);
    if (pathRoute !== 'home' && document.getElementById('view-' + pathRoute)){
      routeTo(pathRoute, {replace:true});
    }
    // 恢复完成，解除防闪烁隐藏
    document.documentElement.style.visibility = '';
  }

  // 网页在线版：切出切回保持当前文章位置，不再强制回首页

  // ===== 音频播放 =====
  const allAudios = {};
  document.querySelectorAll('audio').forEach(a => { allAudios[a.id] = a; });

  // ===== 文章按需加载（最终架构） =====
  const articleCacheBySeries = {high:{}, primary:{}};
  function articleCacheFor(key){ return articleCacheBySeries[seriesForRoute(key)]; }
  const articleKeysBySeries = {
    high:(window.__CATALOGS__ && window.__CATALOGS__.high && window.__CATALOGS__.high.articleKeys) || [],
    primary:(window.__CATALOGS__ && window.__CATALOGS__.primary && window.__CATALOGS__.primary.articleKeys) || []
  };
  async function loadArticle(key){
    const cache = articleCacheFor(key);
    if (cache[key]) return cache[key];
    const res = await fetch(withContentRevision(window.__CONTENT_BASE__ + 'articles/' + key + '.json'), {cache:'no-store'});
    if (!res.ok) throw new Error('文章加载失败: ' + key + ' (' + res.status + ')');
    const data = await res.json();
    cache[key] = data;
    const wrap = document.querySelector('.wrap');
    if (wrap && data.sectionHtml) wrap.insertAdjacentHTML('beforeend', data.sectionHtml);
    if (typeof pairArticle === 'function'){ var _sec = document.getElementById('view-' + key); if (_sec) pairArticle(_sec); }
    if (data.audioHtml){
      let root = document.getElementById('__audioRoot');
      if (!root){ root = document.createElement('div'); root.id = '__audioRoot'; document.body.appendChild(root); }
      let audioMarkup = data.audioHtml;
      if (location.hostname === 'localhost' || location.hostname === '127.0.0.1'){
        audioMarkup = audioMarkup.replaceAll(
          'https://raysun-audio-1339311273.cos.ap-beijing.myqcloud.com/segments/',
          '../build/cos-upload/segments/'
        );
      }
      root.insertAdjacentHTML('beforeend', audioMarkup);
    }
    registerArticle(key);
    return data;
  }
  function registerArticle(key){
    const sec = document.getElementById('view-' + key);
    if (!sec) return;
    // 更新 allAudios
    document.querySelectorAll('#__audioRoot audio').forEach(a => { allAudios[a.id] = a; });
    // 构建 segMeta / sentSegsByView
    if (!sentSegsByView[key]){
      sentSegsByView[key] = [];
      sec.querySelectorAll('article.en .para, .dual > .para.en').forEach((para, sentIdx) => {
        const sels = para.querySelectorAll('.seg');
        const idxs = [];
        sels.forEach((s, i) => {
          const aid = s.dataset.audio;
          idxs.push(aid);
          segMeta[aid] = {view: key, sentIdx, segInSent: i, segCount: sels.length};
        });
        sentSegsByView[key].push(idxs);
      });
    }
    // 绑定 .seg 点击
    sec.querySelectorAll('.seg').forEach(el => {
      if (el._bound) return; el._bound = true;
      el.addEventListener('click', (e) => {
        if (e.target.classList.contains('kw')) return;
        playSeg(el.dataset.audio, false);
      });
    });
    // 中文短句点击：不再播放音频，事件冒泡到段落级处理模糊/揭示切换
    sec.querySelectorAll('.seg-cn').forEach(el => {
      if (el._bound) return; el._bound = true;
    });
    // 绑定 .num 点击（连读整句）
    sec.querySelectorAll('article.en .num, .dual > .para.en .num').forEach((el, i) => {
      if (el._bound) return; el._bound = true;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (sentSegsByView[key] && sentSegsByView[key][i] && sentSegsByView[key][i].length > 0){
          playSeg(sentSegsByView[key][i][0], true);
        }
      });
    });
    // 绑定 .kw 点击（释义抽屉）
    sec.querySelectorAll('.kw').forEach(el => {
      if (el._bound) return; el._bound = true;
      el.addEventListener('click', (e) => {
        e.stopPropagation(); e.preventDefault();
        currentWord = el.dataset.w || '';
        tipW.textContent = currentWord;
        tipPh.textContent = el.dataset.ph || '';
        const m = el.dataset.m || '';
        const posMatch = m.match(/^(n\.|v\.|vt\.|vi\.|adj\.|adv\.|prep\.|conj\.|pron\.|art\.|num\.|int\.)/);
        tipPos.textContent = posMatch ? posMatch[1] : '';
        tipDef.textContent = m;
        overlay.classList.add('show'); tip.classList.add('show');
        player.classList.add('hidden');
        if (typeof hideBubble === 'function') hideBubble();
        document.addEventListener('touchmove', tipLockScroll, {passive:false});
        playCurrentWord();
      });
      });
    // 键盘无障碍
    sec.querySelectorAll('.seg, .seg-cn, .kw, .num').forEach(enableKeyboard);
    if (typeof window.__initCnBlur === 'function') window.__initCnBlur(sec);
  }
  function preloadNeighbors(key){
    const keys = articleKeysBySeries[seriesForRoute(key)] || [];
    const idx = keys.indexOf(key);
    if (idx < 0) return;
    const neighbors = [];
    if (idx > 0) neighbors.push(keys[idx-1]);
    if (idx < keys.length-1) neighbors.push(keys[idx+1]);
    neighbors.forEach(function(k){
      if (!articleCacheFor(k)[k]){
        setTimeout(function(){ loadArticle(k).catch(function(){}); }, 3000);
      }
    });
  }

  const segs = document.querySelectorAll('.seg');
  const segCns = document.querySelectorAll('.seg-cn');
  const nums = document.querySelectorAll('article.en .num, .dual > .para.en .num');
  const player = document.getElementById('player');
  const playBtn = document.getElementById('playBtn');
  const curLabel = document.getElementById('curLabel');
  const tip = document.getElementById('tip');

  // 播放条强制定位：真机旧 WebView 对 bottom:max()/env() 解析失败会致整条 bottom 声明失效，
  // fixed 元素停回文档流、插到正文中间（"第7段"提示框遮挡正文，用户真机实测）。
  // JS 内联样式不经过 CSS 解析器的 max()/env() 分支，直接固定到底部。
  function fixPlayer(){
    if (!player) return;
    player.style.position = 'fixed';
    player.style.left = '50%';
    player.style.transform = 'translateX(-50%)';
    const nb = (getComputedStyle(document.body).getPropertyValue('--nb-bot') || '').trim() || '0px';
    player.style.bottom = '16px';
    player.style.bottom = 'calc(16px + ' + nb + ')';
    player.style.margin = '0';
    player.style.zIndex = '80';
  }
  fixPlayer();
  window.addEventListener('resize', fixPlayer);

  const segMeta = {};
  const sentSegsByView = {}; // viewKey -> array of arrays of seg ids
  document.querySelectorAll('section.view').forEach(sec => {
    const vk = sec.id.replace('view-','');
    if (isShellRoute(vk)) return;
    sentSegsByView[vk] = [];
    sec.querySelectorAll('article.en .para, .dual > .para.en').forEach((para, sentIdx) => {
      const sels = para.querySelectorAll('.seg');
      const idxs = [];
      sels.forEach((s, i) => {
        const aid = s.dataset.audio;
        idxs.push(aid);
        segMeta[aid] = {view: vk, sentIdx, segInSent: i, segCount: sels.length};
      });
      sentSegsByView[vk].push(idxs);
    });
  });

  let currentIdx = null; // string id like "c3-a0"
  let chainMode = false;

  function stopAll(){ Object.values(allAudios).forEach(p => { try{p.pause();}catch(e){} }); }
  function clearHL(){
    document.querySelectorAll('.seg').forEach(s => s.classList.remove('playing'));
    document.querySelectorAll('.seg-cn').forEach(s => s.classList.remove('playing'));
    document.querySelectorAll('.num').forEach(n => n.classList.remove('chaining'));
  }
  function setHL(aid, on){
    document.querySelectorAll('.seg').forEach(s => { if (s.dataset.audio === aid) s.classList.toggle('playing', on); });
    document.querySelectorAll('.seg-cn').forEach(s => {
      if (s.dataset.audioCn !== aid) return;
      // 中文已模糊时不高亮，避免高亮和粒子模糊冲突
      const para = s.closest('.para.cn, .dual > .para.cn, .para-pair article.cn .para');
      if (para && para.querySelector('spoiler-span')) return;
      s.classList.toggle('playing', on);
    });
  }
  function audioById(aid){ return allAudios[aid]; }

  function playAudio(p){
    try{ p.currentTime = 0; }catch(e){}
    const pr = p.play();
    if (pr && pr.catch){
      pr.catch(() => {
        p.addEventListener('canplay', () => { try{p.play();}catch(e){} }, {once:true});
      });
    }
  }

  function updatePlayBtn(){
    if (currentIdx === null || currentIdx === -1){ player.classList.remove('active','playing'); return; }
    const p = audioById(currentIdx);
    if (!p){ player.classList.remove('active','playing'); return; }
    player.classList.add('active');
    player.classList.toggle('playing', !p.paused);
  }

  function playSeg(aid, chain){
    chain = !!chain;
    stopAll();
    currentIdx = aid;
    chainMode = chain;
    clearHL();
    setHL(aid, true);
    /* 大头贴句子字幕：显示被点击句子的英文原文；音频播完由 ended 隐藏 */
    (function(){
      const segEl = document.querySelector('.seg[data-audio="' + aid + '"]');
      const bub = document.querySelector('#heroMascot .mascot-bubble');
      if (!segEl || !bub) return;
      if (bub) bub.textContent = segEl.textContent;
      bub._isMascotMsg = false;
      if (bub) bub.classList.add('show');
      if (window.__fitMascotBubble) window.__fitMascotBubble();
    })();
    const meta = segMeta[aid];
    if (chain){
      const vSec = document.getElementById('view-' + meta.view);
      let numEl = null;
      if (vSec && vSec.querySelector('.para-pair')){
        numEl = vSec.querySelector('.para-pair:nth-child(' + (meta.sentIdx+1) + ') .num');
      } else if (vSec){
        const ps = vSec.querySelectorAll('article.en > .para, .dual > .para.en');
        if (ps[meta.sentIdx]) numEl = ps[meta.sentIdx].querySelector('.num');
      }
      if (numEl) numEl.classList.add('chaining');
      curLabel.textContent = '第 ' + (meta.sentIdx+1) + ' 句连读';
    } else {
      curLabel.textContent = '第 ' + (meta.sentIdx+1) + ' 段';
    }
    playAudio(audioById(aid));
    updatePlayBtn();
  }

  // 事件委托：audio 的 play/pause/ended 不冒泡，统一用 document 捕获阶段处理，
  // 避免 668 个节点各绑 3 个监听器（2000+ 监听）的开销。
  function handleAudioEvt(evt, e){
    const p = e.target;
    if (!p || p.tagName !== 'AUDIO') return;
    const aid = p.id;
    if (evt === 'ended'){
      if (currentIdx !== aid) return;
      if (chainMode){
        const meta = segMeta[aid];
        const next = meta.segInSent + 1;
        if (next < meta.segCount){
          playSeg(sentSegsByView[meta.view][meta.sentIdx][next], true);
          return;
        }
      }
      chainMode = false; clearHL(); curLabel.textContent = '已播完';
      currentIdx = null; updatePlayBtn();
      /* 大头贴句子字幕：音频播完气泡消失（mascot 自己的消息不受影响） */
      (function(){
        const bub = document.querySelector('#heroMascot .mascot-bubble');
        if (bub && !bub._isMascotMsg) if (bub) bub.classList.remove('show');
      })();
    } else {
      updatePlayBtn();
    }
  }
  ['play','pause','ended'].forEach(evt => {
    document.addEventListener(evt, function(e){ handleAudioEvt(evt, e); }, true);
  });

  // ===== 键盘/读屏无障碍：交互 span 支持 Tab 聚焦与 Enter/Space 触发（等价于点击） =====
  function enableKeyboard(el){
    if (el.hasAttribute('tabindex')) return;
    el.setAttribute('tabindex', '0');
    el.setAttribute('role', 'button');
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' '){
        e.preventDefault();
        el.click();
      }
    });
  }
  document.querySelectorAll('.seg, .seg-cn, .kw, .num').forEach(enableKeyboard);

  segs.forEach(el => {
    el.addEventListener('click', (e) => {
      if (e.target.classList.contains('kw')) return;
      playSeg(el.dataset.audio, false);
    });
  });

  // num click: chain play whole sentence within current view
  document.querySelectorAll('section.view').forEach(sec => {
    const vk = sec.id.replace('view-','');
    if (isShellRoute(vk)) return;
    sec.querySelectorAll('article.en .num, .dual > .para.en .num').forEach((el, i) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (sentSegsByView[vk] && sentSegsByView[vk][i] && sentSegsByView[vk][i].length > 0){
          playSeg(sentSegsByView[vk][i][0], true);
        }
      });
    });
  });

  // ===== 释义抽屉 =====
  const overlay = document.getElementById('overlay');
  const tipW = tip.querySelector('.w');
  const tipPh = tip.querySelector('.ph');
  const tipPos = tip.querySelector('.pos');
  const tipDef = tip.querySelector('.def');
  const speakBtn = document.getElementById('speakBtn');
  const genderBtn = document.getElementById('genderBtn');
  let currentWord = '';
  let enVoice = null;
  const NATIVE_WORDS = window.__NATIVE_WORDS__ === true;
  let wordGender = (() => { try { return localStorage.getItem('wordGender') || 'f'; } catch(e){ return 'f'; } })();
  function applyGender(){
    genderBtn.classList.toggle('f', wordGender === 'f');
    genderBtn.title = wordGender === 'f' ? '女声' : '男声';
  }
  applyGender();
  genderBtn.addEventListener('click', (e) => {
    e.stopPropagation(); e.preventDefault();
    wordGender = wordGender === 'f' ? 'm' : 'f';
    try { localStorage.setItem('wordGender', wordGender); } catch(err){}
    applyGender();
  });

  function pickVoice(){
    if (!window.speechSynthesis) return;
    const vs = window.speechSynthesis.getVoices();
    enVoice = vs.find(v => v.lang === 'en-US') || vs.find(v => v.lang && v.lang.startsWith('en')) || null;
  }
  pickVoice();
  if (window.speechSynthesis) window.speechSynthesis.onvoiceschanged = pickVoice;

  function ttsFallback(){
    if (!currentWord || !window.speechSynthesis){ speakBtn.classList.remove('speaking'); return; }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(currentWord);
    u.lang = 'en-US'; u.rate = 0.85;
    if (enVoice) u.voice = enVoice;
    u.onend = () => speakBtn.classList.remove('speaking');
    u.onerror = () => speakBtn.classList.remove('speaking');
    speakBtn.classList.add('speaking');
    window.speechSynthesis.speak(u);
  }

  let wordAudio = null;
  function playCurrentWord(){
    if (!currentWord) return;
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    if (wordAudio){ try{ wordAudio.pause(); }catch(e){} wordAudio = null; }
    if (NATIVE_WORDS){
      // 播放打包进 APK / R2 的神经网络音色 mp3（在线版由 __WORD_BASE__ 指到 R2）
      const src = (window.__WORD_BASE__ || '') + 'words/' + wordGender + '/' + encodeURIComponent(currentWord.toLowerCase()) + '.mp3';
      const p = new Audio(src);
      wordAudio = p;
      p.onended = () => { speakBtn.classList.remove('speaking'); wordAudio = null; };
      p.onerror = () => { speakBtn.classList.remove('speaking'); wordAudio = null; ttsFallback(); };
      speakBtn.classList.add('speaking');
      const pr = p.play();
      if (pr && pr.catch) pr.catch(() => { speakBtn.classList.remove('speaking'); wordAudio = null; ttsFallback(); });
    } else {
      ttsFallback();
    }
  }
  function stopWordAudio(){
    if (wordAudio){ try{ wordAudio.pause(); }catch(e){} wordAudio = null; }
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    speakBtn.classList.remove('speaking');
  }
  function speakWord(){
    if (!currentWord) return;
    if (speakBtn.classList.contains('speaking')){ stopWordAudio(); return; }
    playCurrentWord();
  }
  speakBtn.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); speakWord(); });

  // 抽屉打开期间锁定文章滚动：触摸遮罩/文章区不滚，抽屉内部除外（释义长时仍可滑）
  function tipLockScroll(e){
    if (tip.classList.contains('show') && !(e.target && e.target.closest && e.target.closest('#tip'))) e.preventDefault();
  }
  function closeTip(){
    tip.classList.remove('show'); overlay.classList.remove('show');
    stopWordAudio();
    player.classList.toggle('hidden', isShellRoute(currentView)); // 只在文章页恢复播放条
    document.removeEventListener('touchmove', tipLockScroll, {passive:false});
  }
  overlay.addEventListener('click', closeTip);
  document.addEventListener('click', (e) => {
    if (tip.classList.contains('show') && !tip.contains(e.target)) closeTip();
  });

  document.querySelectorAll('.kw').forEach(el => {
    el.addEventListener('click', (e) => {
      e.stopPropagation(); e.preventDefault();
      currentWord = el.dataset.w || '';
      tipW.textContent = currentWord;
      tipPh.textContent = el.dataset.ph || '';
      const m = el.dataset.m || '';
      const posMatch = m.match(/^(n\.|v\.|vt\.|vi\.|adj\.|adv\.|prep\.|conj\.|pron\.|art\.|num\.|int\.)/);
      tipPos.textContent = posMatch ? posMatch[1] : '';
      tipDef.textContent = m;
      overlay.classList.add('show'); tip.classList.add('show');
      player.classList.add('hidden');   // 抽屉打开时播放条不悬浮
      hideBubble();                     // 长按气泡同时关闭，避免残留悬浮
      document.addEventListener('touchmove', tipLockScroll, {passive:false}); // 锁定文章滚动
      // 触发逻辑：点击重点词直接发音 + 弹抽屉
      playCurrentWord();
    });
  });

  playBtn.addEventListener('click', () => {
    // find first seg in current visible view
    const visibleSec = document.querySelector('section.view:not([hidden])');
    if (!visibleSec || !currentIdx){
      // play first seg in visible view
      const firstSeg = visibleSec && visibleSec.querySelector('.seg');
      if (firstSeg) playSeg(firstSeg.dataset.audio, false);
      return;
    }
    const p = audioById(currentIdx);
    if (!p) return;
    if (p.paused) p.play(); else p.pause();
  });

  // ===== 长按任意单词 → 气泡发音 =====
  const bubble = document.getElementById('bubble');
  let pressTimer = null, pressStart = {x:0, y:0}, longPressMoved = false, suppressClick = false;
  let bubbleAudio = null;
  let bubbleAutoCloseTimer = null;

  function scheduleBubbleAutoClose(){
    clearTimeout(bubbleAutoCloseTimer);
    bubbleAutoCloseTimer = setTimeout(() => { hideBubble(); }, 1000);
  }

  function hideBubble(){
    clearTimeout(bubbleAutoCloseTimer);
    bubble.classList.remove('show');
    if (bubbleAudio){ try{ bubbleAudio.pause(); }catch(e){} bubbleAudio = null; }
    if (window.speechSynthesis){ try{ window.speechSynthesis.cancel(); }catch(e){} }
  }

  function wordAtPoint(x, y){
    // 生词必须优先读取 data-w 原形。否则点在 attempted / galleries 等变形词上时，
    // caret API 会先返回正文形态并请求不存在的同名 MP3。
    const directKw = document.elementFromPoint(x, y) && document.elementFromPoint(x, y).closest
      ? document.elementFromPoint(x, y).closest('.kw') : null;
    if (directKw && directKw.dataset.w){
      return { word: directKw.dataset.w.toLowerCase(), isVocabulary: true };
    }
    // 1) caret API（桌面 / Android WebView 有效；iOS 在 user-select:none 下失效 → 走 2））
    let range = null;
    if (document.caretPositionFromPoint){
      const pos = document.caretPositionFromPoint(x, y);
      if (pos && pos.offsetNode){ range = document.createRange(); range.setStart(pos.offsetNode, pos.offset); range.collapse(true); }
    } else if (document.caretRangeFromPoint){
      range = document.caretRangeFromPoint(x, y);
    }
    if (range && range.startContainer){
      const node = range.startContainer;
      if (node.nodeType === 3){
        const text = node.textContent || '';
        const off = range.startOffset;
        const before = text.slice(0, off).match(/[A-Za-z]+(?:['’-][A-Za-z]+)*$/);
        const after  = text.slice(off).match(/^[A-Za-z]+(?:['’-][A-Za-z]+)*/);
        const start = before ? off - before[0].length : off;
        const end = after ? off + after[0].length : off;
        const word = text.slice(start, end).toLowerCase();
        if (word && /[a-z]/.test(word)) return { word, isVocabulary: false };
      }
    }
    // 2) 几何兜底（iOS 主路径，不动 user-select → 系统选中菜单不出现）：
    //    命中 .kw 直接取重点词；命中 .seg 按字符几何定位所在文本节点 → 估算 offset → 提取单词
    const el = document.elementFromPoint(x, y);
    if (!el || !el.closest) return null;
    const kw = el.closest('.kw');
    if (kw && kw.dataset.w) return { word: kw.dataset.w.toLowerCase(), isVocabulary: true };
    const seg = el.closest('.seg');
    if (!seg) return null;
    let hit = null, hitDist = Infinity;
    const walker = document.createTreeWalker(seg, NodeFilter.SHOW_TEXT);
    let node;
    while (node = walker.nextNode()){
      const text = node.textContent || '';
      if (!text) continue;
      const r = document.createRange(); r.selectNodeContents(node);
      const rects = r.getClientRects();
      for (let i = 0; i < rects.length; i++){
        const rc = rects[i];
        const cx = Math.max(rc.left, Math.min(x, rc.right));
        const cy = Math.max(rc.top, Math.min(y, rc.bottom));
        const d = (x - cx) * (x - cx) + (y - cy) * (y - cy);
        if (d < hitDist){ hitDist = d; hit = { node, rect: rc }; }
      }
    }
    if (!hit) return null;
    const text = hit.node.textContent || '';
    const rect = hit.rect;
    const avg = (rect.width || 10) / Math.max(text.length, 1);   // 平均字符宽
    let off = Math.round((x - rect.left) / avg);
    off = Math.max(0, Math.min(off, text.length));
    const before = text.slice(0, off).match(/[A-Za-z]+(?:['’-][A-Za-z]+)*$/);
    const after  = text.slice(off).match(/^[A-Za-z]+(?:['’-][A-Za-z]+)*/);
    const start = before ? off - before[0].length : off;
    const end = after ? off + after[0].length : off;
    const word = text.slice(start, end).toLowerCase();
    return (word && /[a-z]/.test(word)) ? { word, isVocabulary: false } : null;
  }

  const LP_AUDIO_KEYS = Object.create(null);
  fetch('content/words_index.json', {cache:'no-store'})
    .then(response => response.ok ? response.json() : Promise.reject(new Error('word index unavailable')))
    .then(data => {
      (data && Array.isArray(data.words) ? data.words : []).forEach(word => {
        LP_AUDIO_KEYS[String(word).toLowerCase()] = 1;
      });
    })
    .catch(() => {});

  function speakBubbleFallback(word){
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(word);
    u.lang = 'en-US'; u.rate = 0.85;
    if (enVoice) u.voice = enVoice;
    let endedFired = false;
    u.onend = () => { endedFired = true; scheduleBubbleAutoClose(); };
    u.onerror = () => { endedFired = true; scheduleBubbleAutoClose(); };
    // 兜底：部分浏览器 onend 不可靠，3.5s 后若已停止播放则自动关
    setTimeout(() => {
      if (!endedFired && !window.speechSynthesis.speaking && bubble.classList.contains('show')) {
        scheduleBubbleAutoClose();
      }
    }, 3500);
    window.speechSynthesis.speak(u);
  }

  function speakBubbleWord(word){
    if (NATIVE_WORDS){
      if (bubbleAudio){ try{ bubbleAudio.pause(); }catch(e){} bubbleAudio = null; }
      const p = new Audio((window.__WORD_BASE__ || '') + 'words/' + wordGender + '/' + encodeURIComponent(word) + '.mp3');
      bubbleAudio = p;
      let fallbackStarted = false;
      const fallback = () => {
        if (fallbackStarted) return;
        fallbackStarted = true;
        bubbleAudio = null;
        speakBubbleFallback(word);
      };
      p.onerror = fallback;
      p.onended = () => { if (bubbleAudio === p) scheduleBubbleAutoClose(); };
      const pr = p.play();
      if (pr && pr.catch) pr.catch(fallback);
    } else if (window.speechSynthesis){
      speakBubbleFallback(word);
    }
  }

  function showBubble(word, x, y){
    clearTimeout(bubbleAutoCloseTimer);
    bubble.textContent = word;
    bubble.classList.add('show');
    const bw = bubble.offsetWidth || 120;
    let left = x - bw/2;
    left = Math.max(12, Math.min(left, window.innerWidth - bw - 12));
    let top = y - 70;
    if (top < 14) top = y + 26;
    bubble.style.left = left + 'px';
    bubble.style.top = top + 'px';
    speakBubbleWord(word);
  }

  // 长按停用词过滤：功能词 / 长度≤2 不触发气泡；重点词（data-w）强制保留
  const LP_STOP = Object.fromEntries(("the a an about above across after against along among around before behind below beneath beside besides between beyond by down during except for from inside into near off onto out outside over past per since through throughout till toward towards under underneath until up upon via with within without and but or so because although though while whereas whether what why when where how who whom whose which i you he she it we they me him her us them my your his its our their mine yours ours theirs this that these those someone somebody something anyone anybody anything everyone everybody everything nothing nobody none each either neither other another both am is are was were be being been do does did doing done have has had having will would shall should can could may might must ought go goes going gone went come comes coming came take takes taking took taken get gets getting got gotten make makes making made see sees seeing saw seen say says saying said know knows knowing knew known think thinks thinking thought").split(' ').map(w=>[w,1]));
  document.addEventListener('touchstart', (e) => {
    // 封面视图禁用长按读词：封面长按只用于切换主题，不弹 read 气泡
    const curView = document.querySelector('section.view:not([hidden])');
    if (!curView || isShellRoute(curView.id.replace('view-',''))) return;
    const t = e.touches[0];
    pressStart = {x: t.clientX, y: t.clientY};
    longPressMoved = false;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => {
      if (longPressMoved || bubble.classList.contains('show')) return;
      const hit = wordAtPoint(pressStart.x, pressStart.y);
      if (hit && (hit.isVocabulary || LP_AUDIO_KEYS[hit.word])){
        suppressClick = true;
        try{ e.preventDefault(); }catch(err){}
        showBubble(hit.word, pressStart.x, pressStart.y);
      }
    }, 520);
  }, {passive: false});

  document.addEventListener('touchmove', (e) => {
    const t = e.touches[0];
    if (Math.abs(t.clientX - pressStart.x) > 14 || Math.abs(t.clientY - pressStart.y) > 14) longPressMoved = true;
  }, {passive: true});

  document.addEventListener('touchend', () => {
    clearTimeout(pressTimer);
    if (suppressClick) setTimeout(() => { suppressClick = false; }, 380);
  }, {passive: true});

  document.addEventListener('click', (e) => {
    if (suppressClick){ e.stopPropagation(); e.preventDefault(); return; }
    if (bubble.classList.contains('show') && !bubble.contains(e.target)) hideBubble();
  }, true);

  window.addEventListener('scroll', () => { if (bubble.classList.contains('show')) hideBubble(); }, true);

  // 所有变量与事件初始化完毕，执行启动恢复
  restoreProgress();

/* inline */

  /* COVER_KINETIC_PHYSICS_START */
  function createCoverStackPhysics(options){
    var count = Math.max(1, Number(options.count) || 1);
    var stageWidth = Math.max(240, Number(options.stageWidth) || 390);
    var stageHeight = Math.max(260, Number(options.stageHeight) || 500);
    var center = stageHeight / 2;
    var step = Math.max(74, Math.min(88, stageHeight * 0.17));
    var core = 2.35;
    var stackGap = Math.max(9, Math.min(13, stageHeight * 0.022));
    var maxDistance = core + 1.8;  // 可见层范围：±4.15 → 同时渲染约 7 层（原 ±4.75 为 9~10 层），减 GPU 合成负载
    var edgeCenter = Math.max(58, Math.min(92, stageHeight * 0.15));
    var edgeProgress = Math.max(1.8, Math.min(2.5, (center - edgeCenter) / step));
    // 修复：minPos 原为 edgeProgress(≈2.5) → 首两张卡永远在堆叠深处（distance≥1.5 超出 0.72 交互阈值），永远点不开。
    // 改为首尾可达：第 1 张与最后一张都能滑到中心可点；两端弹性由 rubber() 提供。
    var minPos = 0;
    var maxPos = Math.max(0, count - 1);
    var cardWidth = Math.max(208, stageWidth - 24);

    function stateFor(index, position){
      var delta = index - position;
      var distance = Math.abs(delta);
      var sign = delta < 0 ? -1 : 1;
      var y = distance <= core
        ? delta * step
        : sign * (core * step + (distance - core) * stackGap);
      var scale = 1 - Math.min(0.16, distance * 0.035);
      var coreOpacity = 1 - Math.min(core, distance) * 0.07;
      var opacity = distance <= core
        ? coreOpacity
        : coreOpacity * Math.max(0, 1 - (distance - core) / (maxDistance - core));
      opacity = Math.round(opacity * 8) / 8; // 透明度离散为 8 档：移动中只有位移连续变，alpha 仅跨档时变，降 GPU 混合频率
      return {
        y:y,
        scale:scale,
        opacity:opacity,
        depth:Math.max(0, distance - 0.45),
        distance:distance
      };
    }

    return {
      count:count,
      stageWidth:stageWidth,
      stageHeight:stageHeight,
      cardWidth:cardWidth,
      step:step,
      core:core,
      maxDistance:maxDistance,
      minPos:minPos,
      maxPos:maxPos,
      stateFor:stateFor
    };
  }
  /* COVER_KINETIC_PHYSICS_END */

  (function(){
  function initCoverStack(cover){
    var viewport = cover && cover.querySelector('.cover-stack-viewport');
    var grid = cover && cover.querySelector('.cover-grid');
    var cards = grid ? Array.prototype.slice.call(grid.querySelectorAll('.cover-card')) : [];
    if (!cover || cover.dataset.scrollMode !== 'kinetic-stack' || !viewport || !grid || cards.length < 3) return;

    var mq = window.matchMedia('(max-width:639px)');
    var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    var physics = null;
    var enabled = false;
    var dragging = false;
    var pointerId = null;
    var lastY = 0;
    var lastMoveTime = 0;
    var dragDistance = 0;
    var suppressClickUntil = 0;
    var pos = 0;
    var target = 0;
    var momentum = 0;
    var rafId = 0;
    var measureRaf = 0;
    var lastFrame = 0;
    var activeIndexes = new Set();
    var cache = cards.map(function(){ return {}; });
    // 低端机判定：内存 ≤3GB 或核心数 ≤4 → 更快停帧、更大跳帧阈值、不提升合成层
    var lowEnd = (window.deviceMemory && window.deviceMemory <= 3); // 只按内存判定：4核/8核手机不再被误判为低端机
    var RENDER_EPS = lowEnd ? 0.005 : 0.002;    // 位置变化低于该阈值跳过渲染（视觉静止不空转）
    var MOMENTUM_STOP = lowEnd ? 0.0015 : 0.0005; // 动量低于该值即停帧（低端机放低，保住惯性长度）
    var MOMENTUM_DECAY = lowEnd ? -0.0035 : -0.0025; // 惯性衰减：半衰期约 200ms/280ms（保持原衰减，只放开初速上限，实现按速度分档）
    var MAX_MOMENTUM = lowEnd ? 0.045 : 0.050;    // 松手初速上限 → 快甩滑行约 13 张 / 20 张（常规档可直达底/顶）；中速约 8 张、慢速约 4 张
    var MOMENTUM_MIN = 0.001;                     // 低于该速度不触发惯性（轻点/慢滑不滑）
    var velSamples = [];                          // 最近 80ms 速度样本，松手时取窗口峰值
    // 齿轮震动反馈（安卓）：navigator.vibrate 在 iOS Safari/WebView 不可用，故仅触屏设备启用
    var canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' && navigator.maxTouchPoints > 0;
    var VIBRATE_MS = 24;        // 单次咔哒时长（ms），安卓上表现为一次短促点震
    var VIBRATE_INTERVAL = 26;  // 相邻两次咔哒最小间隔（ms），避免快划时连续震动糊成麻感
    var lastVibrateAt = 0;
    if (lowEnd) document.body.classList.add('low-end');

    function clamp(value, min, max){ return Math.max(min, Math.min(max, value)); }

    function setStyle(card, cardCache, property, value){
      if (cardCache[property] === value) return;
      cardCache[property] = value;
      card.style[property] = value;
    }

    function hideCard(index){
      var card = cards[index];
      if (!card) return;
      var cardCache = cache[index];
      setStyle(card, cardCache, 'opacity', '0');
      setStyle(card, cardCache, 'visibility', 'hidden');
      setStyle(card, cardCache, 'pointerEvents', 'none');
      if (cardCache.stackActive !== ''){
        cardCache.stackActive = '';
        delete card.dataset.stackActive;
      }
      if (cardCache.stackDepth !== ''){
        cardCache.stackDepth = '';
        delete card.dataset.stackDepth;
      }
      if (cardCache.interactive !== -1){
        cardCache.interactive = -1;
        if (card.getAttribute('aria-hidden') !== 'true') card.setAttribute('aria-hidden', 'true');
        if (card.tabIndex !== -1) card.tabIndex = -1;
      }
    }

    function render(){
      if (!enabled || !physics) return;
      var reach = physics.maxDistance;
      var startIndex = Math.max(0, Math.floor(pos - reach));
      var endIndex = Math.min(cards.length - 1, Math.ceil(pos + reach));
      var nextIndexes = new Set();

      activeIndexes.forEach(function(index){
        if (index < startIndex || index > endIndex) hideCard(index);
      });

      for (var index = startIndex; index <= endIndex; index++){
        var card = cards[index];
        var cardCache = cache[index];
        var state = physics.stateFor(index, pos);
        if (state.opacity <= 0.001){ hideCard(index); continue; }
        nextIndexes.add(index);

        var transform = 'translate3d(-50%,-50%,0) translate3d(0,' + state.y.toFixed(2) + 'px,0) scale(' + state.scale.toFixed(4) + ')';
        var opacity = state.opacity.toFixed(4);
        var zIndex = String(500 - Math.round(state.distance * 10) * 2); // 步进 2，降频 zIndex 写入
        var depthBucket = String(Math.min(3, Math.max(0, Math.round(state.depth))));
        setStyle(card, cardCache, 'width', physics.cardWidth.toFixed(1) + 'px');
        setStyle(card, cardCache, 'transform', transform);
        setStyle(card, cardCache, 'opacity', opacity);
        setStyle(card, cardCache, 'zIndex', zIndex);
        var interactive = state.distance < 0.72;
        setStyle(card, cardCache, 'visibility', 'visible');
        // 所有可见卡片可点：重叠区由 z-index 归顶层，露出边缘归各自（隐藏卡片在 hideCard 已设 none）
        setStyle(card, cardCache, 'pointerEvents', 'auto');
        if (cardCache.stackActive !== true){
          cardCache.stackActive = true;
          card.dataset.stackActive = 'true';
        }
        if (cardCache.stackDepth !== depthBucket){
          cardCache.stackDepth = depthBucket;
          card.dataset.stackDepth = depthBucket;
        }
        // aria/tabIndex 只在跨过交互边界（0.72）时更新一次，不在每帧更新
        if (cardCache.interactive !== (interactive ? 1 : 0)){
          cardCache.interactive = interactive ? 1 : 0;
          var ariaHidden = interactive ? 'false' : 'true';
          if (card.getAttribute('aria-hidden') !== ariaHidden) card.setAttribute('aria-hidden', ariaHidden);
          if (card.tabIndex !== (interactive ? 0 : -1)) card.tabIndex = interactive ? 0 : -1;
        }
      }
      activeIndexes = nextIndexes;
    }

    function stopTick(){
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      lastFrame = 0;
      document.body.classList.remove('cover-stack-moving');
    }

    function requestTick(){
      if (!enabled || rafId) return;
      document.body.classList.add('cover-stack-moving');
      rafId = requestAnimationFrame(stepFrame);
    }

    function stepFrame(now){
      rafId = 0;
      if (!enabled || !physics){ stopTick(); return; }
      var dt = lastFrame ? Math.min(34, Math.max(8, now - lastFrame)) : 16.67;
      lastFrame = now;

      if (!dragging){
        if (Math.abs(momentum) > MOMENTUM_STOP){
          target += momentum * dt;
          momentum *= Math.exp(MOMENTUM_DECAY * dt);
        } else {
          momentum = 0;
        }
        if (target < physics.minPos || target > physics.maxPos){
          var boundary = clamp(target, physics.minPos, physics.maxPos);
          target += (boundary - target) * Math.min(0.42, dt * 0.018);
          momentum *= 0.72;
        }
      }

      var follow = dragging ? Math.min(1, dt * 0.09) : Math.min(0.42, dt * 0.022);
      var prevPos = pos;
      pos += (target - pos) * follow;
      // 齿轮咔哒：pos 每跨过一张卡的居中整数位触发一次震动；拖拽与惯性同路径生效，
      // 惯性时动量衰减会让咔哒由密变疏，呈现“齿轮转速降下来”的手感。橡皮筋越界段不触发。
      if (canVibrate && pos >= physics.minPos && pos <= physics.maxPos){
        if (Math.floor(pos) !== Math.floor(prevPos)){
          var nowMs = performance.now();
          if (nowMs - lastVibrateAt >= VIBRATE_INTERVAL){
            lastVibrateAt = nowMs;
            navigator.vibrate(VIBRATE_MS);
          }
        }
      }
      // 跳帧：位置变化低于阈值且动量已收敛 → 直接落位停帧（视觉静止不再空转渲染）
      if (!dragging && Math.abs(pos - prevPos) < RENDER_EPS && Math.abs(momentum) < MOMENTUM_STOP){
        target = clamp(target, physics.minPos, physics.maxPos);
        pos = target;
        momentum = 0;
        render();
        stopTick();
        return;
      }
      render();

      var outside = target < physics.minPos - 0.0008 || target > physics.maxPos + 0.0008;
      var moving = dragging || Math.abs(momentum) > MOMENTUM_STOP || Math.abs(target - pos) > 0.0008 || outside;
      if (moving){
        requestTick();
      } else {
        target = clamp(target, physics.minPos, physics.maxPos);
        pos = target;
        momentum = 0;
        render();
        stopTick();
      }
    }

    function rubber(value){
      if (!physics) return value;
      if (value < physics.minPos) return physics.minPos - Math.min(0.48, (physics.minPos - value) * 0.28);
      if (value > physics.maxPos) return physics.maxPos + Math.min(0.48, (value - physics.maxPos) * 0.28);
      return value;
    }

    function resetDesktopStyles(){
      stopTick();
      dragging = false;
      pointerId = null;
      viewport.classList.remove('is-dragging');
      activeIndexes.clear();
      cards.forEach(function(card, index){
        card.style.width = '';
        card.style.transform = '';
        card.style.opacity = '';
        card.style.zIndex = '';
        card.style.visibility = '';
        card.style.pointerEvents = '';
        card.style.willChange = '';
        delete card.dataset.stackActive;
        delete card.dataset.stackDepth;
        card.removeAttribute('aria-hidden');
        card.tabIndex = 0;
        cache[index] = {};
      });
    }

    function measure(){
      measureRaf = 0;
      if (!enabled || cover.hidden) return;
      var width = viewport.clientWidth || window.innerWidth;
      var height = viewport.clientHeight;
      if (height < 260) return;
      var previousMin = physics ? physics.minPos : 0;
      var previousMax = physics ? physics.maxPos : 1;
      var progress = physics && previousMax > previousMin ? (pos - previousMin) / (previousMax - previousMin) : 0;
      physics = createCoverStackPhysics({ count:cards.length, stageWidth:width, stageHeight:height });
      pos = target = clamp(physics.minPos + progress * (physics.maxPos - physics.minPos), physics.minPos, physics.maxPos);
      momentum = 0;
      render();
      stopTick();
    }

    function requestMeasure(){
      if (!enabled || measureRaf) return;
      measureRaf = requestAnimationFrame(measure);
    }

    function syncActive(){
      var nextEnabled = mq.matches && !cover.hidden;
      if (nextEnabled === enabled){
        if (enabled) requestMeasure();
        return;
      }
      enabled = nextEnabled;
      document.body.classList.toggle('cover-stack-active', !!document.querySelector('[data-scroll-mode="kinetic-stack"]:not([hidden])'));
      if (enabled){
        requestMeasure();
      } else {
        if (measureRaf) cancelAnimationFrame(measureRaf);
        measureRaf = 0;
        resetDesktopStyles();
      }
    }

    viewport.addEventListener('pointerdown', function(event){
      if (!enabled || !physics || event.button > 0) return;
      document.body.classList.add('cover-stack-moving'); // 按下即建合成层，移动开始时已就绪，消除首帧卡顿
      dragging = true;
      pointerId = event.pointerId;
      lastY = event.clientY;
      lastMoveTime = performance.now();
      dragDistance = 0;
      momentum = 0;
      velSamples.length = 0;
      target = pos;
      viewport.classList.add('is-dragging');
      try{ viewport.setPointerCapture(pointerId); }catch(error){}
      requestTick();
    });

    viewport.addEventListener('pointermove', function(event){
      if (!dragging || event.pointerId !== pointerId || !physics) return;
      var now = performance.now();
      var dy = event.clientY - lastY;
      var dt = Math.max(8, now - lastMoveTime);
      lastY = event.clientY;
      lastMoveTime = now;
      dragDistance += Math.abs(dy);
      var delta = -dy / physics.step;
      target = rubber(target + delta);
      velSamples.push({ t: now, v: delta / dt });
      if (velSamples.length > 14) velSamples.shift();
      requestTick();
    });

    function endDrag(event){
      if (!dragging || (event && event.pointerId !== pointerId)) return;
      dragging = false;
      if (dragDistance > 7) suppressClickUntil = Date.now() + 260;
      try{ viewport.releasePointerCapture(pointerId); }catch(error){}
      pointerId = null;
      viewport.classList.remove('is-dragging');
      if (reducedMotion.matches){
        momentum = 0;
      } else {
        // 取最近 80ms 窗口内的峰值速度，避免受手指停前瞬间减速影响
        var cutoff = performance.now() - 80;
        var best = 0;
        for (var i = velSamples.length - 1; i >= 0; i--){
          if (velSamples[i].t < cutoff) break;
          if (Math.abs(velSamples[i].v) > Math.abs(best)) best = velSamples[i].v;
        }
        momentum = Math.abs(best) < MOMENTUM_MIN ? 0 : clamp(best, -MAX_MOMENTUM, MAX_MOMENTUM);
      }
      requestTick();
    }

    viewport.addEventListener('pointerup', endDrag);
    viewport.addEventListener('pointercancel', endDrag);
    viewport.addEventListener('lostpointercapture', endDrag);
    viewport.addEventListener('click', function(event){
      if (Date.now() >= suppressClickUntil) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
    viewport.addEventListener('wheel', function(event){
      if (!enabled || !physics) return;
      event.preventDefault();
      momentum = 0;
      target = rubber(target + event.deltaY / physics.step * 0.72);
      requestTick();
    }, { passive:false });
    viewport.addEventListener('keydown', function(event){
      if (!enabled || !physics || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
      event.preventDefault();
      momentum = 0;
      target = clamp(target + (event.key === 'ArrowDown' ? 1 : -1), physics.minPos, physics.maxPos);
      requestTick();
    });

    if (mq.addEventListener) mq.addEventListener('change', syncActive);
    else if (mq.addListener) mq.addListener(syncActive);
    if (reducedMotion.addEventListener) reducedMotion.addEventListener('change', function(){ if (reducedMotion.matches) momentum = 0; });
    new MutationObserver(syncActive).observe(cover, { attributes:true, attributeFilter:['hidden'] });
    window.addEventListener('orientationchange', requestMeasure, { passive:true });
    if (window.ResizeObserver){
      var resizeObserver = new ResizeObserver(requestMeasure);
      resizeObserver.observe(viewport);
    } else {
      window.addEventListener('resize', requestMeasure, { passive:true });
    }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(requestMeasure);

    var api = {
      getScrollTop:function(){ return pos; },
      restoreScrollTop:function(value){
        if (!isFinite(value)) return;
        if (!physics){ pos = target = Math.max(0, value); requestMeasure(); return; }
        pos = target = clamp(value, physics.minPos, physics.maxPos);
        momentum = 0;
        render();
      },
      refresh:requestMeasure
    };
    window.__coverStacks = window.__coverStacks || {};
    window.__coverStacks[cover.id] = api;
    window.__coverKineticStack = api;
    window.__coverDoubleStack = api;
    syncActive();
  }
  // 修复：目录 cover 由 catalog 异步注入，页面加载时并不存在 → 原一次性查询永不命中 → kinetic-stack 永不初始化
  // → 手机端卡片保持 opacity:0/visibility:hidden/pointer-events:none → 全部点不开。
  // 改为：查询已存在 cover + MutationObserver 监听注入，注入后立即初始化。
  function initKineticCovers(){
    var covers = document.querySelectorAll('[data-scroll-mode="kinetic-stack"]');
    covers.forEach(function(cover){
      if (cover && !cover.__kineticInited){
        cover.__kineticInited = true;
        try{ initCoverStack(cover); }catch(error){ console.error('kinetic init:', error); }
      }
    });
  }
  initKineticCovers();
  if (window.MutationObserver){
    var bootObserver = new MutationObserver(initKineticCovers);
    bootObserver.observe(document.body, {childList:true, subtree:true});
  }
  })();
  
/* inline */

  (function(){
    // 卡片 ↔ 详情页 转场 v31：GSAP fromTo 直接动画真实 h1（真实元素共享转场，替代手写 FLIP 幽灵/WAAPI）
    // 为什么换：手写版用 WAAPI g.animate() 播放 transform，真机 iOS/Android WebView 不完整播放
    //   （225 帧录屏证据：瞬跳 16ms），50ms 后 fallback 又造成起点错位 → 观感"效果不好"；
    //   GSAP Flip 插件 API 对 rect 对象 fit 在压缩版存在解析缺陷（ElementState 内部报错）
    // GSAP fromTo：GSAP ticker 驱动（非 WAAPI）、transform 合成器 60fps 真机可靠、
    //   clearProps:'transform' 动画结束清除 inline transform → 真实 h1 回文档流原位，100% 清晰无缝接管
    // 原理：详情页先正常渲染（h1 在文档流真实位置）→ 捕获两端 rect（起点=卡片标题，终点=详情 h1）→
    //   fromTo 按 rect 差做 translate + 字号比 scale（transform-origin:left top，单行同字体 → 等比不形变）
    // 时序（用户批准）：飞行 400ms；进入正文 250ms 在 150ms 处开始淡入（与飞行同时结束）；
    //   返回：详情页（标题+正文）整体 250ms 淡出（2026-10-03 用户定：不再标题缩回）
    // 坐标：h1 相对自身当前位置的位移 (dx,dy) 与字号比 scale → 无视口坐标换算，永不漂移
    if (window.__WEB_ONLINE__ !== true || window.__DUAL_ENTRY_ROUTER__ === true) return;
    var RM = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var DUR = 400, CONTENT_START = 150, CONTENT_FADE = 250;
    var EASE_IN = 'back.out(1.35)';      // 进入：回弹弧线（一点自然回弹）
    var last = null;                     // 卡片标题锚点 + 封面内部滚动位置
    var inAnim = false;
    var backToCoverReset = false;        // 双击回封面的历史清理期间，抑制 popstate 视图切换

    function boot(){
      var coverItem = document.querySelector('.side-item[data-view=cover]');   // 隐藏触发钩子（侧边栏无封面板块）
      // 统一历史记录：任何页面切换（卡片进入 / 侧边栏直切）都 pushState 当前 view；
      //   返回流程（popstate → 切换目标视图）由 __suppressState 标记跳过，历史已后退不再入栈
      document.querySelectorAll('.side-item').forEach(function(si){
        si.addEventListener('click', function(){
          if (window.__suppressState) return;
          // kind：卡片进入=card（返回落点）；侧边栏浏览=side（返回时跳过，直退到最近卡片进入或封面）
          var kind = window.__entryKind === 'card' ? 'card' : 'side';
          var viewKey = si.dataset.view;
          // 兼容旧路由key：cover->home，其他保持
          var routeKey = viewKey === 'cover' ? 'home' : viewKey;
          var urlPath = (typeof routeToPath === 'function') ? routeToPath(routeKey) : '';
          try{ history.pushState({v: viewKey, kind: kind}, '', urlPath); }catch(e){}
          window.__navCount = (window.__navCount || 0) + 1;   // 双击回封面时按此精确清理自身历史条目
        }, true);
      });
      // 进入：捕获阶段记录卡片标题 → 原 showView 渲染详情 → Flip 飞向详情 h1
      window.__coverCardEntry = function(card, e){
        if (inAnim) return true;
        var key = card.dataset.view;
        var view = document.getElementById('view-' + key);
        if (!view) return false;
        var title = card.querySelector('.cover-title');
        if (!title) return false;
        var titleRect = title.getBoundingClientRect();
        if (titleRect.height === 0) return false;
        var sideItem = document.querySelector('.side-item[data-view="' + key + '"]');
        if (!sideItem) return false;

        last = {lastScrollY:window.scrollY,
                stackScrollY:window.__coverDoubleStack ? window.__coverDoubleStack.getScrollTop() : 0};
        // 整卡缩放过渡（方案 B）：切换视图前先捕获卡片实际位置（含堆叠 transform），
        //   详情页从卡片中心以 scale(0.55)+半透明起步，CSS transition 展开到全屏（合成器属性，真机可靠）
        var cardRect = card.getBoundingClientRect();
        if (e) e.preventDefault();
        inAnim = true;
        window.__entryKind = 'card';
        sideItem.click();
        window.__entryKind = '';
        if (RM){
          inAnim = false;
          return true;
        }
        var cx = cardRect.left + cardRect.width / 2;
        var cy = cardRect.top + cardRect.height / 2;
        var vw = window.innerWidth || 390;
        var vh = window.innerHeight || 844;
        var dx = cx - vw / 2;
        var dy = cy - vh / 2;
        var s = 0.55;
        view.style.transition = 'none';
        view.style.transformOrigin = 'center center';
        view.style.transform = 'translate3d(' + dx + 'px,' + dy + 'px,0) scale(' + s + ')';
        view.style.opacity = '0.35';
        void view.offsetWidth;                                     // 强制 reflow，确保 transition 从起点开始
        view.style.transition = 'transform ' + DUR + 'ms cubic-bezier(0.32, 0.72, 0, 1), opacity ' + Math.max(120, DUR - 80) + 'ms ease-out';
        view.style.transform = 'translate3d(0,0,0) scale(1)';
        view.style.opacity = '1';
        setTimeout(function(){
          view.style.transition = '';
          view.style.transformOrigin = '';
          view.style.transform = '';
          view.style.opacity = '';
          inAnim = false;
        }, DUR + 100);
        return true;
      };
      // 双击空白：直接回到封面（不逐条退历史）。进入/侧边栏切换的自身历史条目精确清除，
      //   返回键在封面表现为退出页面，不会弹回文章
      function backToCover(){
        if (inAnim || backPending) return;
        if (document.body.classList.contains('menu-open')) return;
        var cur = document.querySelector('section.view:not([hidden])');
        if (!cur || cur.id === 'view-cover') return;
        backToCoverReset = true;                        // 历史清理期间抑制 popstate 视图切换
        switchTo('cover');                              // 直接切回封面（无淡出，恢复封面滚动）
        var n = window.__navCount || 0;
        window.__navCount = 0;
        if (n > 0){
          setTimeout(function(){
            try{ window.history.go(-n); }catch(e){}
            setTimeout(function(){ backToCoverReset = false; }, 200);
          }, 0);
        } else {
          backToCoverReset = false;
        }
      }
      // 统一返回逻辑：屏幕右滑 / 屏幕左滑 / 手机返回键 → 退回上一个历史页面
      //   （历史栈：进入与侧边栏切换都 pushState；popstate 里按 event.state 切回目标视图并淡出当前页）
      var backPending = false;                          // 防连击（history.back 与 popstate 异步）
      function back(){
        if (inAnim || backPending) return;
        if (document.body.classList.contains('menu-open')) return;
        var cur = document.querySelector('section.view:not([hidden])');
        if (!cur || cur.id === 'view-cover') return;    // 封面已是栈底，无可返回
        backPending = true;
        try{ history.back(); }catch(e){ backPending = false; }
      }
      document.addEventListener('dblclick', function(e){
        var cur = document.querySelector('section.view:not([hidden])');
        if (!cur || cur.id === 'view-cover') return;
        if (e.target.closest && e.target.closest('.seg, .seg-cn, .kw, button, a, .player, #tip, #bubble, .num')) return;
        e.preventDefault();
        backToCover();
      });
      // 统一返回（手机返回键 / 系统边缘手势 / JS back）：popstate 已后退到上一个条目。
      //   侧边栏浏览条目（kind=side）自动跳过继续后退——侧边栏连续切换不产生返回落点，
      //   一路退到最近一次卡片进入（kind=card）或封面；当前页整体 250ms 淡出；封面恢复进入前滚动位置
      function switchTo(key){
        var cur = document.querySelector('section.view:not([hidden])');
        if (!cur) return;
        var target = 'view-' + key;
        if (cur.id === target) return;                  // 已在目标（如首屏返回键）
        if (inAnim) return;
        if (key === 'cover'){
          // 返回封面：直接切换，无淡出动画（用户 2026-10-03 定：淡出动画不要了）
          inAnim = true;
          cur.classList.remove('vt-out', 'vt-anim', 'vt-content');
          var si0 = document.querySelector('.side-item[data-view="cover"]');
          if (si0){
            window.__suppressState = true;              // 历史已后退，切换不再入栈
            si0.click();
            window.__suppressState = false;
          }
          if (last && last.lastScrollY) window.scrollTo(0, last.lastScrollY);
          if (last && window.__coverDoubleStack){
            requestAnimationFrame(function(){ window.__coverDoubleStack.restoreScrollTop(last.stackScrollY || 0); });
          }
          inAnim = false;
          return;
        }
        // 返回其他页面（卡片进入点）：整体 250ms 淡出
        inAnim = true;
        cur.classList.add('vt-out');                    // 标题 + 正文一起淡出
        cur.classList.remove('vt-content');
        setTimeout(function(){
          cur.classList.remove('vt-out', 'vt-anim');
          var si = document.querySelector('.side-item[data-view="' + key + '"]');
          if (si){
            window.__suppressState = true;              // 历史已后退，切换不再入栈
            si.click();
            window.__suppressState = false;
          }
          inAnim = false;
        }, CONTENT_FADE);
      }
      var skipDepth = 0;                                // 连续跳过 side 条目的深度（防死循环）
      window.addEventListener('popstate', function(e){
        backPending = false;
        if (backToCoverReset) return;                   // 双击回封面的历史清理中：视图已在封面，忽略
        if (!document.querySelector('section.view:not([hidden])')) return;
        if (e.state && e.state.kind === 'side'){        // 侧边栏浏览条目：跳过，继续后退
          if (++skipDepth > 5){ skipDepth = 0; switchTo('cover'); return; }
          try{ history.back(); }catch(err){ skipDepth = 0; }
          return;
        }
        skipDepth = 0;
        switchTo((e.state && e.state.v) ? e.state.v : 'cover');
      });
      // 屏幕滑动返回：仅左滑返回（右滑保留给主拖拽开菜单，避免两套手势同时触发）
      var SWIPE_X = 70, swipe = null;
      document.addEventListener('touchstart', function(e){
        if (document.body.classList.contains('menu-open')) return;
        var cur = document.querySelector('section.view:not([hidden])');
        if (!cur || cur.id === 'view-cover' || inAnim) return;
        var t = e.changedTouches[0];
        swipe = { x0: t.clientX, y0: t.clientY, id: t.identifier };
      }, { passive: true });
      document.addEventListener('touchmove', function(e){
        if (!swipe) return;
        var t = e.changedTouches[0];
        if (t.identifier !== swipe.id) return;
        var dx = t.clientX - swipe.x0, dy = t.clientY - swipe.y0;
        if (dx < -12 && Math.abs(dx) > Math.abs(dy)) e.preventDefault();
      }, { passive: false });
      document.addEventListener('touchend', function(e){
        if (!swipe) return;
        var t = e.changedTouches[0];
        if (t.identifier !== swipe.id) return;
        var dx = t.clientX - swipe.x0, dy = t.clientY - swipe.y0;
        swipe = null;
        if (dx > -SWIPE_X || Math.abs(dx) < Math.abs(dy)) return;
        back();
      }, { passive: true });
    }
    boot();
  })();
/* inline */

  /* 系统选词/长按菜单兜底：iOS 等浏览器长按标题仍可能弹系统选词，全端禁用 */
  document.addEventListener('selectstart', function(e){ e.preventDefault(); });
  document.addEventListener('contextmenu', function(e){ e.preventDefault(); });

  /* ===== 主题切换：长按总首页或目录封面背景 → 八套主题循环（雾紫 8 为默认/第一位）；按住越久切换越快（积压加速） ===== */
  (function(){
    var KEY = 'raysun_theme_v2';
    var THEME_META = {1:'#FFF0EC', 2:'#F2F1E6', 3:'#171C25', 4:'#EDF1F4', 5:'#EAF4F1', 6:'#F5ECE2', 7:'#FFF1C1', 8:'#DDD5E6'};
    var LONG_PRESS = 600, INTERVAL_START = 1200, INTERVAL_MIN = 400, ACCEL = 0.82;
    var current = 8, pressTimer = null, switchTimer = null, interval = INTERVAL_START, switching = false;
    var ORDER = [8,1,2,3,4,5,6,7];
    var startX = 0, startY = 0;

    try{
      var saved = parseInt(localStorage.getItem(KEY), 10);
      if (saved >= 1 && saved <= 8) current = saved;
    }catch(e){}

    function applyTheme(n, animate){
      current = n;
      var body = document.body;
      body.classList.remove('theme-1','theme-2','theme-3','theme-4','theme-5','theme-6','theme-7','theme-8');
      body.classList.add('theme-' + n);
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', THEME_META[n]);
      if (animate){
        body.classList.add('theme-anim');
        clearTimeout(applyTheme._t);
        applyTheme._t = setTimeout(function(){ body.classList.remove('theme-anim'); }, 450);
        // 触觉反馈：Android 每切一次主题震动一次；iOS 无 vibrate API，自动跳过
        try{ if (navigator.vibrate) navigator.vibrate([50, 30, 50]); }catch(e){}
      }
      try{ localStorage.setItem(KEY, String(n)); }catch(e){}
    }
    applyTheme(current, false);

    var themeViews = Array.prototype.slice.call(document.querySelectorAll('#view-home, [data-scroll-mode="kinetic-stack"]'));
    if (!themeViews.length) return;

    function themeViewActive(themeView){
      return !themeView.hidden && getComputedStyle(themeView).visibility !== 'hidden';
    }
    function isBlank(e, themeView){
      if (!themeViewActive(themeView)) return false;
      // 只禁用"首页首屏"的长按换主题；目录页(showing-cover)、文章页仍可长按切换
      if (document.body.classList.contains('showing-home') && !document.body.classList.contains('showing-cover')) return false;
      if (document.body.classList.contains('menu-open')) return false;
      var t = e.target;
      if (t && t.closest){
        if (t.closest('.cover-card')) return false;
        if (t.closest('button, a, input, select, textarea, label, [role="button"]')) return false;
        if (t.closest('.promo-demo')) return false;
        if (t.closest('#sidebar') || t.closest('#sideFade') || t.closest('#overlay')) return false;
      }
      return true;
    }
    function nextTheme(){ return ORDER[(ORDER.indexOf(current) + 1) % ORDER.length]; }
    function startSwitching(){
      if (switching) return;
      switching = true;
      interval = INTERVAL_START;
      applyTheme(nextTheme(), true);
      scheduleNext();
    }
    function scheduleNext(){
      switchTimer = setTimeout(function(){
        applyTheme(nextTheme(), true);
        interval = Math.max(INTERVAL_MIN, Math.round(interval * ACCEL));
        scheduleNext();
      }, interval);
    }
    function stopSwitching(){
      switching = false;
      if (switchTimer){ clearTimeout(switchTimer); switchTimer = null; }
      if (pressTimer){ clearTimeout(pressTimer); pressTimer = null; }
    }

    function endPress(){ stopSwitching(); }
    themeViews.forEach(function(themeView){
      themeView.addEventListener('pointerdown', function(e){
        if (!e.isPrimary) return;
        if (switching || pressTimer) return;
        if (!isBlank(e, themeView)) return;
        startX = e.clientX; startY = e.clientY;
        pressTimer = setTimeout(function(){
          themeView.dataset.suppressClick = '1';
          startSwitching();
        }, LONG_PRESS);
      }, {passive:true});

      themeView.addEventListener('pointermove', function(e){
        if (pressTimer && Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY) > 12){
          clearTimeout(pressTimer); pressTimer = null;
        }
      }, {passive:true});

      themeView.addEventListener('pointerup', endPress);
      themeView.addEventListener('pointercancel', endPress);

      // 长按结束后抑制本次点击（防止误开文章）
      themeView.addEventListener('click', function(e){
        if (themeView.dataset.suppressClick === '1'){
          e.preventDefault(); e.stopPropagation();
          delete themeView.dataset.suppressClick;
        }
      }, true);
    });

    document.addEventListener('visibilitychange', function(){
      if (document.hidden) stopSwitching();
    });
    window.addEventListener('pagehide', stopSwitching);
  })();

  
/* Raysun 大头贴交互 v61：帧级速度跟踪 + 时间加权 + 指数衰减惯性（MVP 方案） */
(function(){
  var m = document.getElementById('heroMascot');
  if (!m) return;
  var imgEl = m.querySelector('.mascot-img'), bubble = m.querySelector('.mascot-bubble');
  var LONG_PRESS = 100, drag = null, timer = null, inertiaRaf = null;
  var HIDE_KEY = 'raysunMascotHidden', tapTimes = [];
  function syncSwitch(){
    var sw = document.getElementById('sideMascotSwitch');
    if (!sw) return;
    var hidden = m.classList.contains('hide');
    sw.classList.toggle('on', !hidden);
    sw.setAttribute('aria-checked', hidden ? 'false' : 'true');
  }
  function setVisible(v){
    m.classList.toggle('hide', !v);
    try{ localStorage.setItem(HIDE_KEY, v ? '0' : '1'); }catch(e){}
    syncSwitch();
  }
  /* 气泡定位：大头贴正上方居中，钳制在视口内；上方放不下则翻到下方 */
  function fitBubble(){
    var bw = bubble.offsetWidth, bh = bubble.offsetHeight;
    if (!bw || !bh) return;
    var r = m.getBoundingClientRect();
    var x = Math.max(8, Math.min(r.left + r.width/2 - bw/2, window.innerWidth - bw - 8));
    var y = r.top - bh - 10;
    var below = false;
    if (y < 8){ y = r.bottom + 10; below = true; }
    bubble.classList.toggle('below', below);
    bubble.style.left = x + 'px'; bubble.style.top = y + 'px';
  }
  window.__fitMascotBubble = fitBubble;
  function play(){
    /* 连点隐藏：2 秒内 ≥10 次 → 大头贴消失（气泡随元素一起收掉） */
    var now = Date.now();
    tapTimes.push(now);
    while (tapTimes.length && tapTimes[0] < now - 2000) tapTimes.shift();
    if (tapTimes.length >= 10){ tapTimes = []; setVisible(false); return; }
    imgEl.classList.remove('wobble'); void imgEl.offsetWidth; imgEl.classList.add('wobble');
    bubble.textContent = 'I am Raysun';
    bubble.classList.remove('show'); void bubble.offsetWidth; bubble.classList.add('show');
    bubble._isMascotMsg = true;
    fitBubble();
    clearTimeout(m._bt); m._bt = setTimeout(function(){
      if (bubble._isMascotMsg) bubble.classList.remove('show');
    }, 2000);
  }
  function clampPos(x, y){
    var r = m.getBoundingClientRect();
    x = Math.min(Math.max(x, 0), window.innerWidth - r.width);
    y = Math.min(Math.max(y, 0), window.innerHeight - r.height);
    return [x, y];
  }
  function savePos(){
    try {
      var r = m.getBoundingClientRect();
      var xy = clampPos(r.left, r.top);
      localStorage.setItem('raysunMascotPosV2', JSON.stringify({
        vw: Math.round(xy[0] / window.innerWidth * 100),
        vh: Math.round(xy[1] / window.innerHeight * 100)
      }));
    } catch(e){}
  }
  function restorePos(){
    try {
      var p = JSON.parse(localStorage.getItem('raysunMascotPosV2') || 'null');
      if (p && isFinite(p.vw) && isFinite(p.vh) && p.vw >= 0 && p.vw <= 95 && p.vh >= 0 && p.vh <= 95) {
        var xy = clampPos(p.vw * window.innerWidth / 100, p.vh * window.innerHeight / 100);
        m.style.left = xy[0] + 'px';
        m.style.top  = xy[1] + 'px';
      }
    } catch(e){}
  }
  restorePos();
  try{ if (localStorage.getItem(HIDE_KEY) === '1') m.classList.add('hide'); }catch(e){}
  syncSwitch();
  var switchEl = document.getElementById('sideMascotSwitch');
  if (switchEl){
    switchEl.addEventListener('click', function(e){
      e.stopPropagation();
      setVisible(m.classList.contains('hide'));
    });
  }
  /* 惯性：指数衰减（帧率无关，真实dt），撞边回弹 */
  function startInertia(vx, vy){
    if (inertiaRaf) cancelAnimationFrame(inertiaRaf);
    var TAU = 600, bounce = 1.0, minV = 0.03, prev = performance.now();
    function frame(now){
      var dt = Math.min(now - prev, 50); prev = now;
      var r = m.getBoundingClientRect();
      var x = r.left + vx * dt, y = r.top + vy * dt;
      var maxX = window.innerWidth - r.width, maxY = window.innerHeight - r.height;
      if (x < 0) { x = 0; vx = -vx * bounce; }
      if (x > maxX) { x = maxX; vx = -vx * bounce; }
      if (y < 0) { y = 0; vy = -vy * bounce; }
      if (y > maxY) { y = maxY; vy = -vy * bounce; }
      m.style.left = x + 'px'; m.style.top = y + 'px';
      var k = Math.exp(-dt / TAU);
      vx *= k; vy *= k;
      if (Math.abs(vx) < minV && Math.abs(vy) < minV) { savePos(); inertiaRaf = null; return; }
      inertiaRaf = requestAnimationFrame(frame);
    }
    inertiaRaf = requestAnimationFrame(frame);
  }
  m.addEventListener('pointerdown', function(e){
    if (!e.isPrimary) return;
    e.preventDefault(); e.stopPropagation();
    if (inertiaRaf) { cancelAnimationFrame(inertiaRaf); inertiaRaf = null; }
    var r = m.getBoundingClientRect();
    var sx = e.clientX, sy = e.clientY, ox = r.left, oy = r.top;
    drag = { sx:sx, sy:sy, ox:ox, oy:oy, t0:performance.now(),
             active:false, moved:false,
             targetX:ox, targetY:oy,
             sampleRaf:null,
             pts:[], lastX:ox, lastY:oy, lastT:performance.now() };
    m.classList.add('pressing');
    timer = setTimeout(function(){
      if (drag) {
        drag.active = true;
        m.classList.remove('pressing'); m.classList.add('dragging');
        bubble.classList.remove('show');
        /* 帧级采样循环：每帧记录一次速度，与触摸事件密度无关 */
        (function sample(){
          if (!drag || !drag.active) return;
          var now = performance.now(), dt = Math.max(now - drag.lastT, 1);
          var ix = (drag.targetX - drag.lastX) / dt, iy = (drag.targetY - drag.lastY) / dt;
          drag.pts.push({vx:ix, vy:iy, t:now});
          while (drag.pts.length && now - drag.pts[0].t > 150) drag.pts.shift();
          drag.lastX = drag.targetX; drag.lastY = drag.targetY; drag.lastT = now;
          var xy = clampPos(drag.targetX, drag.targetY);
          m.style.left = xy[0] + 'px'; m.style.top = xy[1] + 'px';
          drag.sampleRaf = requestAnimationFrame(sample);
        })();
      }
    }, LONG_PRESS);
    function onMove(ev){
      if (!drag) return;
      ev.preventDefault();
      var dx = ev.clientX - drag.sx, dy = ev.clientY - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 12) drag.moved = true;
      drag.targetX = drag.ox + dx;
      drag.targetY = drag.oy + dy;
    }
    function onUp(){
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      clearTimeout(timer);
      if (drag && drag.active) {
        m.classList.remove('dragging');
        if (drag.sampleRaf) { cancelAnimationFrame(drag.sampleRaf); drag.sampleRaf = null; }
        if (drag.moved) {
          /* 时间加权速度：越靠近松手权重越大 */
          var vx = 0, vy = 0, wsum = 0, n = drag.pts.length;
          if (n >= 2) {
            var tEnd = drag.pts[n-1].t;
            for (var i = 0; i < n; i++) {
              var w = 1 / (tEnd - drag.pts[i].t + 50);
              vx += drag.pts[i].vx * w; vy += drag.pts[i].vy * w; wsum += w;
            }
            vx /= wsum; vy /= wsum;
          }
          var sp = Math.sqrt(vx*vx + vy*vy);
          if (sp < 0.3 || n < 2) {
            /* 兜底：整段总位移/总时长 */
            var total = Math.max(performance.now() - drag.t0, 1);
            vx = ((drag.targetX - drag.ox) / total) * 2.5;
            vy = ((drag.targetY - drag.oy) / total) * 2.5;
          }
          var MAXV = 5.0, sp2 = Math.sqrt(vx*vx + vy*vy);
          if (sp2 > MAXV) { vx = vx/sp2*MAXV; vy = vy/sp2*MAXV; }
          savePos();
          startInertia(vx, vy);
        } else {
          play();
        }
      } else if (drag) {
        m.classList.remove('pressing');
        if (!drag.moved) play();
      }
      drag = null;
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  });
  m.addEventListener('keydown', function(e){ if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); play(); } });
})();

// 封面标题双击切换全屏（安卓/桌面生效；iOS Safari 无全屏 API，自动静默失效）
  (function(){
    var title = document.getElementById('realTitle');
    if (!title) return;
    var lastTap = 0;
    function toggleFullscreen(){
      var doc = document;
      var isFs = doc.fullscreenElement || doc.webkitFullscreenElement;
      if (isFs){
        if (doc.exitFullscreen) doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen();
      } else {
        var el = doc.documentElement;
        var p = el.requestFullscreen ? el.requestFullscreen()
            : (el.webkitRequestFullscreen ? el.webkitRequestFullscreen() : null);
        if (p && p.catch) p.catch(function(){});
      }
    }
    title.addEventListener('click', function(e){
      var now = Date.now();
      if (now - lastTap <= 320){
        lastTap = 0;
        e.preventDefault();
        toggleFullscreen();
      } else {
        lastTap = now;
      }
    });
  })();
  
/* inline */

  /* spoilerjs 内联开始 */

(function(){
function t(t,e,n){const l="undefined"!=typeof HTMLElement?HTMLElement.prototype:null;for(;t&&t!==l;){const l=Object.getOwnPropertyDescriptor(t,e);if(l&&(!n||l.get))return l;t=Object.getPrototypeOf(t)}}var e,n=(e,n)=>{var l;Object.entries(null!=(l=n.l.t)?l:{}).map((([l,[o]])=>{if(31&o||32&o){const o=e[l],s=t(Object.getPrototypeOf(e),l,!0)||Object.getOwnPropertyDescriptor(e,l);s&&Object.defineProperty(e,l,{get(){return s.get.call(this)},set(t){s.set.call(this,t)},configurable:!0,enumerable:!0}),n.o.has(l)?e[l]=n.o.get(l):void 0!==o&&(e[l]=o)}}))},l=t=>{if(t.__stencil__getHostRef)return t.__stencil__getHostRef()},o=(t,e)=>e in t,s=(t,e)=>(0,console.error)(t,e),i=new Map,r="undefined"!=typeof window?window:{},c=r.HTMLElement||class{},u={i:0,u:"",jmp:t=>t(),raf:t=>requestAnimationFrame(t),ael:(t,e,n,l)=>t.addEventListener(e,n,l),rel:(t,e,n,l)=>t.removeEventListener(e,n,l),ce:(t,e)=>new CustomEvent(t,e)},f=(()=>{try{return!!r.document.adoptedStyleSheets&&(new CSSStyleSheet,"function"==typeof(new CSSStyleSheet).replaceSync)}catch(t){}return!1})(),a=!!f&&(()=>!!r.document&&Object.getOwnPropertyDescriptor(r.document.adoptedStyleSheets,"length").writable)(),d=!1,p=[],h=[],m=(t,e)=>n=>{t.push(n),d||(d=!0,e&&4&u.i?b($):u.raf($))},y=t=>{for(let e=0;e<t.length;e++)try{t[e](performance.now())}catch(t){s(t)}t.length=0},$=()=>{y(p),y(h),(d=p.length>0)&&u.raf($)},b=t=>Promise.resolve(undefined).then(t),v=m(h,!0),w=t=>{const e=new URL(t,u.u);return e.origin!==r.location.origin?e.href:e.pathname},g=t=>u.u=t;function j(){const t=this.attachShadow({mode:"open"});void 0===e&&(e=null),e&&(a?t.adoptedStyleSheets.push(e):t.adoptedStyleSheets=[...t.adoptedStyleSheets,e])}var O,S=new WeakMap,M=t=>"sc-"+t.p,k=t=>"object"==(t=typeof t)||"function"===t,E=(t,e,...n)=>{let l=null,o=null,s=!1,i=!1;const r=[],c=e=>{for(let n=0;n<e.length;n++)l=e[n],Array.isArray(l)?c(l):null!=l&&"boolean"!=typeof l&&((s="function"!=typeof t&&!k(l))&&(l=String(l)),s&&i?r[r.length-1].h+=l:r.push(s?A(null,l):l),i=s)};if(c(n),e){e.key&&(o=e.key);{const t=e.className||e.class;t&&(e.class="object"!=typeof t?t:Object.keys(t).filter((e=>t[e])).join(" "))}}const u=A(t,null);return u.m=e,r.length>0&&(u.$=r),u.v=o,u},A=(t,e)=>({i:0,j:t,h:null!=e?e:null,O:null,$:null,m:null,v:null}),C={},x=(t,e)=>null==t||k(t)?t:4&e?"false"!==t&&(""===t||!!t):2&e?"string"==typeof t?parseFloat(t):"number"==typeof t?t:NaN:t,L=(t,e,n,s,i,c)=>{if(n===s)return;let f=o(t,e),a=e.toLowerCase();if("class"===e){const e=t.classList,l=_(n);let o=_(s);e.remove(...l.filter((t=>t&&!o.includes(t)))),e.add(...o.filter((t=>t&&!l.includes(t))))}else if("style"===e){for(const e in n)s&&null!=s[e]||(e.includes("-")?t.style.removeProperty(e):t.style[e]="");for(const e in s)n&&s[e]===n[e]||(e.includes("-")?t.style.setProperty(e,s[e]):t.style[e]=s[e])}else if("key"===e);else if("ref"===e)s&&G(s,t);else if(t.__lookupSetter__(e)||"o"!==e[0]||"n"!==e[1]){if("a"===e[0]&&e.startsWith("attr:")){const n=e.slice(5);let o;{const e=l(t);if(e&&e.l&&e.l.t){const t=e.l.t[n];t&&t[1]&&(o=t[1])}}return o||(o=n.replace(/([a-z0-9])([A-Z])/g,"$1-$2").toLowerCase()),void(null==s||!1===s?!1===s&&""!==t.getAttribute(o)||t.removeAttribute(o):t.setAttribute(o,!0===s?"":s))}if("p"===e[0]&&e.startsWith("prop:")){const n=e.slice(5);try{t[n]=s}catch(t){}return}{const l=k(s);if((f||l&&null!==s)&&!i)try{if(t.tagName.includes("-"))t[e]!==s&&(t[e]=s);else{const l=null==s?"":s;"list"===e?f=!1:null!=n&&t[e]===l||("function"==typeof t.__lookupSetter__(e)?t[e]=l:t.setAttribute(e,l))}}catch(t){}null==s||!1===s?!1===s&&""!==t.getAttribute(e)||t.removeAttribute(e):(!f||4&c||i)&&!l&&1===t.nodeType&&t.setAttribute(e,s=!0===s?"":s)}}else if(e="-"===e[2]?e.slice(3):o(r,a)?a.slice(2):a[2]+e.slice(3),n||s){const l=e.endsWith(D);e=e.replace(H,""),n&&u.rel(t,e,n,l),s&&u.ael(t,e,s,l)}},N=/\s/,_=t=>("object"==typeof t&&t&&"baseVal"in t&&(t=t.baseVal),t&&"string"==typeof t?t.split(N):[]),D="Capture",H=new RegExp(D+"$"),P=(t,e,n)=>{const l=11===e.O.nodeType&&e.O.host?e.O.host:e.O,o=t&&t.m||{},s=e.m||{};for(const t of R(Object.keys(o)))t in s||L(l,t,o[t],void 0,n,e.i);for(const t of R(Object.keys(s)))L(l,t,o[t],s[t],n,e.i)};function R(t){return t.includes("ref")?[...t.filter((t=>"ref"!==t)),"ref"]:t}var U=!1,W=!1,F=[],V=[],q=(t,e,n)=>{const l=e.$[n];let o,s,i=0;if(!r.document)throw new Error("You are trying to render a Stencil component in an environment that doesn't support the DOM.");if(o=l.O=r.document.createElement(l.j),P(null,l,W),l.$){const e="template"===l.j?o.content:o;for(i=0;i<l.$.length;++i)s=q(t,l,i),s&&e.appendChild(s)}return o["s-hn"]=O,o},z=(t,e,n,l,o,s)=>{let i,r=t;for(r.shadowRoot&&r.tagName===O&&(r=r.shadowRoot),"template"===n.j&&(r=r.content);o<=s;++o)l[o]&&(i=q(null,n,o),i&&(l[o].O=i,I(r,i,e)))},T=(t,e,n)=>{for(let l=e;l<=n;++l){const e=t[l];if(e){const t=e.O;B(e),t&&t.remove()}}},Y=(t,e,n=!1)=>t.j===e.j&&(n?(n&&!t.v&&e.v&&(t.v=e.v),!0):t.v===e.v),Z=(t,e,n=!1)=>{const l=e.O=t.O,o=t.$,s=e.$;"slot"!==e.j||U||t.S!==e.S&&(e.O["s-sn"]=e.S||"",(t=>{u.i|=1;const e=t.closest(O.toLowerCase());if(null!=e){const n=Array.from(e.__childNodes||e.childNodes).find((t=>t["s-cr"])),l=Array.from(t.__childNodes||t.childNodes);for(const t of n?l.reverse():l)null!=t["s-sh"]&&(I(e,t,null!=n?n:null),t["s-sh"]=void 0)}u.i&=-2})(e.O.parentElement)),P(t,e,W),null!==o&&null!==s?((t,e,n,l,o=!1)=>{let s,i,r=0,c=0,u=0,f=0,a=e.length-1,d=e[0],p=e[a],h=l.length-1,m=l[0],y=l[h];const $="template"===n.j?t.content:t;for(;r<=a&&c<=h;)if(null==d)d=e[++r];else if(null==p)p=e[--a];else if(null==m)m=l[++c];else if(null==y)y=l[--h];else if(Y(d,m,o))Z(d,m,o),d=e[++r],m=l[++c];else if(Y(p,y,o))Z(p,y,o),p=e[--a],y=l[--h];else if(Y(d,y,o))Z(d,y,o),I($,d.O,p.O.nextSibling),d=e[++r],y=l[--h];else if(Y(p,m,o))Z(p,m,o),I($,p.O,d.O),p=e[--a],m=l[++c];else{for(u=-1,f=r;f<=a;++f)if(e[f]&&null!==e[f].v&&e[f].v===m.v){u=f;break}u>=0?(i=e[u],i.j!==m.j?s=q(e&&e[c],n,u):(Z(i,m,o),e[u]=void 0,s=i.O),m=l[++c]):(s=q(e&&e[c],n,c),m=l[++c]),s&&I(d.O.parentNode,s,d.O)}r>a?z(t,null==l[h+1]?null:l[h+1].O,n,l,c,h):c>h&&T(e,r,a)})(l,o,e,s,n):null!==s?z(l,null,e,s,0,s.length-1):!n&&null!==o&&T(o,0,o.length-1)},B=t=>{t.m&&t.m.ref&&F.push((()=>t.m.ref(null))),t.$&&t.$.map(B)},G=(t,e)=>{V.push((()=>t(e)))},I=(t,e,n)=>t.__insertBefore?t.__insertBefore(e,n):null==t?void 0:t.insertBefore(e,n),J=(t,e,n=!1)=>{const l=t.$hostElement$,o=t.l,s=t.M||A(null,null);var i;const r=(i=e)&&i.j===C?e:E(null,null,e);if(O=l.tagName,n&&r.m)for(const t of Object.keys(r.m))l.hasAttribute(t)&&!["key","ref","style","class"].includes(t)&&(r.m[t]=l[t]);r.j=null,r.i|=4,t.M=r,r.O=s.O=l.shadowRoot||l,U=!(!(1&o.i)||128&o.i),Z(s,r,n),F.forEach((t=>t())),F.length=0,V.forEach((t=>t())),V.length=0},K=(t,e)=>{if(e&&!t.k&&e["s-p"]){const n=e["s-p"].push(new Promise((l=>t.k=()=>{e["s-p"].splice(n-1,1),l()})))}},Q=(t,e)=>{if(t.i|=16,4&t.i)return void(t.i|=512);K(t,t.A);const n=()=>X(t,e);if(!e)return v(n);queueMicrotask((()=>{n()}))},X=(t,e)=>{const n=t.$hostElement$,l=n;if(!l)throw new Error(`Can't render component <${n.tagName.toLowerCase()} /> with invalid Stencil runtime! Make sure this imported component is compiled with a \`externalRuntime: true\` flag. For more information, please refer to https://stenciljs.com/docs/custom-elements#externalruntime`);let o;return o=it(l,e?"componentWillLoad":"componentWillUpdate",void 0,n),o=tt(o,(()=>it(l,"componentWillRender",void 0,n))),tt(o,(()=>nt(t,l,e)))},tt=(t,e)=>et(t)?t.then(e).catch((t=>{console.error(t),e()})):e(),et=t=>t instanceof Promise||t&&t.then&&"function"==typeof t.then,nt=async(t,e,n)=>{var l;const o=t.$hostElement$,s=o["s-rc"];n&&(t=>{const e=t.l,n=t.$hostElement$,l=e.i,o=((t,e)=>{var n,l,o;const s=M(e),c=i.get(s);if(!r.document)return s;if(t=11===t.nodeType?t:r.document,c)if("string"==typeof c){let o,i=S.get(t=t.head||t);if(i||S.set(t,i=new Set),!i.has(s)){o=r.document.createElement("style"),o.textContent=c;const d=null!=(n=u.C)?n:function(){var t,e,n;return null!=(n=null==(e=null==(t=r.document.head)?void 0:t.querySelector('meta[name="csp-nonce"]'))?void 0:e.getAttribute("content"))?n:void 0}();if(null!=d&&o.setAttribute("nonce",d),!(1&e.i))if("HEAD"===t.nodeName){const e=t.querySelectorAll("link[rel=preconnect]"),n=e.length>0?e[e.length-1].nextSibling:t.querySelector("style");t.insertBefore(o,(null==n?void 0:n.parentNode)===t?n:null)}else if("host"in t)if(f){const e=new(null!=(l=t.defaultView)?l:t.ownerDocument.defaultView).CSSStyleSheet;e.replaceSync(c),a?t.adoptedStyleSheets.unshift(e):t.adoptedStyleSheets=[e,...t.adoptedStyleSheets]}else{const e=t.querySelector("style");e?e.textContent=c+e.textContent:t.prepend(o)}else t.append(o);1&e.i&&t.insertBefore(o,null),4&e.i&&(o.textContent+="slot-fb{display:contents}slot-fb[hidden]{display:none}"),i&&i.add(s)}}else{let e=S.get(t);if(e||S.set(t,e=new Set),!e.has(s)){const n=null!=(o=t.defaultView)?o:t.ownerDocument.defaultView;let l;if(c.constructor===n.CSSStyleSheet)l=c;else{l=new n.CSSStyleSheet;for(let t=0;t<c.cssRules.length;t++)l.insertRule(c.cssRules[t].cssText,t)}a?t.adoptedStyleSheets.push(l):t.adoptedStyleSheets=[...t.adoptedStyleSheets,l],e.add(s)}}return s})(n.shadowRoot?n.shadowRoot:n.getRootNode(),e);10&l&&(n["s-sc"]=o,n.classList.add(o+"-h"))})(t);lt(t,e,o,n),s&&(s.map((t=>t())),o["s-rc"]=void 0);{const e=null!=(l=o["s-p"])?l:[],n=()=>ot(t);0===e.length?n():(Promise.all(e).then(n).catch(n),t.i|=4,e.length=0)}},lt=(t,e,n,l)=>{try{e=e.render(),t.i&=-17,t.i|=2,J(t,e,l)}catch(e){s(e,t.$hostElement$)}return null},ot=t=>{const e=t.$hostElement$,n=e,l=t.A;it(n,"componentDidRender",void 0,e),64&t.i?it(n,"componentDidUpdate",void 0,e):(t.i|=64,rt(e),it(n,"componentDidLoad",void 0,e),t.L(e),l||st()),t.k&&(t.k(),t.k=void 0),512&t.i&&b((()=>Q(t,!1))),t.i&=-517},st=()=>{b((()=>(t=>{const e=u.ce("appload",{detail:{namespace:"spoilerjs"}});return t.dispatchEvent(e),e})(r)))},it=(t,e,n,l)=>{if(t&&t[e])try{return t[e](n)}catch(t){s(t,l)}},rt=t=>t.classList.add("hydrated"),ct=(t,e,n,o)=>{const s=l(t);if(!s)return;const i=t,r=s.o.get(e),c=s.i,u=i;n=x(n,o.t[e][0]);const f=Number.isNaN(r)&&Number.isNaN(n);if(n!==r&&!f&&(s.o.set(e,n),2&c)){if(u.componentShouldUpdate&&!1===u.componentShouldUpdate(n,r,e)&&!(16&c))return;16&c||Q(s,!1)}},ut=(e,n)=>{var o,s;const i=e.prototype;if(n.t){const r=Object.entries(null!=(o=n.t)?o:{});r.map((([e,[o]])=>{if(31&o||32&o){const{get:s,set:r}=t(i,e)||{};s&&(n.t[e][0]|=2048),r&&(n.t[e][0]|=4096),Object.defineProperty(i,e,{get(){return s?s.apply(this):(t=e,l(this).o.get(t));var t},configurable:!0,enumerable:!0}),Object.defineProperty(i,e,{set(t){const s=l(this);if(s){if(r)return void 0===(32&o?this[e]:s.$hostElement$[e])&&s.o.get(e)&&(t=s.o.get(e)),r.apply(this,[x(t,o)]),void ct(this,e,t=32&o?this[e]:s.$hostElement$[e],n);ct(this,e,t,n)}}})}}));{const t=new Map;i.attributeChangedCallback=function(e,o,s){u.jmp((()=>{var c;const u=t.get(e),f=l(this);if(this.hasOwnProperty(u),i.hasOwnProperty(u)&&"number"==typeof this[u]&&this[u]==s)return;if(null==u){const t=null==f?void 0:f.i;if(f&&t&&!(8&t)&&s!==o){const l=this,i=null==(c=n.N)?void 0:c[e];null==i||i.forEach((n=>{const[[i,r]]=Object.entries(n);null!=l[i]&&(128&t||1&r)&&l[i].call(l,s,o,e)}))}return}const a=r.find((([t])=>t===u)),d=a&&4&a[1][0],p=d&&null===s&&void 0===this[u];d&&(s=null!==s&&"false"!==s);const h=Object.getOwnPropertyDescriptor(i,u);p||s==this[u]||h.get&&!h.set||(this[u]=s)}))},e.observedAttributes=Array.from(new Set([...Object.keys(null!=(s=n.N)?s:{}),...r.filter((([t,e])=>31&e[0])).map((([e,n])=>{const l=n[1]||e;return t.set(l,e),l}))]))}}return e},ft=(t,e)=>{const o={i:e[0],p:e[1]};try{o.t=e[2];const r=t.prototype.connectedCallback,c=t.prototype.disconnectedCallback;return Object.assign(t.prototype,{__hasHostListenerAttached:!1,__registerHost(){((t,e)=>{const l={i:0,$hostElement$:t,l:e,o:new Map,_:new Map};l.D=new Promise((t=>l.L=t)),t["s-p"]=[],t["s-rc"]=[];const o=l;t.__stencil__getHostRef=()=>o,512&e.i&&n(t,l)})(this,o)},connectedCallback(){if(!this.__hasHostListenerAttached){if(!l(this))return;this.__hasHostListenerAttached=!0}(t=>{if(!(1&u.i)){const e=l(t);if(!e)return;const n=e.l,o=()=>{};if(1&e.i)(null==e?void 0:e.H)||(null==e?void 0:e.D)&&e.D.then((()=>{}));else{e.i|=1;{let n=t;for(;n=n.parentNode||n.host;)if(n["s-p"]){K(e,e.A=n);break}}n.t&&Object.entries(n.t).map((([e,[n]])=>{if(31&n&&Object.prototype.hasOwnProperty.call(t,e)){const n=t[e];delete t[e],t[e]=n}})),(async(t,e,n)=>{let l;try{if(!(32&e.i)&&(e.i|=32,l=t.constructor,customElements.whenDefined(t.localName).then((()=>e.i|=128)),l&&l.style)){let t;"string"==typeof l.style&&(t=l.style);const e=M(n);if(!i.has(e)){const l=()=>{};((t,e,n)=>{let l=i.get(t);f&&n?(l=l||new CSSStyleSheet,"string"==typeof l?l=e:l.replaceSync(e)):l=e,i.set(t,l)})(e,t,!!(1&n.i)),l()}}const o=e.A,s=()=>Q(e,!0);o&&o["s-rc"]?o["s-rc"].push(s):s()}catch(n){s(n,t),e.k&&(e.k(),e.k=void 0),e.L&&e.L(t)}})(t,e,n)}o()}})(this),r&&r.call(this)},disconnectedCallback(){(async t=>{1&u.i||l(t),S.has(t)&&S.delete(t),t.shadowRoot&&S.has(t.shadowRoot)&&S.delete(t.shadowRoot)})(this),c&&c.call(this)},__attachShadow(){if(this.shadowRoot){if("open"!==this.shadowRoot.mode)throw new Error(`Unable to re-use existing shadow root for ${o.p}! Mode is set to ${this.shadowRoot.mode} but Stencil only supports open shadow roots.`)}else j.call(this,o)}}),Object.defineProperty(t,"is",{value:o.p,configurable:!0}),ut(t,o)}catch(e){return s(e),t}},at=t=>u.C=t,dt=t=>Object.assign(u,t),pt=new WeakMap;function ht(t,e){let n=pt.get(e);n||(n={i:0,l:{i:0,p:e.tagName},$hostElement$:e},pt.set(e,n)),J(n,t)}function mt(t){return t}window.__spoilerjs_dep={H:c,a:at,b:dt,g:w,h:E,p:ft,r:ht,s:g,t:mt};
})();
(function(){
const __dep=window.__spoilerjs_dep;const t=__dep.t,i=__dep.p,s=__dep.H,e=__dep.h;class h{particles=[];config;width;height;spawningEnabled=!0;particleSizes=[{width:1,height:1},{width:1,height:2},{width:2,height:1},{width:2,height:2}];constructor(t,i,s){this.config=t,this.width=i,this.height=s,this.initializeParticles()}updateDimensions(t,i){this.width=t,this.height=i}initializeParticles(){const t=Math.ceil(.5*Math.ceil(this.width*this.height/100*this.config.density));for(let i=0;i<t;i++){const t=this.createParticle();t.life=Math.random()*t.maxLife,this.particles.push(t)}}createParticle(){const t=this.particleSizes[Math.floor(Math.random()*this.particleSizes.length)],i=this.config.scale,s=t.width*i,e=t.height*i,h=this.width-s-2,n=this.height-e-2,o=2+Math.random()*Math.max(0,h-2),a=2+Math.random()*Math.max(0,n-2),r=Math.random()*(this.config.maxVelocity-this.config.minVelocity)+this.config.minVelocity,l=Math.random()*Math.PI*2,c=Math.cos(l)*r,d=Math.sin(l)*r,u=.5*this.config.particleLifetime,p=1.5*this.config.particleLifetime,m=Math.random()*(p-u)+u;return{x:o,y:a,vx:c,vy:d,width:s,height:e,life:m,maxLife:m,alpha:0,maxAlpha:Math.random()<.5?1:.3+.3*Math.random()}}update(){const t=Math.ceil(this.width*this.height/100*this.config.density);for(let t=this.particles.length-1;t>=0;t--){const i=this.particles[t];i.x+=i.vx,i.y+=i.vy,i.life--;const s=.2*i.maxLife,e=.2*i.maxLife;i.alpha=i.life>i.maxLife-s?(i.maxLife-i.life)/s*i.maxAlpha:i.life<e?i.life/e*i.maxAlpha:i.maxAlpha;const h=.5*Math.max(this.width,this.height);(i.life<=0||i.x<-h||i.x>this.width+h||i.y<-h||i.y>this.height+h)&&this.particles.splice(t,1)}if(this.spawningEnabled)for(;this.particles.length<t;)this.particles.push(this.createParticle())}draw(t){t.fillStyle=this.config.textColor,this.particles.forEach((i=>{i.alpha>0&&(t.globalAlpha=i.alpha,t.fillRect(Math.round(i.x),Math.round(i.y),Math.ceil(i.width),Math.ceil(i.height)))})),t.globalAlpha=1}stopSpawning(){this.spawningEnabled=!1}hasParticles(){return this.particles.length>0}getMaxParticleLifetime(){if(0===this.particles.length)return 0;let t=0;for(const i of this.particles)i.life>t&&(t=i.life);return t}getParticles(){return this.particles}clear(){this.particles=[]}}const n=i(class extends s{constructor(t){super(),!1!==t&&this.__registerHost(),this.__attachShadow()}get el(){return this}scale=1;minVelocity=.01;maxVelocity=.05;particleLifetime=40;density=8;revealDuration=300;spawnStopDelay=0;monitorPosition=!1;fps=60;revealing=!1;revealed=!1;canvases=[];contexts=[];particleManagers=[];animationFrameId=null;textColor="#000000";slotElement;containerDiv;resizeObserver;scrollHandler;resizeHandler;updateDebounceTimer=null;setupDebounceTimer=null;dpr=window.devicePixelRatio||1;lastKnownWidth=0;lastKnownHeight=0;positionMonitorId=null;isMonitoringPosition=!1;lastFrameTime=0;frameInterval=1e3/60;componentDidLoad(){this.frameInterval=1e3/Math.max(1,this.fps),this.setupSpoiler(),this.resizeObserver=new ResizeObserver((t=>{if(!this.revealed)for(const i of t){const t=i.contentRect.width,s=i.contentRect.height;t===this.lastKnownWidth&&s===this.lastKnownHeight||(this.lastKnownWidth=t,this.lastKnownHeight=s,this.handleSizeChange())}})),this.resizeObserver.observe(this.containerDiv),this.scrollHandler=()=>{this.revealed||this.debouncedUpdateCanvasPositions()},this.resizeHandler=()=>{this.revealed||this.handleSizeChange()},window.addEventListener("scroll",this.scrollHandler,{passive:!0}),window.addEventListener("resize",this.resizeHandler,{passive:!0}),this.monitorPosition&&this.startPositionMonitoring()}disconnectedCallback(){this.cleanup(),this.stopPositionMonitoring(),this.resizeObserver&&this.resizeObserver.disconnect(),null!==this.updateDebounceTimer&&clearTimeout(this.updateDebounceTimer),null!==this.setupDebounceTimer&&clearTimeout(this.setupDebounceTimer),window.removeEventListener("scroll",this.scrollHandler),window.removeEventListener("resize",this.resizeHandler)}cleanup(){null!==this.animationFrameId&&(cancelAnimationFrame(this.animationFrameId),this.animationFrameId=null),this.canvases.forEach((t=>{t.parentNode&&t.parentNode.removeChild(t)})),this.canvases=[],this.contexts=[],this.particleManagers=[]}handleSizeChange(){null!==this.setupDebounceTimer&&clearTimeout(this.setupDebounceTimer),this.setupDebounceTimer=window.setTimeout((()=>{this.setupSpoiler(),this.setupDebounceTimer=null}),50)}startPositionMonitoring(){this.isMonitoringPosition||(this.isMonitoringPosition=!0,this.monitorPositionLoop())}stopPositionMonitoring(){this.isMonitoringPosition=!1,null!==this.positionMonitorId&&(cancelAnimationFrame(this.positionMonitorId),this.positionMonitorId=null)}monitorPositionLoop=()=>{this.isMonitoringPosition&&!this.revealed?(this.updateCanvasPositions(),this.positionMonitorId=requestAnimationFrame(this.monitorPositionLoop)):this.positionMonitorId=null};debouncedUpdateCanvasPositions(){null!==this.updateDebounceTimer&&clearTimeout(this.updateDebounceTimer),this.updateDebounceTimer=window.setTimeout((()=>{this.updateCanvasPositions(),this.updateDebounceTimer=null}),16)}setupSpoiler(){this.cleanup();const t=window.getComputedStyle(this.el);this.textColor=t.color;const i=this.getTextBoundingBoxes();if(0===i.length)return;const s=this.containerDiv.getBoundingClientRect();this.lastKnownWidth=s.width,this.lastKnownHeight=s.height;const e={scale:this.scale,minVelocity:this.minVelocity,maxVelocity:this.maxVelocity,particleLifetime:this.particleLifetime,density:this.density,textColor:this.textColor};i.forEach((t=>{const i=document.createElement("canvas");i.width=t.width*this.dpr,i.height=t.height*this.dpr,i.style.width=t.width+"px",i.style.height=t.height+"px",i.style.position="absolute",i.style.left=t.x+"px",i.style.top=t.y+"px",i.style.pointerEvents="none",i.style.zIndex="1",this.containerDiv.appendChild(i);const s=i.getContext("2d",{alpha:!0});if(!s)return console.error("Failed to get 2D context for spoiler canvas"),void i.remove();s.scale(this.dpr,this.dpr),this.canvases.push(i),this.contexts.push(s);const n=new h(e,t.width,t.height);this.particleManagers.push(n)})),this.particleManagers.forEach(((t,i)=>{t.update();t.draw(this.contexts[i])}))}updateCanvasPositions(){const t=this.getTextBoundingBoxes(),i=Math.min(t.length,this.canvases.length);for(let s=0;s<i;s++){const i=this.canvases[s],e=parseFloat(i.style.left),h=parseFloat(i.style.top);(Math.abs(t[s].x-e)>.5||Math.abs(t[s].y-h)>.5)&&(i.style.left=t[s].x+"px",i.style.top=t[s].y+"px")}}getCanvasOrigin(){const t=document.createElement("span");t.style.position="absolute",t.style.left="0",t.style.top="0",t.style.width="0",t.style.height="0",t.style.pointerEvents="none",this.containerDiv.appendChild(t);const i=t.getBoundingClientRect();return t.remove(),{x:i.left,y:i.top}}getTextBoundingBoxes(){const t=[],i=this.slotElement.assignedNodes();if(0===i.length)return t;const s=document.createRange(),e=this.getCanvasOrigin(),h=i=>{for(let s=0;s<i.length;s++){const h=i[s];h.width>0&&h.height>0&&t.push({x:h.left-e.x,y:h.top-e.y,width:h.width,height:h.height})}};return i.forEach((t=>{t.nodeType===Node.TEXT_NODE?(s.selectNodeContents(t),h(s.getClientRects())):t.nodeType===Node.ELEMENT_NODE&&h(t.getClientRects())})),t}animate=(t=0)=>{if(this.revealed)return;const i=t-this.lastFrameTime;if(i<this.frameInterval)return void(this.animationFrameId=requestAnimationFrame(this.animate));this.lastFrameTime=t-i%this.frameInterval;const s=this.particleManagers.every((t=>!t.hasParticles()));if(this.revealing&&s)return this.revealed=!0,this.stopPositionMonitoring(),this.cleanup(),void this.canvases.forEach((t=>t.remove()));this.particleManagers.forEach(((t,i)=>{const s=this.contexts[i],e=this.canvases[i];s.clearRect(0,0,e.width/this.dpr,e.height/this.dpr),t.update(),t.draw(s)})),this.animationFrameId=requestAnimationFrame(this.animate)};handleClick=()=>{this.revealed||this.revealing||(this.revealing=!0,this.animate(),setTimeout((()=>{this.particleManagers.forEach((t=>{t.stopSpawning()}))}),this.spawnStopDelay))};handleKeyDown=t=>{"Enter"!==t.key&&" "!==t.key||(t.preventDefault(),this.handleClick())};render(){return e("div",{key:"725c48caf1e327b1736eb4b8e397a73f746a2441",ref:t=>this.containerDiv=t,class:this.revealed?"revealed":this.revealing?"revealing":"hidden",style:this.revealing?{"--reveal-duration":this.revealDuration+"ms"}:{},onClick:this.handleClick,onKeyDown:this.handleKeyDown,role:"button",tabindex:this.revealed?-1:0,"aria-label":this.revealed?void 0:"Click to reveal spoiler","aria-pressed":this.revealed},e("slot",{key:"f0a60d3c19d075ad0fcce82ba12461792d679542",ref:t=>this.slotElement=t}))}static get style(){return":host{display:inline}div{position:relative;display:inline;cursor:pointer;user-select:none}div.hidden{color:transparent;text-shadow:none}div.revealing{cursor:pointer;user-select:none;animation:fadeInText var(--reveal-duration, 600ms) ease-out forwards}div.revealed{color:inherit;cursor:inherit;user-select:text}@keyframes fadeInText{from{color:transparent}to{color:inherit}}"}},[769,"spoiler-span",{scale:[2],minVelocity:[2,"min-velocity"],maxVelocity:[2,"max-velocity"],particleLifetime:[2,"particle-lifetime"],density:[2],revealDuration:[2,"reveal-duration"],spawnStopDelay:[2,"spawn-stop-delay"],monitorPosition:[4,"monitor-position"],fps:[2],revealing:[32],revealed:[32]}]);function o(){"undefined"!=typeof customElements&&["spoiler-span"].forEach((i=>{"spoiler-span"===i&&(customElements.get(t(i))||customElements.define(t(i),n))}))}o();const a=n,r=o;
})();

  /* spoilerjs 内联结束 */
  
/* inline */

  (function(){
    const BLUR_DENSITY = "12";
    const BLUR_SCALE = "1.5";

    function blurSingleCn(para){
      const existing = para.querySelector("spoiler-span");
      // 如果有 spoiler-span 且还没揭示，说明还在模糊状态，不处理
      if (existing && !existing.revealed) return;
      // 已揭示的 spoiler-span，取里面的内容
      const html = existing ? existing.innerHTML : para.innerHTML;
      para.style.transition = "opacity .3s ease";
      para.style.opacity = "0";
      setTimeout(() => {
        para.innerHTML = "<spoiler-span density=\"" + BLUR_DENSITY + "\" scale=\"" + BLUR_SCALE + "\">" + html + "</spoiler-span>";
        para.style.opacity = "0";
        requestAnimationFrame(() => { para.style.opacity = "1"; });
        setTimeout(() => {
          para.style.transition = "";
          para.style.opacity = "";
        }, 300);
      }, 300);
    }

    function blurAllCn(sec){
      const cnParas = sec.querySelectorAll("article.cn .para, .dual > .para.cn, .para-pair article.cn .para");
      cnParas.forEach(blurSingleCn);
      sec.dataset.cnBlurred = "true";
    }

    function showAllCn(sec){
      const spoilers = sec.querySelectorAll("spoiler-span");
      spoilers.forEach(s => {
        const parent = s.parentNode;
        if (!parent) return;
        parent.style.transition = "opacity .3s ease";
        parent.style.opacity = "0";
        setTimeout(() => {
          const html = s.innerHTML;
          parent.innerHTML = html;
          parent.style.opacity = "0";
          requestAnimationFrame(() => { parent.style.opacity = "1"; });
          setTimeout(() => {
            parent.style.transition = "";
            parent.style.opacity = "";
          }, 300);
        }, 300);
      });
      sec.dataset.cnBlurred = "false";
    }

    function initCnBlur(sec){
      if (!sec) return;
      if (sec.id === "view-home" || sec.id === "view-catalog-high" || sec.id === "view-catalog-primary") return;
      const title = sec.querySelector("header h1");
      if (!title || title._blurBound) return;
      title._blurBound = true;
      title.style.cursor = "pointer";
      title.style.userSelect = "none";
      title.addEventListener("click", function(e){
        if (e.detail >= 2) return;
        const isBlurred = sec.dataset.cnBlurred === "true";
        if (isBlurred) showAllCn(sec);
        else blurAllCn(sec);
      });
      // 给每个中文段落添加点击事件：状态机切换
      // shown（无spoiler）→ 模糊 | blurred（revealed=false）→ 让spoiler自己揭示 | revealed（revealed=true）→ 重新模糊
      const cnParas = sec.querySelectorAll("article.cn .para, .dual > .para.cn, .para-pair article.cn .para");
      cnParas.forEach(para => {
        if (para._toggleBound) return;
        para._toggleBound = true;
        para.style.cursor = "pointer";
        para.addEventListener("click", function(e){
          const spoiler = para.querySelector("spoiler-span");
          if (!spoiler) {
            // shown → 模糊
            blurSingleCn(para);
          } else if (!spoiler.revealed) {
            // blurred → 不处理，让 spoiler-span 自己处理揭示（点击事件在shadow DOM内的div上）
            return;
          } else {
            // revealed → 重新模糊
            blurSingleCn(para);
          }
        });
      });
    }

    window.__initCnBlur = initCnBlur;
    document.addEventListener("DOMContentLoaded", function(){
      document.querySelectorAll("section.view").forEach(initCnBlur);
    });
  })();
  
/* inline */

  /* ===== 隐藏玩法交互指南 ===== */
  const GUIDES = [
    {iconBg:'linear-gradient(135deg,#9B8EA8,#847894)',illBg:'linear-gradient(135deg,#E8E4ED,#DED8E6)',icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',intent:'提问模式',action:'点击文章标题',desc:'点击文章页的英文大标题，所有中文翻译被粒子模糊遮住。先自己读英文想意思，再逐段揭示。',illus:'<svg viewBox="0 0 240 100"><text x="120" y="28" text-anchor="middle" font-size="15" fill="#2c3e2d" font-family="Georgia" font-style="italic">Article Title</text><line x1="50" y1="38" x2="190" y2="38" stroke="#ccc" stroke-width="1"/><rect x="50" y="50" width="140" height="35" rx="8" fill="#D0C8DC"/><filter id="blurA"><feGaussianBlur stdDeviation="3.5"/></filter><rect x="50" y="50" width="140" height="35" rx="8" fill="#999" filter="url(#blurA)" opacity=".5"/></svg>'},
    {iconBg:'linear-gradient(135deg,#8A9BB0,#73859C)',illBg:'linear-gradient(135deg,#E4E8ED,#D8DEE6)',icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',intent:'逐段揭示翻译',action:'点击中文翻译',desc:'模糊状态下点击某段中文可单独揭示；再次点击已揭示的段落可重新模糊，方便反复自测。',illus:'<svg viewBox="0 0 240 100"><rect x="25" y="20" width="80" height="60" rx="10" fill="#fff" stroke="#8A9BB0" stroke-width="1.5"/><text x="65" y="55" text-anchor="middle" font-size="12" fill="#2c3e2d">翻译内容</text><rect x="135" y="20" width="80" height="60" rx="10" fill="#CCD4DC"/><filter id="blurB"><feGaussianBlur stdDeviation="4"/></filter><rect x="135" y="20" width="80" height="60" rx="10" fill="#999" filter="url(#blurB)" opacity=".45"/><text x="120" y="92" text-anchor="middle" font-size="10" fill="#888">点击切换 揭示 / 模糊</text></svg>'},
    {iconBg:'linear-gradient(135deg,#8FA89A,#779080)',illBg:'linear-gradient(135deg,#E4EDE6,#D8E4DA)',icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>',intent:'切换阅读主题',action:'长按页面背景',desc:'在任意页面长按空白背景区域，在多种配色主题间循环切换，找到最适合你阅读环境的风格。',illus:'<svg viewBox="0 0 240 100"><rect x="15" y="20" width="50" height="60" rx="8" fill="#f5f0e8" stroke="#bbb"/><rect x="75" y="20" width="50" height="60" rx="8" fill="#2c3e2d" stroke="#444"/><rect x="135" y="20" width="50" height="60" rx="8" fill="#e8dcc8" stroke="#bbb"/><rect x="195" y="20" width="30" height="60" rx="8" fill="#d4e4d4" stroke="#bbb"/><text x="120" y="92" text-anchor="middle" font-size="10" fill="#888">长按背景切换主题</text></svg>'},
    {iconBg:'linear-gradient(135deg,#B8A088,#A08868)',illBg:'linear-gradient(135deg,#EDE8E0,#E4DDD0)',icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>',intent:'全屏沉浸阅读',action:'双击封面标题',desc:'在文章封面页双击大标题，进入全屏模式，隐藏所有干扰元素，专注阅读本身。',illus:'<svg viewBox="0 0 240 100"><rect x="30" y="15" width="180" height="70" rx="8" fill="#fff" stroke="#B8A088" stroke-width="1.5"/><text x="120" y="45" text-anchor="middle" font-size="14" fill="#2c3e2d" font-family="Georgia" font-style="italic">双击标题</text><text x="120" y="68" text-anchor="middle" font-size="11" fill="#999">→ 全屏沉浸模式</text><circle cx="120" cy="28" r="3" fill="#B8A088"/></svg>'},
    {iconBg:'linear-gradient(135deg,#88A8A8,#709090)',illBg:'linear-gradient(135deg,#E0EDED,#D4E4E4)',icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>',intent:'返回上一级',action:'双击空白处',desc:'在文章阅读页双击页面空白区域，即可快速返回封面目录，无需寻找返回按钮。',illus:'<svg viewBox="0 0 240 100"><rect x="20" y="22" width="70" height="56" rx="10" fill="#f5f0e8" stroke="#ccc"/><text x="55" y="55" text-anchor="middle" font-size="11" fill="#999">文章页</text><path d="M105 50 L135 50" stroke="#709090" stroke-width="2.5" marker-end="url(#arrC)"/><defs><marker id="arrC" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto"><path d="M0,0 L0,6 L9,3 z" fill="#709090"/></marker></defs><rect x="150" y="22" width="70" height="56" rx="10" fill="#fff" stroke="#709090" stroke-width="1.5"/><text x="185" y="55" text-anchor="middle" font-size="11" fill="#2c3e2d">封面目录</text><text x="120" y="92" text-anchor="middle" font-size="10" fill="#888">双击空白快速返回</text></svg>'},
    {iconBg:'linear-gradient(135deg,#B89B9B,#A08080)',illBg:'linear-gradient(135deg,#EDE4E4,#E4D8D8)',icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>',intent:'听单词发音',action:'长按任意单词',desc:'长按文章中的任意单词，弹出气泡并自动播放标准发音（男声/女声），帮你纠正发音。',illus:'<svg viewBox="0 0 240 100"><text x="55" y="58" font-size="18" fill="#2c3e2d" font-family="Georgia">important</text><rect x="40" y="35" width="100" height="32" rx="8" fill="#B89B9B" opacity=".2"/><circle cx="185" cy="50" r="20" fill="#A08080"/><path d="M178 43v14l10-7z" fill="#fff"/></svg>'},
    {iconBg:'linear-gradient(135deg,#B0A888,#989068)',illBg:'linear-gradient(135deg,#EDEAE0,#E4E0D0)',icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>',intent:'听整段朗读',action:'点击段落序号',desc:'点击段落左侧的数字序号，连续播放该段落所有句子的音频，适合整段精听和跟读模仿。',illus:'<svg viewBox="0 0 240 100"><circle cx="32" cy="50" r="16" fill="#989068"/><text x="32" y="56" text-anchor="middle" font-size="15" fill="#fff" font-weight="bold">1</text><rect x="58" y="30" width="150" height="8" rx="4" fill="#D4D0C0"/><rect x="58" y="46" width="125" height="8" rx="4" fill="#D4D0C0"/><rect x="58" y="62" width="100" height="8" rx="4" fill="#D4D0C0"/><text x="120" y="90" text-anchor="middle" font-size="10" fill="#888">点击序号播放整段</text></svg>'},
    {iconBg:'linear-gradient(135deg,#88A0A8,#708890)',illBg:'linear-gradient(135deg,#E0E8ED,#D4DEE4)',icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="6 3 20 12 6 21 6 3"/></svg>',intent:'听句子朗读',action:'点击英文句子',desc:'点击文章中的任意英文句子，即可播放该句对应的真人录音音频。边听边看，训练语感和听力。',illus:'<svg viewBox="0 0 240 100"><rect x="20" y="25" width="140" height="50" rx="10" fill="#fff" stroke="#88A0A8" stroke-width="1.5" stroke-dasharray="5 3"/><text x="40" y="55" font-size="14" fill="#2c3e2d" font-family="Georgia">Click to play...</text><circle cx="200" cy="50" r="22" fill="#708890"/><polygon points="192,40 192,60 210,50" fill="#fff"/></svg>'}
  ];

  let guideCurrent = 0;
  let guideTouchStartX = 0;

  function renderGuideCards(){
    const stack = document.getElementById('guideCardStack');
    const dots = document.getElementById('guideDots');
    stack.innerHTML = GUIDES.map((g,i)=>`
      <div class="guide-card" data-idx="${i}">
        <span class="guide-counter">${i+1} / ${GUIDES.length}</span>
        <div class="card-icon" style="background:${g.iconBg}">${g.icon}</div>
        <div class="card-intent">${g.intent}</div>
        <div class="card-action">${g.action}</div>
        <div class="card-desc">${g.desc}</div>
        <div class="card-illustration" style="background:${g.illBg}">${g.illus}</div>
      </div>
    `).join('');
    dots.innerHTML = GUIDES.map((_,i)=>`<div class="dot${i===0?' active':''}" onclick="goToGuideCard(${i})"></div>`).join('');
    updateGuideCards();
  }

  function updateGuideCards(){
    document.querySelectorAll('.guide-card').forEach((card,i)=>{
      card.className = 'guide-card';
      const diff = i - guideCurrent;
      if(diff === 0) card.classList.add('active');
      else if(diff === -1) card.classList.add('prev');
      else if(diff === 1) card.classList.add('next');
      else if(diff < -1) card.classList.add('far-prev');
      else card.classList.add('far-next');
    });
    document.querySelectorAll('#guideDots .dot').forEach((d,i)=>{
      d.classList.toggle('active', i === guideCurrent);
    });
  }

  function openGuide(){
    document.getElementById('guideOverlay').classList.add('open');
    document.body.classList.add('guide-open');
    guideCurrent = 0;
    updateGuideCards();
  }
  // 跳转前显示遮罩，给即时反馈
  function gotoWithLoader(url){
    // 浏览器返回键直达工作台首页：把当前 SPA 内部视图 URL 重置为 '/'（sw 已缓存，秒开）
    try{ if (history.length > 1) history.replaceState(null, '', '/'); }catch(e){}
    if (window.raysunNav){ window.raysunNav(url); return; }
    var loader = document.getElementById('navLoader');
    if(loader) loader.classList.add('show');
    setTimeout(function(){ window.location.href = url; }, 120);
  }
  // AI 题库入口：检查登录状态，未登录跳转登录页
  function openAIQuiz(){
    const token = localStorage.getItem('raysun_token');
    if(!token){
      gotoWithLoader(pageUrl('login'));
      return;
    }
    // 已登录，进入 AI 题库交互界面
    gotoWithLoader(pageUrl('ai-quiz'));
  }
  // 每日刷题入口
  function openPractice(){
    const token = localStorage.getItem('raysun_token');
    if(!token){
      gotoWithLoader(pageUrl('login'));
      return;
    }
    gotoWithLoader(pageUrl('practice'));
  }
  // 云函数预热：登录后进入工作台空闲时，静默烘热高频云函数，学生点按钮时即热启动
  const RAYSUN_API = 'https://raysun-reading-d5gxx923460e3b723-1339311273.ap-shanghai.app.tcloudbase.com';
  function warmupCloudFunctions(){
    try{
      if(!localStorage.getItem('raysun_token')) return;
      const ping = function(){
        ['practice','generate','account'].forEach(function(fn){
          try{
            fetch(RAYSUN_API + '/' + fn, {
              method:'POST',
              headers:{'Content-Type':'application/json'},
              body: JSON.stringify({ action:'warmup' }),
              keepalive: true
            }).catch(function(){});
          }catch(e){}
        });
      };
      ping(); // 首次烘热
      ['ai-quiz','practice','teacher'].forEach(function(pg){try{var l=document.createElement('link');l.rel='prefetch';l.href=pageUrl(pg);document.head.appendChild(l)}catch(e){}});
      setInterval(ping, 4 * 60 * 1000); // 页面开着时每 4 分钟保活，防实例回收
    }catch(e){}
  }
  function closeGuide(){
    document.getElementById('guideOverlay').classList.remove('open');
    document.body.classList.remove('guide-open');
  }
  function prevGuideCard(){ if(guideCurrent > 0){guideCurrent--; updateGuideCards();} }
  function nextGuideCard(){ if(guideCurrent < GUIDES.length-1){guideCurrent++; updateGuideCards();} }
  function goToGuideCard(n){ guideCurrent = n; updateGuideCards(); }

  document.addEventListener('DOMContentLoaded', function(){
    renderGuideCards();
    // 空闲预热云函数（延迟，避开启动动画与首屏）
    setTimeout(warmupCloudFunctions, 2500);
    const overlay = document.getElementById('guideOverlay');
    const stack = document.getElementById('guideCardStack');

    // 点击遮罩空白处关闭
    overlay.addEventListener('click', function(e){
      if(e.target === overlay) closeGuide();
    });

    // 拦截遮罩层上的所有触摸/鼠标事件，防止穿透到底层页面
    overlay.addEventListener('touchstart', function(e){ e.stopPropagation(); }, {passive:false});
    overlay.addEventListener('touchmove', function(e){ e.preventDefault(); e.stopPropagation(); }, {passive:false});
    overlay.addEventListener('mousedown', function(e){ e.stopPropagation(); });

    // 键盘方向键
    document.addEventListener('keydown', function(e){
      if(!overlay.classList.contains('open')) return;
      if(e.key === 'ArrowLeft') prevGuideCard();
      if(e.key === 'ArrowRight') nextGuideCard();
      if(e.key === 'Escape') closeGuide();
    });

    // 触摸滑动（绑在整个遮罩层上，空白处也能滑）
    overlay.addEventListener('touchstart', function(e){ guideTouchStartX = e.touches[0].clientX; }, {passive:true});
    overlay.addEventListener('touchend', function(e){
      const dx = e.changedTouches[0].clientX - guideTouchStartX;
      if(Math.abs(dx) > 50){ dx > 0 ? prevGuideCard() : nextGuideCard(); }
    }, {passive:true});

    // 鼠标拖拽（绑在整个遮罩层上）
    let dragStartX = 0, dragging = false;
    overlay.addEventListener('mousedown', function(e){ dragging = true; dragStartX = e.clientX; });
    document.addEventListener('mouseup', function(e){
      if(!dragging) return;
      dragging = false;
      const dx = e.clientX - dragStartX;
      if(Math.abs(dx) > 50){ dx > 0 ? prevGuideCard() : nextGuideCard(); }
    });
  });
  
/* id="rs-stu-avatar" */
(function(){
  var el = document.getElementById('stuAvatar');   // 大头贴已移除，个人中心仍保留
  var img   = document.getElementById('stuImg');
  var bub   = document.getElementById('stuBubble');
  var mask  = document.getElementById('stuMask');
  var modal = document.getElementById('stuModal');
  var linesEl = document.getElementById('stuLines');
  var POS_KEY = 'raysunStuPosV1', AV_KEY = 'rs_avatar_v1';
  var API = 'https://raysun-reading-d5gxx923460e3b723-1339311273.ap-shanghai.app.tcloudbase.com';
  // 与现有大头贴保持一致的参数
  var LONG_PRESS = 600, TAU = 600, BOUNCE = 1.0, MINV = 0.03, MOVE_TOL = 12;
  var DEFAULT_LINES = ['今天也要加油呀～', '有题就点我，我陪你拆', '刷完这组就休息一下'];
  var me = { id: 'boy', lines: [], size: 150, url: '', configured: false };

  function tok(){ try{ return localStorage.getItem('raysun_token') || ''; }catch(e){ return ''; } }
  function uname(){ try{ var u = JSON.parse(localStorage.getItem('raysun_user') || 'null'); return (u && u.username) || ''; }catch(e){ return ''; } }
  function saveCache(){ try{ localStorage.setItem(AV_KEY, JSON.stringify(me)); }catch(e){} }

  function paint(){
    if (!el) return;
    var sz = Math.min(220, Math.max(96, Number(me.size) || 150));
    me.size = sz;
    el.style.width = sz + 'px';
    var slider = document.getElementById('stuSize');
    if (slider && String(slider.value) !== String(sz)) slider.value = sz;
    img.src = me.url ? me.url : ((me.id === 'girl') ? 'avatar-girl.webp' : 'avatar-boy.webp');
    var picks = document.querySelectorAll('.stu-pick');
    for (var i = 0; i < picks.length; i++){
      picks[i].classList.toggle('on', picks[i].getAttribute('data-av') === me.id);
    }
    if (linesEl) linesEl.value = (me.lines || []).join('\n');
    var r = el.getBoundingClientRect();
    if (r.width && (r.right > window.innerWidth || r.bottom > window.innerHeight || r.left < 0 || r.top < 0)){
      var xy = clampPos(r.left, r.top);
      el.style.left = xy[0] + 'px'; el.style.top = xy[1] + 'px'; el.style.right = 'auto';
    }
  }

  // ---------- 位置：百分比存，与现有大头贴同样的夹取方式 ----------
  function clampPos(x, y){
    var r = el.getBoundingClientRect();
    x = Math.min(Math.max(x, 0), window.innerWidth - r.width);
    y = Math.min(Math.max(y, 0), window.innerHeight - r.height);
    return [x, y];
  }
  function savePos(){
    try{
      var r = el.getBoundingClientRect();
      var xy = clampPos(r.left, r.top);
      localStorage.setItem(POS_KEY, JSON.stringify({
        vw: Math.round(xy[0] / window.innerWidth * 100),
        vh: Math.round(xy[1] / window.innerHeight * 100)
      }));
    }catch(e){}
  }
  function restorePos(){
    if (!el) return;
    try{
      var p = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
      if (p && isFinite(p.vw) && isFinite(p.vh) && p.vw >= 0 && p.vw <= 95 && p.vh >= 0 && p.vh <= 95){
        var xy = clampPos(p.vw * window.innerWidth / 100, p.vh * window.innerHeight / 100);
        el.style.left = xy[0] + 'px';
        el.style.top  = xy[1] + 'px';
        el.style.right = 'auto';
      }
    }catch(e){}
  }

  // ---------- 拖拽（与现有大头贴同参数：惯性 TAU=600、回弹 1.0、最小速度 0.03）----------
  var drag = null, timer = null, inertiaRaf = null;

  function startInertia(vx, vy){
    if (inertiaRaf) cancelAnimationFrame(inertiaRaf);
    var prev = performance.now();
    function frame(now){
      var dt = Math.min(now - prev, 50); prev = now;
      var r = el.getBoundingClientRect();
      var x = r.left + vx * dt, y = r.top + vy * dt;
      var maxX = window.innerWidth - r.width, maxY = window.innerHeight - r.height;
      if (x < 0){ x = 0; vx = -vx * BOUNCE; }
      if (x > maxX){ x = maxX; vx = -vx * BOUNCE; }
      if (y < 0){ y = 0; vy = -vy * BOUNCE; }
      if (y > maxY){ y = maxY; vy = -vy * BOUNCE; }
      el.style.left = x + 'px'; el.style.top = y + 'px';
      var k = Math.exp(-dt / TAU);
      vx *= k; vy *= k;
      if (Math.abs(vx) < MINV && Math.abs(vy) < MINV){ savePos(); inertiaRaf = null; return; }
      inertiaRaf = requestAnimationFrame(frame);
    }
    inertiaRaf = requestAnimationFrame(frame);
  }

  if (el) el.addEventListener('pointerdown', function(e){
    if (!e.isPrimary) return;
    e.preventDefault(); e.stopPropagation();
    if (inertiaRaf){ cancelAnimationFrame(inertiaRaf); inertiaRaf = null; }
    var r = el.getBoundingClientRect();
    drag = { sx:e.clientX, sy:e.clientY, ox:r.left, oy:r.top,
             active:false, moved:false, longPressed:false,
             targetX:r.left, targetY:r.top,
             pts:[], lastX:r.left, lastY:r.top, lastT:performance.now(), sampleRaf:null };
    el.classList.add('pressing');
    timer = setTimeout(function(){
      if (drag && !drag.moved){
        drag.longPressed = true;
        el.classList.remove('pressing');
        try{ if (navigator.vibrate) navigator.vibrate(12); }catch(err){}
        openModal();
      }
    }, LONG_PRESS);
    function onMove(ev){
      if (!drag) return;
      ev.preventDefault();
      var dx = ev.clientX - drag.sx, dy = ev.clientY - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > MOVE_TOL){
        if (!drag.moved){
          drag.moved = true;
          el.classList.remove('pressing');
          el.classList.add('dragging');
          if (bub) bub.classList.remove('show');
          (function sample(){
            if (!drag || !drag.moved) return;
            var now = performance.now(), dt = Math.max(now - drag.lastT, 1);
            var ix = (drag.targetX - drag.lastX) / dt, iy = (drag.targetY - drag.lastY) / dt;
            drag.pts.push({ vx:ix, vy:iy, t:now });
            while (drag.pts.length && now - drag.pts[0].t > 150) drag.pts.shift();
            drag.lastX = drag.targetX; drag.lastY = drag.targetY; drag.lastT = now;
            var xy = clampPos(drag.targetX, drag.targetY);
            el.style.left = xy[0] + 'px'; el.style.top = xy[1] + 'px';
            drag.sampleRaf = requestAnimationFrame(sample);
          })();
        }
      }
      drag.targetX = drag.ox + dx;
      drag.targetY = drag.oy + dy;
    }
    function onUp(){
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      clearTimeout(timer);
      el.classList.remove('pressing');
      if (!drag) return;
      var wasDrag = drag.moved, wasLong = drag.longPressed;
      if (drag.sampleRaf){ cancelAnimationFrame(drag.sampleRaf); drag.sampleRaf = null; }
      el.classList.remove('dragging');
      if (wasDrag){
        var vx = 0, vy = 0, wsum = 0, n = drag.pts.length;
        if (n >= 2){
          var tEnd = drag.pts[n-1].t;
          for (var i = 0; i < n; i++){
            var w = 1 / (tEnd - drag.pts[i].t + 50);
            vx += drag.pts[i].vx * w; vy += drag.pts[i].vy * w; wsum += w;
          }
          vx /= wsum; vy /= wsum;
        }
        var xy = clampPos(el.getBoundingClientRect().left, el.getBoundingClientRect().top);
        el.style.left = xy[0] + 'px'; el.style.top = xy[1] + 'px';
        if (Math.abs(vx) > 0.02 || Math.abs(vy) > 0.02) startInertia(vx, vy);
        else savePos();
      } else if (!wasLong){
        tap();
      }
      drag = null;
    }
    window.addEventListener('pointermove', onMove, { passive:false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  });

  // ---------- 点击：首次进入设置，之后随机说一句话 ----------
  var bubbleTimer = null;
  function say(text){
    if (!text) return;
    if (bub) bub.textContent = text;
    if (bub) bub.classList.add('show');
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(function(){ if (bub) bub.classList.remove('show'); }, 2400);
  }
  function tap(){
    if (!me.configured){ openModal(); return; }
    var list = (me.lines && me.lines.length) ? me.lines : DEFAULT_LINES;
    say(list[Math.floor(Math.random() * list.length)]);
  }

  // ---------- 个人中心 ----------
  var statsLoaded = false;
  function fmtPct(x){ return (x == null) ? '—' : Math.round(x * 100) + '%'; }
  function setStat(id, v){ var n = document.getElementById(id); if (n) n.textContent = v; }

  function callFn(fn, body){
    return fetch(API + '/' + fn, {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify(body || {})
    }).then(function(r){ return r.json(); }).then(function(j){
      if (j && j.body){ try{ return JSON.parse(j.body); }catch(e){ return j; } }
      return j;
    });
  }

  function loadStats(){
    var u = uname(), t = tok();
    if (!u){ document.getElementById('stuStatHint').textContent = '登录后可以查看你的学习数据。'; return; }
    document.getElementById('stuStatHint').textContent = '正在读取…';
    callFn('practice', { action:'getStats', username:u, token:t }).then(function(j){
      var d = (j && j.data) || {};
      setStat('stuStreak', d.streak || 0);
      setStat('stuTotal', d.totalQuestions || 0);
      setStat('stuAcc', fmtPct(d.overallAccuracy));
      setStat('stuWrong', d.mistakeCount || 0);
      document.getElementById('stuStatHint').textContent =
        (d.totalQuestions ? '最近 7 天有 ' + ((d.recentDays||[]).length) + ' 天在练' : '还没有刷题记录，去「每日刷题」开一组吧。');
      var misDesc = document.getElementById('stuMisDesc');
      if (misDesc){
        misDesc.textContent = d.mistakeCount
          ? (d.mistakeCount + ' 道错题 · ' + (d.dueReviewCount || 0) + ' 道到期')
          : '还没有错题，继续保持';
      }
      statsLoaded = true;
      callFn('account', { action:'listConversations', username:u, token:t }).then(function(j2){
        var raw = (j2 && j2.data);
        var arr = Array.isArray(raw) ? raw : ((raw && raw.list) || []);
        var el = document.getElementById('stuChatDesc');
        if (el) el.textContent = arr.length ? ('最近 ' + arr.length + ' 个对话') : '还没有提问记录';
      }).catch(function(){});
    }).catch(function(){
      document.getElementById('stuStatHint').textContent = '学习数据读取失败，稍后再试。';
    });
  }

  function loadProfile(){
    var u = uname(), t = tok();
    if (!u) return;
    callFn('account', { action:'getProfile', username:u, token:t }).then(function(j){
      var d = (j && j.data) || {};
      if (d.avatarId) me.id = d.avatarId;
      if (Array.isArray(d.avatarLines)) me.lines = d.avatarLines;
      if (d.avatarSize) me.size = d.avatarSize;
      if (typeof d.avatarUrl === 'string') me.url = d.avatarUrl;
      if (d.avatarId || (d.avatarLines && d.avatarLines.length)) me.configured = true;
      saveCache(); paint();
    }).catch(function(){});
  }

  function openModal(){
    if (bub) bub.classList.remove('show');
    mask.classList.add('show');
    modal.classList.add('show');
    document.body.style.overflow = 'hidden';
    if (!statsLoaded) loadStats();
    paint();
  }
  function closeModal(){
    mask.classList.remove('show');
    modal.classList.remove('show');
    document.body.style.overflow = '';
  }

  mask.addEventListener('click', closeModal);
  document.getElementById('stuClose').addEventListener('click', closeModal);
  document.getElementById('stuCancel').addEventListener('click', closeModal);
  window.addEventListener('keydown', function(e){ if (e.key === 'Escape') closeModal(); });

  var picks = document.querySelectorAll('.stu-pick');
  for (var i = 0; i < picks.length; i++){
    picks[i].addEventListener('click', function(){
      me.id = this.getAttribute('data-av') === 'girl' ? 'girl' : 'boy';
      paint();
    });
  }

  // ---------- 从相册上传（压缩后经云函数写入 COS）----------
  var fileEl = document.getElementById('stuFile');
  var uploadBtn = document.getElementById('stuUploadBtn');
  var resetBtn = document.getElementById('stuResetBtn');
  var uploadHint = document.getElementById('stuUploadHint');

  function compressToDataUrl(file, cb){
    var reader = new FileReader();
    reader.onload = function(){
      var im = new Image();
      im.onload = function(){
        var max = 512;
        var w = im.width, h = im.height;
        var scale = Math.min(1, max / Math.max(w, h));
        var cw = Math.round(w * scale), ch = Math.round(h * scale);
        var cv = document.createElement('canvas');
        cv.width = cw; cv.height = ch;
        var ctx = cv.getContext('2d');
        ctx.drawImage(im, 0, 0, cw, ch);
        var out = cv.toDataURL('image/webp', 0.86);
        if (out.indexOf('data:image/webp') !== 0) out = cv.toDataURL('image/jpeg', 0.86);
        cb(out);
      };
      im.onerror = function(){ cb(null); };
      im.src = reader.result;
    };
    reader.onerror = function(){ cb(null); };
    reader.readAsDataURL(file);
  }

  if (uploadBtn && fileEl){
    uploadBtn.addEventListener('click', function(){ fileEl.click(); });
    fileEl.addEventListener('change', function(){
      var f = fileEl.files && fileEl.files[0];
      fileEl.value = '';
      if (!f) return;
      var u = uname(), t = tok();
      if (!u){ uploadHint.textContent = '请先登录再上传照片。'; return; }
      uploadHint.textContent = '正在压缩…';
      compressToDataUrl(f, function(dataUrl){
        if (!dataUrl){ uploadHint.textContent = '这张图读不出来，换一张试试。'; return; }
        uploadHint.textContent = '正在上传…';
        uploadBtn.disabled = true;
        callFn('account', { action:'uploadAvatar', username:u, token:t, image:dataUrl }).then(function(j){
          uploadBtn.disabled = false;
          if (j && j.success && j.data && j.data.url){
            me.url = j.data.url;
            me.configured = true;
            saveCache(); paint();
            uploadHint.textContent = '已换成你的照片 ✓';
          } else {
            uploadHint.textContent = '上传失败：' + ((j && j.message) || '未知错误');
          }
        }).catch(function(){
          uploadBtn.disabled = false;
          uploadHint.textContent = '上传失败，请检查网络。';
        });
      });
    });
  }

  if (resetBtn){
    resetBtn.addEventListener('click', function(){
      me.url = '';
      saveCache(); paint();
      var u = uname(), t = tok();
      if (u){
        callFn('account', { action:'setAvatar', username:u, token:t, avatarId:me.id, lines:me.lines, size:me.size, url:'' }).catch(function(){});
      }
      uploadHint.textContent = '已恢复成预设形象。';
    });
  }

  // 修改密码
  (function(){
    var entry = document.getElementById('stuGoPwd');
    var mask = document.getElementById('pwdMask');
    if (!entry || !mask) return;
    var err = document.getElementById('pwdErr');

    function close(){ mask.classList.remove('show'); if(err) err.textContent=''; }
    function show(){ mask.classList.add('show'); if(err) err.textContent='';
      ['pwdOld','pwdNew','pwdNew2'].forEach(function(id){ var el=document.getElementById(id); if(el) el.value=''; }); }

    entry.addEventListener('click', function(){ show(); });
    document.getElementById('pwdCancel').addEventListener('click', close);
    mask.addEventListener('click', function(e){ if(e.target === mask) close(); });

    document.getElementById('pwdOk').addEventListener('click', function(){
      var tk0 = '';
      try{ tk0 = localStorage.getItem('raysun_token') || ''; }catch(e){}
      if(!tk0){ err.textContent = '请先登录后再修改密码'; return; }
      var oldV = (document.getElementById('pwdOld').value || '').trim();
      var newV = (document.getElementById('pwdNew').value || '').trim();
      var new2 = (document.getElementById('pwdNew2').value || '').trim();
      if(!oldV){ err.textContent = '请输入原密码'; return; }
      if(newV.length < 6){ err.textContent = '新密码至少 6 位'; return; }
      if(newV !== new2){ err.textContent = '两次输入的新密码不一致'; return; }
      var btn = document.getElementById('pwdOk');
      btn.disabled = true; btn.textContent = '修改中…';
      var uu = null, tt = '';
      try{ uu = JSON.parse(localStorage.getItem('raysun_user') || 'null'); tt = localStorage.getItem('raysun_token') || ''; }catch(e){}
      var uname = (uu && uu.username) || '';
      callFn('account', { action:'changePassword', username:uname, oldPassword:oldV, newPassword:newV, token:tt }).then(function(j){
        btn.disabled = false; btn.textContent = '确认修改';
        if(!j || j.success === false){
          err.textContent = (j && j.message) || '修改失败';
          return;
        }
        close();
        try{ localStorage.removeItem('raysun_token'); localStorage.removeItem('raysun_user'); }catch(e){}
        alert('密码已修改，请用新密码重新登录');
        var url = (window.pageUrl ? pageUrl('login') : '/login');
        if (window.raysunNav) raysunNav(url); else location.href = url;
      }).catch(function(e){
        btn.disabled = false; btn.textContent = '确认修改';
        err.textContent = (e && e.message) || '网络异常，请重试';
      });
    });
  })();

  // 我的错题 / 我的提问：直接跳到对应页面
  (function(){
    var goMis = document.getElementById('stuGoMistakes');
    var goChat = document.getElementById('stuGoChats');
    if (goMis) goMis.addEventListener('click', function(){
      closeModal();
      var url = (window.pageUrl ? pageUrl('practice') : '/practice') + '#mistakes';
      if (window.raysunNav) raysunNav(url); else location.href = url;
    });
    if (goChat) goChat.addEventListener('click', function(){
      closeModal();
      var url = (window.pageUrl ? pageUrl('ai-quiz') : '/ai-quiz');
      if (window.raysunNav) raysunNav(url); else location.href = url;
    });
  })();

  var sizeEl = document.getElementById('stuSize');
  if (sizeEl){
    sizeEl.addEventListener('input', function(){
      me.size = Number(this.value) || 150;
      paint();
    });
  }

  var saveBtnEl = document.getElementById('stuSave');
  if (saveBtnEl) saveBtnEl.addEventListener('click', function(){
    var btn = this;
    var txt = (linesEl.value || '').split('\n').map(function(s){ return s.trim(); }).filter(Boolean).slice(0, 5);
    me.lines = txt;
    me.configured = true;
    saveCache(); paint();
    var u = uname(), t = tok();
    if (!u){
      document.getElementById('stuSaveHint').textContent = '已记住（本机）。登录后可以同步到账号。';
      return;
    }
    btn.disabled = true;
    var hint = document.getElementById('stuSaveHint');
    hint.textContent = '保存中…';
    callFn('account', { action:'setAvatar', username:u, token:t, avatarId:me.id, lines:txt, size:me.size, url:me.url }).then(function(j){
      btn.disabled = false;
      if (j && j.success){ hint.textContent = '已保存 ✓'; setTimeout(closeModal, 600); }
      else { hint.textContent = '保存失败：' + ((j && j.message) || '未知错误'); }
    }).catch(function(){
      btn.disabled = false;
      hint.textContent = '保存失败，请检查网络。';
    });
  });

  // ---------- 启动 ----------
  try{ var c = JSON.parse(localStorage.getItem(AV_KEY) || 'null'); if (c && c.id){ me = c; } }catch(e){}
  paint();
  restorePos();
  loadProfile();
  window.__openStuModal = openModal;   // 便于调试/验收
})();

/* inline */

/* Raysun 加载遮罩点亮 v45 */
(function(){
  try{
    var pn = (location.pathname.split('/').pop() || '').replace(/\.html$/,'');
    var isIdx = pn === '' || pn === '/' || pn === 'index';
    if(sessionStorage.getItem('raysun_transit')){
      sessionStorage.removeItem('raysun_transit');
      document.documentElement.classList.add('rt');
    }
  }catch(e){}
})();


/* inline */

/* Raysun 加载遮罩逻辑 v45 */
(function(){
  var mask = document.getElementById('raysunMask');
  var started = false;
  function kick(){
    if (started) return; started = true;
    mask.classList.add('go');
    setTimeout(function(){ mask.classList.add('breath'); }, 1400);
    window.addEventListener('load', function(){
      setTimeout(function(){ mask.classList.add('out'); }, 260);
      setTimeout(function(){ if (mask.parentNode) mask.parentNode.removeChild(mask); }, 620);
    });
  }
  if (document.documentElement.classList.contains('rt')){ kick(); }
  window.raysunNav = function(url, replace){
    try{ sessionStorage.setItem('raysun_transit','1'); }catch(e){}
    mask.classList.add('out2');
    setTimeout(function(){
      try{ if (replace){ location.replace(url); } else { location.href = url; } }catch(e){}
    }, 150);
  };
})();


/* inline */

/* P2 修复：中英布局。
   窄屏（<768px，手机竖屏）：逐段配对，把 article.en 段落与 article.cn 对应段落
   配成 .para-pair（英文段下紧跟中文段），逐段交替显示。
   宽屏（≥768px，平板横屏/桌面）：段落平铺进双列 grid，第 n 段英文与第 n 段中文
   同一行顶部对齐（左英右中）。必须在主脚本 registerArticle 收集句段之前执行。 */
function pairArticle(sec){
  if (!sec || sec.id === 'view-home' || sec.id === 'view-catalog-high' || sec.id === 'view-catalog-primary') return;
  var en = sec.querySelector('article.en');
  var cn = sec.querySelector('article.cn');
  if (!en || !cn) return;
  if (sec.querySelector('.para-pair') || sec.querySelector('.para.en')) return; // 已处理过
  var enParas = Array.prototype.slice.call(en.children).filter(function(p){ return p.className && p.className.indexOf('para') !== -1; });
  var cnParas = Array.prototype.slice.call(cn.children).filter(function(p){ return p.className && p.className.indexOf('para') !== -1; });
  if (!enParas.length || enParas.length !== cnParas.length) return;
  var dual = en.parentNode;
  var frag = document.createDocumentFragment();
  if (window.innerWidth >= 960){
    // 宽屏：grid 逐段行对齐（左英右中，第 n 段英文与第 n 段中文同一行顶部对齐）
    for (var j = 0; j < enParas.length; j++){
      enParas[j].className = 'para en';
      cnParas[j].className = 'para cn';
      frag.appendChild(enParas[j]);
      frag.appendChild(cnParas[j]);
    }
  } else {
    // 窄屏：逐段配对（英文段下紧跟中文段）
    for (var j = 0; j < enParas.length; j++){
      var pair = document.createElement('div');
      pair.className = 'para-pair';
      var enArt = document.createElement('article'); enArt.className = 'en';
      var cnArt = document.createElement('article'); cnArt.className = 'cn';
      enArt.appendChild(enParas[j]);
      cnArt.appendChild(cnParas[j]);
      pair.appendChild(enArt);
      pair.appendChild(cnArt);
      frag.appendChild(pair);
    }
  }
  while (dual.firstChild) dual.removeChild(dual.firstChild);
  dual.appendChild(frag);
}
(function(){
  document.querySelectorAll('section.view').forEach(pairArticle);
})();
/* 旋转设备跨断点（960px）时自动刷新，并只为本次刷新保存当前路由。 */
(function(){
  var lastW = window.innerWidth;
  window.addEventListener('resize', function(){
    var w = window.innerWidth;
    var crossed = (lastW < 960 && w >= 960) || (lastW >= 960 && w < 960);
    lastW = w;
    if (crossed){
      try{ sessionStorage.setItem('pendingRotateRoute', window.__RAYSUN_ROUTE__ || 'home'); }catch(e){}
      location.reload();
    }
  });
})();


/* inline */

  (function(){
    // 中文句点击：转发到对应英文句的原有 click（触发既有 playSeg，不改原 JS）
    if (window.__WEB_ONLINE__ !== true) return;
    document.querySelectorAll('.seg-cn').forEach(function(el){
      el.addEventListener('click', function(){
        var aid = el.getAttribute('data-audio-cn');
        if (!aid) return;
        var seg = document.querySelector('.seg[data-audio="' + aid + '"]');
        if (seg) seg.click();
      });
    });
  })();
  

/* inline */

/* ===== Raysun 页面预热 v47：空闲时串行预热导航目标页（走 sw 缓存/HTTP 缓存），首次跳转秒开 ===== */
(function(){
  if (window.__raysunWarm) return; window.__raysunWarm = true;
  var cur = (location.pathname.replace(/^\//,'').replace(/\.html$/,'') || 'index');
  var targets = ['ai-quiz','practice','teacher','admin'].filter(function(t){ return t !== cur; });
  if (!targets.length) return;
  var idle = window.requestIdleCallback || function(cb){ setTimeout(cb, 2500); };
  idle(function(){
    var i = 0;
    function next(){
      if (i >= targets.length) return;
      var t = targets[i++];
      fetch('/' + t, { cache: 'no-cache' }).catch(function(){}).finally(next);  // 一次一个，串行，不抢带宽
    }
    next();
  });
})();


/* inline */
(function(){try{
  // 版本哨兵：每个标签页会话最多检查一次，且等页面彻底加载完再做，避免每条页面多一次网络请求
  var CHECKED='rs_ver_checked';
  if(sessionStorage.getItem(CHECKED)) return;
  function run(){
    setTimeout(function(){
      fetch('/v.txt?t=' + Date.now(), {cache:'no-store'}).then(function(r){return r.ok?r.text():'';}).then(function(v){
        v=String(v||'').trim(); if(!v) return;
        var k='rs_asset_v', old=null;
        try{ old=localStorage.getItem(k); }catch(e){}
        try{ localStorage.setItem(k,v); }catch(e){}
        try{ sessionStorage.setItem(CHECKED,'1'); }catch(e){}
        if(old && old!==v){ location.reload(); }
      }).catch(function(){});
    }, 1500);
  }
  if(document.readyState==='complete') run();
  else window.addEventListener('load', run, {once:true});
}catch(e){}})();

/* inline */

(function(){
  var btn = document.getElementById('myEntry');
  if (btn){
    // 显示当前用户名（没登录就显示「登录」）
    var u = null, tk = '';
    try{ u = JSON.parse(localStorage.getItem('raysun_user') || 'null'); }catch(e){}
    try{ tk = localStorage.getItem('raysun_token') || ''; }catch(e){}
    var name = (u && (u.nickname || u.username)) || '';
    btn.textContent = (tk && name) ? name : '登录';
    btn.title = (tk && name) ? name : '登录';
    btn.addEventListener('click', function(){
      if (!tk){ location.href = (window.pageUrl ? pageUrl('login') : '/login'); return; }
      if (window.__openStuModal) window.__openStuModal();
      else location.href = (window.pageUrl ? pageUrl('login') : '/login');
    });
  }
})();


/* inline */

(function(){
  var LINES = [
    '先做一組題，熱熱手。',
    '今天的十五道題，慢慢來。',
    '把不會的挑出來，比做對更有用。',
    '一組題的時間，剛好一杯茶。',
    '讀一段，勝過掃十頁。',
    '錯題不是污點，是路標。',
    '先難後易，還是先易後難？你自己定。',
    '題做错了，說明你在學。',
    '今天只做一組，也算前進。',
    '把長句拆開，就沒那麼嚇人。',
    '不會的題，先標記，別停。',
    '十五分鐘，換一個清楚的知識點。',
    '昨天的錯題，今天再看一眼。',
    '讀出聲，比默讀記得牢。',
    '一次只解決一個問題。',
    '做題前先看一眼題型。',
    '慢一點，正確率會上來。',
    '連續幾天，就成了習慣。',
    '不會就問，AI 隨時在。',
    '今天的目標：弄懂一道題。',
    '把錯題本翻一翻，比刷新題有用。',
    '先讀懂題幹，再動筆。',
    '單詞不是背的，是遇到的。',
    '每天一組，一個月就是三十組。',
    '做不完也沒關係，明天接著來。',
    '把不懂的圈起來，回頭再問。',
    '今天的十分鐘，明天的底氣。',
    '一題一題來，別急。',
    '覆盤比刷題更值錢。',
    '今天學一點，明天多一點。'
  ];
  function pad(n){ return n < 10 ? '0' + n : '' + n; }
  function render(){
    var d = new Date();
    var months = ['一月','二月','三月','四月','五月','六月','七月','八月','九月','十月','十一月','十二月'];
    var weeks = ['星期日','星期一','星期二','星期三','星期四','星期五','星期六'];
    var mEl = document.getElementById('calMonth');
    var dEl = document.getElementById('calDay');
    var wEl = document.getElementById('calWeek');
    var tEl = document.getElementById('calTrack');
    var lEl = document.getElementById('deskLine');
    if (mEl) mEl.textContent = d.getFullYear() + ' · ' + months[d.getMonth()];
    if (dEl) dEl.textContent = pad(d.getDate());
    if (wEl) wEl.textContent = weeks[d.getDay()];
    // 本周点阵：周一为起点，今天实心
    if (tEl){
      var dow = (d.getDay() + 6) % 7; // 0=周一
      var cells = [];
      var done = 0;
      try { done = parseInt(localStorage.getItem('raysun_streak_days') || '0', 10) || 0; } catch(e){}
      for (var i = 0; i < 7; i++){
        var on = i <= dow && (dow - i) < done;
        cells.push('<i class="' + (on ? 'on' : '') + '"></i>');
      }
      tEl.innerHTML = cells.join('');
      var sn = document.getElementById('calStreak');
      if (sn) sn.textContent = done;
    }
    if (lEl){
      var start = new Date(d.getFullYear(), 0, 0);
      var dayOfYear = Math.floor((d - start) / 86400000);
      lEl.textContent = LINES[dayOfYear % LINES.length];
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
  else render();
})();


/* inline */
(function(){
  fetch('/v.txt?t=' + Date.now(), {cache:'no-store'}).then(function(r){ return r.text(); })
    .then(function(v){
      var el = document.getElementById('rsVer');
      if (el && v) el.textContent = v.trim();
    }).catch(function(){});
})();

/* inline */
(function(){
  // 访问 ?reset=1 会清空本地缓存与 Service Worker，强制拉取最新版
  try{
    if (location.search.indexOf('reset=1') < 0) return;
    var done = false;
    function go(){ if (done) return; done = true; location.replace(location.pathname); }
    var jobs = [];
    if (window.caches && caches.keys) jobs.push(caches.keys().then(function(ks){ return Promise.all(ks.map(function(k){ return caches.delete(k); })); }));
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) jobs.push(navigator.serviceWorker.getRegistrations().then(function(rs){ return Promise.all(rs.map(function(r){ return r.unregister(); })); }));
    Promise.all(jobs).then(go).catch(go);
    setTimeout(go, 1500);
  }catch(e){}
})();

/* inline */

(function(){
  var API = 'https://raysun-reading-d523460e3b723-1339311273.ap-shanghai.app.tcloudbase.com';
  var PRACTICE = 'https://raysun-reading-d5gxx923460e3b723-1339311273.ap-shanghai.app.tcloudbase.com/practice';
  function tok(){ try { return localStorage.getItem('raysun_token') || ''; } catch(e){ return ''; } }
  function setText(id, v){ var el = document.getElementById(id); if (el) el.textContent = v; }
  function load(){
    var t = tok();
    if (!t) return;
    fetch(PRACTICE, {
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer ' + t},
      body: JSON.stringify({ action:'getStats' })
    }).then(function(r){ return r.json(); }).then(function(j){
      var d = (j && (j.data || j)) || {};
      var today = d.today || {};
      var done = Number(today.questions || 0);
      setText('todayDone', done);
      var bar = document.getElementById('todayBar');
      if (bar) bar.style.width = Math.min(100, done / 15 * 100) + '%';
      setText('calStreak', Number(d.streak || 0));
      setText('dueCount', Number(d.dueReviewCount || 0));
      setText('mistakeCount', Number(d.mistakeCount || 0));
    }).catch(function(){});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load);
  else load();
})();


/* inline */

(function(){
  function bind(){
    var b = document.getElementById('stuLogout');
    if (!b || b.__bound) return;
    b.__bound = true;
    b.addEventListener('click', function(){
      if (!confirm('退出当前账号？')) return;
      try{
        localStorage.removeItem('raysun_token');
        localStorage.removeItem('raysun_user');
        localStorage.removeItem('raysun_teacher_class');
      }catch(e){}
      location.href = (window.pageUrl ? pageUrl('login') : '/login');
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
