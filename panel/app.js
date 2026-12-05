(function () {
  'use strict';

  const GITHUB_SAFE_URL_RE =
    /^https:\/\/github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+(?:\/(?:issues(?:\/\d+|\/new)?|pull\/\d+))?(?:[?#][^\s]*)?$/;

  const FILTER_DEFS = [
    { id: 'all', label: '全部' },
    { id: 'open', label: '待处理' },
    { id: 'working', label: '处理中' },
    { id: 'needs-you', label: '待确认' },
    { id: 'resolved', label: '已解决' }
  ];

  const STEP_KIND_LABEL = {
    edit: '改文件',
    verify: '验证',
    command: '命令',
    inspect: '查阅',
    note: '汇报',
    plan: '步骤',
    error: '异常'
  };

  const ui = {
    snapshot: null,
    demoMode: false,
    filter: 'all',
    filterInitialized: false,
    search: '',
    selectedNumber: null,
    detail: null,
    detailLoading: false,
    detailError: null,
    detailTab: 'summary', // summary | timeline | discussion
    timelineOnlyKey: false,
    expandedSteps: new Set(),
    showCloseConfirm: false,
    closeComment: '',
    busyAction: null,
    toastText: '',
    toastTimer: null,
    imageCache: new Map(), // key `${repo}#${issueNumber}:${url}` -> { status, dataUrl, error }
    lightbox: null, // { dataUrl, alt, issueUrl }
    repoMenuOpen: false,
    repos: [],
    reposLoading: false,
    reposError: null
  };

  const els = {
    repoSwitcherBtn: document.getElementById('repoSwitcherBtn'),
    repoLinkBtn: document.getElementById('repoLinkBtn'),
    repoName: document.getElementById('repoName'),
    syncDot: document.getElementById('syncDot'),
    syncMeta: document.getElementById('syncMeta'),
    repoMenu: document.getElementById('repoMenu'),
    refreshReposBtn: document.getElementById('refreshReposBtn'),
    customRepoForm: document.getElementById('customRepoForm'),
    customRepoInput: document.getElementById('customRepoInput'),
    customRepoBtn: document.getElementById('customRepoBtn'),
    repoMenuList: document.getElementById('repoMenuList'),
    repoMenuHint: document.getElementById('repoMenuHint'),
    repoScopeBanner: document.getElementById('repoScopeBanner'),
    repoScopeText: document.getElementById('repoScopeText'),
    returnAutoRepoBtn: document.getElementById('returnAutoRepoBtn'),
    demoToggleBtn: document.getElementById('demoToggleBtn'),
    exitDemoBtn: document.getElementById('exitDemoBtn'),
    sweepBtn: document.getElementById('sweepBtn'),
    refreshBtn: document.getElementById('refreshBtn'),
    demoBanner: document.getElementById('demoBanner'),
    errorBanner: document.getElementById('errorBanner'),
    toastBanner: document.getElementById('toastBanner'),
    statsStrip: document.getElementById('statsStrip'),
    searchInput: document.getElementById('searchInput'),
    clearSearchBtn: document.getElementById('clearSearchBtn'),
    filterTabs: document.getElementById('filterTabs'),
    workspaceGrid: document.getElementById('workspaceGrid'),
    issueList: document.getElementById('issueList'),
    detailContent: document.getElementById('detailContent')
  };

  /** Safe DOM builder: never inserts untrusted strings via innerHTML. */
  function h(tag, attrs, children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [key, val] of Object.entries(attrs)) {
        if (val === null || val === undefined || val === false) continue;
        if (key === 'className') {
          el.className = String(val);
        } else if (key === 'text') {
          el.textContent = String(val);
        } else if (key === 'dataset' && typeof val === 'object') {
          for (const [dk, dv] of Object.entries(val)) {
            if (dv !== undefined && dv !== null) el.dataset[dk] = String(dv);
          }
        } else if (key === 'style' && typeof val === 'object') {
          for (const [sk, sv] of Object.entries(val)) {
            if (sv !== undefined && sv !== null) el.style[sk] = String(sv);
          }
        } else if (key.startsWith('on') && typeof val === 'function') {
          el.addEventListener(key.slice(2).toLowerCase(), val);
        } else if (val === true) {
          el.setAttribute(key, '');
        } else {
          el.setAttribute(key, String(val));
        }
      }
    }
    if (children !== undefined && children !== null) {
      const list = Array.isArray(children) ? children : [children];
      for (const child of list) {
        if (child === null || child === undefined || child === false) continue;
        if (typeof child === 'string' || typeof child === 'number') {
          el.appendChild(document.createTextNode(String(child)));
        } else {
          el.appendChild(child);
        }
      }
    }
    return el;
  }

  function clearEl(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function showToast(message) {
    ui.toastText = message;
    if (ui.toastTimer) clearTimeout(ui.toastTimer);
    els.toastBanner.textContent = message;
    els.toastBanner.hidden = !message;
    if (message) {
      ui.toastTimer = setTimeout(() => {
        ui.toastText = '';
        els.toastBanner.hidden = true;
      }, 4500);
    }
  }

  function safeOpenGitHubUrl(url) {
    if (typeof url !== 'string' || !GITHUB_SAFE_URL_RE.test(url.trim())) {
      showToast('仅允许打开 github.com 的合法议题链接');
      return;
    }
    const target = url.trim();
    if (window.orca && window.orca.shell && typeof window.orca.shell.openExternal === 'function') {
      window.orca.shell.openExternal(target).catch(() => {
        showToast('未能唤起浏览器打开该链接');
      });
    }
  }

  function formatRelativeTime(input) {
    const ms = typeof input === 'number' ? input : Date.parse(String(input || ''));
    if (!Number.isFinite(ms) || ms <= 0) return '—';
    const diffSec = Math.floor((Date.now() - ms) / 1000);
    if (diffSec < 45) return '刚刚';
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins} 分钟前`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} 小时前`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} 天前`;
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function formatClock(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return '';
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function buildStatusBadge(status, label) {
    return h('span', { className: `status-badge status-${status}` }, [
      h('span', { className: 'status-dot', 'aria-hidden': 'true' }),
      label || status
    ]);
  }

  function buildSafeLabelPill(label) {
    const hex = typeof label.color === 'string' && /^[0-9a-fA-F]{6}$/.test(label.color) ? label.color : null;
    const style = hex
      ? {
          borderColor: `#${hex}55`,
          backgroundColor: `#${hex}22`
        }
      : undefined;
    return h('span', { className: 'gh-label', title: label.description || label.name, style }, label.name);
  }

  function parseHtmlImgTag(tagText) {
    const srcMatch = tagText.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    if (!srcMatch) return null;
    const rawSrc = (srcMatch[1] || srcMatch[2] || '').replace(/&amp;/gi, '&').trim();
    if (!/^https:\/\//i.test(rawSrc)) return null;
    const altMatch = tagText.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const alt = altMatch ? (altMatch[1] || altMatch[2] || '').trim() : '';
    return { alt, url: rawSrc };
  }

  function tokenizeTextWithImages(text) {
    const tokens = [];
    // Match: [![alt](imgUrl)](linkUrl), ![alt](imgUrl "title"), <a ...><img ...></a>, or <img ...>
    const re =
      /\[!\[([^\]]*)\]\((https:\/\/[^\s)]+)(?:\s+(?:"[^"]*"|'[^']*'))?\)\]\([^)]+\)|!\[([^\]]*)\]\((https:\/\/[^\s)]+)(?:\s+(?:"[^"]*"|'[^']*'))?\)|<a\b[^>]*>\s*(<img\b[^>]*>)\s*<\/a>|(<img\b[^>]*>)/gi;
    let lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      if (m.index > lastIndex) {
        const chunk = text.slice(lastIndex, m.index);
        if (chunk.trim()) tokens.push({ kind: 'text', text: chunk.trim() });
      }
      if (m[2]) {
        tokens.push({ kind: 'image', alt: (m[1] || '').trim(), url: m[2].trim() });
      } else if (m[4]) {
        tokens.push({ kind: 'image', alt: (m[3] || '').trim(), url: m[4].trim() });
      } else if (m[5] || m[6]) {
        const parsed = parseHtmlImgTag(m[5] || m[6]);
        if (parsed) tokens.push({ kind: 'image', alt: parsed.alt, url: parsed.url });
      }
      lastIndex = re.lastIndex;
    }
    if (lastIndex < text.length) {
      const tail = text.slice(lastIndex);
      if (tail.trim()) tokens.push({ kind: 'text', text: tail.trim() });
    }
    return tokens;
  }

  function countImagesInText(text) {
    const raw = String(text || '');
    if (!raw) return 0;
    return tokenizeTextWithImages(raw).filter((t) => t.kind === 'image').length;
  }

  function openLightbox(dataUrl, alt, issueUrl) {
    ui.lightbox = { dataUrl, alt: alt || '议题附图', issueUrl: issueUrl || null };
    renderLightbox();
  }

  function closeLightbox() {
    if (!ui.lightbox) return;
    ui.lightbox = null;
    renderLightbox();
  }

  function renderLightbox() {
    const existing = document.getElementById('issueLightbox');
    if (existing) existing.remove();
    if (!ui.lightbox) return;

    const lb = ui.lightbox;
    const backdrop = h(
      'div',
      {
        id: 'issueLightbox',
        className: 'lightbox-backdrop',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': lb.alt || '查看大图',
        onclick: (ev) => {
          if (ev.target === backdrop) closeLightbox();
        }
      },
      [
        h('div', { className: 'lightbox-bar' }, [
          h('span', { className: 'lightbox-title', text: lb.alt || '议题附图' }),
          h('div', { className: 'topbar-actions' }, [
            lb.issueUrl
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'btn btn-secondary btn-xs',
                    onclick: () => safeOpenGitHubUrl(lb.issueUrl)
                  },
                  '在 GitHub 查看 ↗'
                )
              : null,
            h(
              'button',
              {
                type: 'button',
                className: 'btn btn-primary btn-xs',
                onclick: closeLightbox
              },
              '关闭'
            )
          ])
        ]),
        h('div', { className: 'lightbox-stage', onclick: (ev) => { if (ev.target === ev.currentTarget) closeLightbox(); } }, [
          h('img', {
            className: 'lightbox-img',
            src: lb.dataUrl,
            alt: lb.alt || '议题附图'
          })
        ])
      ]
    );
    document.body.appendChild(backdrop);
  }

  function populateImageSlot(slot, imgToken, ctx, state) {
    clearEl(slot);
    const label = imgToken.alt || '议题图片';

    if (!state || state.status === 'loading') {
      slot.appendChild(
        h('div', { className: 'issue-img-status' }, [
          h('span', { className: 'status-dot img-loading-dot', 'aria-hidden': 'true' }),
          h('span', { text: `正在加载图片：${label}` })
        ])
      );
      return;
    }

    if (state.status === 'loaded' && state.dataUrl) {
      const btn = h(
        'button',
        {
          type: 'button',
          className: 'issue-img-btn',
          title: '点击查看大图',
          onclick: () => openLightbox(state.dataUrl, label, ctx.issueUrl)
        },
        [
          h('img', {
            className: 'issue-img',
            src: state.dataUrl,
            alt: label
          }),
          h('div', { className: 'issue-img-caption' }, [
            h('span', { className: 'issue-img-name', text: label }),
            h('span', { className: 'issue-img-hint', text: '点击放大' })
          ])
        ]
      );
      slot.appendChild(btn);
      return;
    }

    slot.appendChild(
      h('div', { className: 'issue-img-error' }, [
        h('div', { className: 'issue-img-error-text', text: `图片「${label}」加载失败：${state.error || '暂时无法读取'}` }),
        h('div', { className: 'topbar-actions' }, [
          h(
            'button',
            {
              type: 'button',
              className: 'btn btn-secondary btn-xs',
              onclick: () => requestIssueImage(imgToken, ctx, true)
            },
            '重试加载'
          ),
          ctx.issueUrl
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-ghost btn-xs',
                  onclick: () => safeOpenGitHubUrl(ctx.issueUrl)
                },
                '去 GitHub 看 ↗'
              )
            : null
        ])
      ])
    );
  }

  function updateImageSlots(cacheKey, imgToken, ctx) {
    const state = ui.imageCache.get(cacheKey);
    const slots = document.querySelectorAll('.issue-img-card');
    for (const slot of slots) {
      if (slot.dataset && slot.dataset.imgKey === cacheKey) {
        populateImageSlot(slot, imgToken, ctx, state);
      }
    }
  }

  function requestIssueImage(imgToken, ctx, forceRetry) {
    const repoKey = (ui.snapshot && ui.snapshot.repo) || 'default';
    const cacheKey = `${repoKey}#${ctx.issueNumber}:${imgToken.url}`;
    const existing = ui.imageCache.get(cacheKey);
    if (!forceRetry && existing && (existing.status === 'loading' || existing.status === 'loaded')) {
      return;
    }

    ui.imageCache.set(cacheKey, { status: 'loading', dataUrl: null, error: null });
    updateImageSlots(cacheKey, imgToken, ctx);

    if (!window.orca || !window.orca.plugin || typeof window.orca.plugin.request !== 'function') {
      ui.imageCache.set(cacheKey, { status: 'error', dataUrl: null, error: '当前环境不支持加载图片' });
      updateImageSlots(cacheKey, imgToken, ctx);
      return;
    }

    (async () => {
      try {
        const first = await window.orca.plugin.request('issues.getImage', {
          number: ctx.issueNumber,
          url: imgToken.url,
          chunkIndex: 0,
          demo: Boolean(ctx.isDemo)
        });
        if (!first || !first.ok) {
          ui.imageCache.set(cacheKey, {
            status: 'error',
            dataUrl: null,
            error: (first && first.error) || '图片暂时无法加载'
          });
          updateImageSlots(cacheKey, imgToken, ctx);
          return;
        }

        if (typeof first.dataUrl === 'string' && first.dataUrl.startsWith('data:image/')) {
          ui.imageCache.set(cacheKey, { status: 'loaded', dataUrl: first.dataUrl, error: null });
          updateImageSlots(cacheKey, imgToken, ctx);
          return;
        }

        const total = Number(first.totalChunks || 0);
        const mime = typeof first.contentType === 'string' ? first.contentType : '';
        if (total > 1 && total <= 32 && typeof first.chunk === 'string' && mime.startsWith('image/')) {
          const parts = [first.chunk];
          for (let idx = 1; idx < total; idx += 1) {
            const next = await window.orca.plugin.request('issues.getImage', {
              number: ctx.issueNumber,
              url: imgToken.url,
              chunkIndex: idx,
              demo: Boolean(ctx.isDemo)
            });
            if (!next || !next.ok || typeof next.chunk !== 'string') {
              throw new Error((next && next.error) || '读取图片分片失败');
            }
            parts.push(next.chunk);
          }
          ui.imageCache.set(cacheKey, {
            status: 'loaded',
            dataUrl: `data:${mime};base64,${parts.join('')}`,
            error: null
          });
          updateImageSlots(cacheKey, imgToken, ctx);
          return;
        }

        ui.imageCache.set(cacheKey, {
          status: 'error',
          dataUrl: null,
          error: '图片数据格式异常'
        });
        updateImageSlots(cacheKey, imgToken, ctx);
      } catch (err) {
        ui.imageCache.set(cacheKey, {
          status: 'error',
          dataUrl: null,
          error: err && err.message ? err.message : '加载图片异常'
        });
        updateImageSlots(cacheKey, imgToken, ctx);
      }
    })();
  }

  function buildImageCardNode(imgToken, ctx) {
    const repoKey = (ui.snapshot && ui.snapshot.repo) || 'default';
    const cacheKey = `${repoKey}#${ctx.issueNumber}:${imgToken.url}`;
    const slot = h('div', {
      className: 'issue-img-card',
      dataset: { imgKey: cacheKey }
    });
    const state = ui.imageCache.get(cacheKey);
    if (state) {
      populateImageSlot(slot, imgToken, ctx, state);
    } else {
      populateImageSlot(slot, imgToken, ctx, { status: 'loading', dataUrl: null, error: null });
      requestIssueImage(imgToken, ctx, false);
    }
    return slot;
  }

  /** Renders untrusted markdown-like text & images safely using only DOM APIs (zero innerHTML). */
  function renderSafeRichText(text, ctx) {
    const root = h('div', { className: 'rich-text' });
    const raw = String(text || '').replace(/\r\n/g, '\n').trim();
    if (!raw) {
      root.appendChild(h('p', { className: 'muted-note', text: '暂无文字内容。' }));
      return root;
    }

    const imageCtx = ctx || { issueNumber: ui.selectedNumber || 0, issueUrl: null, isDemo: ui.demoMode };
    const appendRichBlock = (blockText) => {
      const tokens = tokenizeTextWithImages(blockText);
      if (tokens.length === 0) return;
      for (const tk of tokens) {
        if (tk.kind === 'image' && imageCtx.issueNumber > 0) {
          root.appendChild(buildImageCardNode(tk, imageCtx));
        } else if (tk.kind === 'text') {
          root.appendChild(h('p', { text: tk.text }));
        }
      }
    };

    const lines = raw.split('\n');
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (line.trim().startsWith('```')) {
        const codeLines = [];
        i += 1;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i += 1;
        }
        i += 1;
        root.appendChild(h('pre', { text: codeLines.join('\n') }));
        continue;
      }

      const headingMatch = line.match(/^\s*(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        root.appendChild(h('div', { className: 'rich-heading', text: headingMatch[2].trim() }));
        i += 1;
        continue;
      }

      if (/^\s*[-*]\s+/.test(line)) {
        const ul = h('ul');
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
          const itemRaw = lines[i].replace(/^\s*[-*]\s+/, '');
          const liTokens = tokenizeTextWithImages(itemRaw);
          const li = h('li');
          for (const tk of liTokens) {
            if (tk.kind === 'image' && imageCtx.issueNumber > 0) {
              li.appendChild(buildImageCardNode(tk, imageCtx));
            } else if (tk.kind === 'text') {
              li.appendChild(document.createTextNode(tk.text));
            }
          }
          ul.appendChild(li);
          i += 1;
        }
        root.appendChild(ul);
        continue;
      }

      const para = [];
      while (
        i < lines.length &&
        lines[i].trim() !== '' &&
        !lines[i].trim().startsWith('```') &&
        !/^\s*#{1,4}\s+/.test(lines[i]) &&
        !/^\s*[-*]\s+/.test(lines[i])
      ) {
        para.push(lines[i]);
        i += 1;
      }
      if (para.length > 0) {
        appendRichBlock(para.join('\n'));
      } else {
        i += 1;
      }
    }
    return root;
  }

  function getFilteredIssues() {
    const snap = ui.snapshot;
    if (!snap || !Array.isArray(snap.issues)) return [];
    const q = ui.search.trim().toLowerCase();
    return snap.issues.filter((item) => {
      if (ui.filter === 'open') {
        if (item.fusedStatus !== 'open' && item.fusedStatus !== 'waiting') return false;
      } else if (ui.filter !== 'all') {
        if (item.fusedStatus !== ui.filter) return false;
      } else if (snap.settings && snap.settings.showClosedByDefault === false && !ui.demoMode) {
        // When user explicitly disabled showClosedByDefault in settings, keep 'all' focused on active issues unless searched
        if (!q && item.fusedStatus === 'resolved') return false;
      }

      if (!q) return true;
      const haystack = [
        `#${item.number}`,
        String(item.number),
        item.title,
        item.author,
        item.bodyPreview,
        item.linked ? item.linked.headline : '',
        ...(item.labels || []).map((l) => l.name)
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }

  function clearSelection() {
    ui.selectedNumber = null;
    ui.detail = null;
    ui.detailError = null;
    ui.showCloseConfirm = false;
    closeLightbox();
  }

  function renderRepoMenu() {
    const snap = ui.snapshot;
    const activeRepo = (snap && snap.repo) || 'LMLXN/sakura-os';
    const autoRepo = (snap && snap.autoRepo) || activeRepo;

    els.repoSwitcherBtn.setAttribute('aria-expanded', ui.repoMenuOpen ? 'true' : 'false');
    els.repoSwitcherBtn.classList.toggle('open', ui.repoMenuOpen);
    els.repoMenu.hidden = !ui.repoMenuOpen;
    if (!ui.repoMenuOpen) return;

    els.refreshReposBtn.disabled = ui.reposLoading;
    els.refreshReposBtn.textContent = ui.reposLoading ? '刷新中…' : '刷新列表';
    els.customRepoBtn.disabled = ui.busyAction === 'selectRepo';
    els.repoMenuHint.textContent = `自动巡检与代码修改仅针对 ${autoRepo}；切换仓库仅用于快速查看议题。`;

    clearEl(els.repoMenuList);
    if (ui.reposLoading && ui.repos.length === 0) {
      els.repoMenuList.appendChild(h('div', { className: 'repo-menu-empty', text: '正在读取你的 GitHub 仓库列表…' }));
      return;
    }

    if (ui.reposError && ui.repos.length === 0) {
      els.repoMenuList.appendChild(h('div', { className: 'repo-menu-empty', text: `读取仓库列表失败：${ui.reposError}` }));
      return;
    }

    if (ui.repos.length === 0) {
      els.repoMenuList.appendChild(h('div', { className: 'repo-menu-empty', text: '暂未读到仓库，可直接上方输入 owner/repo 切换。' }));
      return;
    }

    for (const item of ui.repos) {
      const isCurrent = item.nameWithOwner.toLowerCase() === activeRepo.toLowerCase();
      const badges = [];
      if (item.isAutoManaged) {
        badges.push(h('span', { className: 'repo-tag repo-tag-auto', text: '自动修改' }));
      }
      if (!item.isCustom) {
        badges.push(h('span', { className: 'repo-tag', text: item.isPrivate ? '私有' : '公开' }));
      }
      if (isCurrent) {
        badges.push(h('span', { className: 'repo-check', text: '✓' }));
      }

      const row = h(
        'button',
        {
          type: 'button',
          role: 'option',
          'aria-selected': isCurrent ? 'true' : 'false',
          className: `repo-option${isCurrent ? ' active' : ''}`,
          disabled: ui.busyAction === 'selectRepo',
          onclick: () => void handleSelectRepo(item.nameWithOwner)
        },
        [
          h('div', { className: 'repo-option-top' }, [
            h('span', { className: 'repo-option-name', text: item.nameWithOwner }),
            h('span', { className: 'repo-option-badges' }, badges)
          ]),
          item.description ? h('div', { className: 'repo-option-desc', text: item.description }) : null
        ]
      );
      els.repoMenuList.appendChild(row);
    }
  }

  function renderTopbar() {
    const snap = ui.snapshot;
    const repo = (snap && snap.repo) || 'LMLXN/sakura-os';
    const autoRepo = (snap && snap.autoRepo) || repo;
    const isAutoRepo = !snap || snap.isAutoManagedRepo !== false;
    els.repoName.textContent = repo;
    els.sweepBtn.title = `立即运行自动巡检（自动修改仅针对 ${autoRepo}）`;

    els.syncDot.className = 'repo-dot';
    if (ui.demoMode) {
      els.syncDot.classList.add('demo');
      els.syncMeta.textContent = '示例预览中';
    } else if (snap && snap.syncing) {
      els.syncDot.classList.add('syncing');
      els.syncMeta.textContent = '同步中…';
    } else if (snap && snap.error) {
      els.syncDot.classList.add('error');
      els.syncMeta.textContent = '同步失败';
    } else if (snap && snap.lastSyncedAtMs) {
      els.syncMeta.textContent = `更新于 ${formatClock(snap.lastSyncedAtMs)}`;
    } else {
      els.syncMeta.textContent = '就绪';
    }

    els.demoToggleBtn.classList.toggle('active', ui.demoMode);
    els.demoToggleBtn.textContent = ui.demoMode ? '退回真实' : '示例预览';
    els.demoBanner.hidden = !ui.demoMode;

    const showScopeBanner = Boolean(!ui.demoMode && snap && !isAutoRepo);
    els.repoScopeBanner.hidden = !showScopeBanner;
    if (showScopeBanner) {
      els.repoScopeText.textContent = `当前仅浏览 ${repo} · 自动修改仍仅针对 ${autoRepo}`;
      els.returnAutoRepoBtn.textContent = `切回 ${autoRepo.split('/').pop() || autoRepo}`;
      els.returnAutoRepoBtn.disabled = ui.busyAction === 'selectRepo';
    }

    renderRepoMenu();

    if (snap && snap.error && !ui.demoMode) {
      els.errorBanner.textContent = `同步 GitHub 议题失败：${snap.error}`;
      els.errorBanner.hidden = false;
    } else if (snap && Array.isArray(snap.cliWarnings) && snap.cliWarnings.length > 0 && !ui.demoMode) {
      els.errorBanner.textContent = snap.cliWarnings[0];
      els.errorBanner.hidden = false;
    } else {
      els.errorBanner.hidden = true;
    }

    els.refreshBtn.disabled = Boolean(snap && snap.syncing) || ui.busyAction === 'refresh';
    els.sweepBtn.disabled = ui.busyAction === 'sweep';

    // Stats pills
    clearEl(els.statsStrip);
    const counts = (snap && snap.counts) || { open: 0, working: 0, needsYou: 0, waiting: 0, resolved: 0, total: 0 };
    const statDefs = [
      { id: 'open', label: '待处理', count: counts.open + counts.waiting },
      { id: 'working', label: '处理中', count: counts.working },
      { id: 'needs-you', label: '待确认', count: counts.needsYou },
      { id: 'resolved', label: '已解决', count: counts.resolved }
    ];
    for (const st of statDefs) {
      const btn = h(
        'button',
        {
          type: 'button',
          className: `stat-pill${ui.filter === st.id ? ' active' : ''}`,
          dataset: { tone: st.id },
          onclick: () => {
            const wasViewingDetail = ui.selectedNumber !== null;
            ui.filter = !wasViewingDetail && ui.filter === st.id ? 'all' : st.id;
            clearSelection();
            renderAll();
          }
        },
        [h('span', { className: 'stat-label', text: st.label }), h('span', { className: 'stat-num', text: st.count })]
      );
      els.statsStrip.appendChild(btn);
    }

    // Filter tabs
    clearEl(els.filterTabs);
    const countMap = {
      all: counts.total,
      open: counts.open + counts.waiting,
      working: counts.working,
      'needs-you': counts.needsYou,
      resolved: counts.resolved
    };
    for (const tab of FILTER_DEFS) {
      const active = ui.filter === tab.id;
      const btn = h(
        'button',
        {
          type: 'button',
          role: 'tab',
          'aria-selected': active ? 'true' : 'false',
          className: `filter-tab${active ? ' active' : ''}`,
          onclick: () => {
            ui.filter = tab.id;
            clearSelection();
            renderAll();
          }
        },
        [tab.label, h('span', { className: 'tab-count', text: countMap[tab.id] || 0 })]
      );
      els.filterTabs.appendChild(btn);
    }

    els.clearSearchBtn.hidden = !ui.search;
  }

  function renderList() {
    clearEl(els.issueList);
    const snap = ui.snapshot;
    const repo = (snap && snap.repo) || 'LMLXN/sakura-os';

    if (!snap) {
      els.issueList.appendChild(
        h('div', { className: 'empty-card' }, [
          h('div', { className: 'empty-title', text: '正在加载议题列表…' }),
          h('div', { className: 'empty-desc', text: `正在连接 GitHub 与 Orca 同步 ${repo} 的最新议题。` })
        ])
      );
      return;
    }

    const items = getFilteredIssues();

    if (snap.issues.length === 0) {
      els.issueList.appendChild(
        h('div', { className: 'empty-card' }, [
          h('div', { className: 'empty-icon', text: '✦', 'aria-hidden': 'true' }),
          h('div', { className: 'empty-title', text: '当前没有议题，一切很安静' }),
          h('div', {
            className: 'empty-desc',
            text: `${repo} 目前共有 0 条议题。你可以在 GitHub 新建一条反馈或需求，也可以先打开示例预览体验完整的修改过程看板。`
          }),
          h('div', { className: 'empty-actions' }, [
            h(
              'button',
              {
                type: 'button',
                className: 'btn btn-primary btn-sm',
                onclick: () => safeOpenGitHubUrl(`https://github.com/${repo}/issues/new`)
              },
              '在 GitHub 新建一条议题 ↗'
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'btn btn-secondary btn-sm',
                onclick: () => toggleDemoMode(true)
              },
              '打开示例预览'
            )
          ])
        ])
      );
      return;
    }

    if (items.length === 0) {
      els.issueList.appendChild(
        h('div', { className: 'empty-card' }, [
          h('div', { className: 'empty-title', text: '没有符合筛选条件的议题' }),
          h('div', { className: 'empty-desc', text: '试试切换上方状态标签，或清空搜索关键词。' }),
          h('div', { className: 'empty-actions' }, [
            h(
              'button',
              {
                type: 'button',
                className: 'btn btn-secondary btn-sm',
                onclick: () => {
                  ui.filter = 'all';
                  ui.search = '';
                  els.searchInput.value = '';
                  renderAll();
                }
              },
              '查看全部议题'
            )
          ])
        ])
      );
      return;
    }

    for (const issue of items) {
      const selected = ui.selectedNumber === issue.number;
      const children = [
        h('div', { className: 'card-top' }, [
          h('span', { className: 'issue-num', text: `#${issue.number}` }),
          buildStatusBadge(issue.fusedStatus, issue.fusedLabel)
        ]),
        h('div', { className: 'issue-title', text: issue.title }),
        issue.bodyPreview ? h('div', { className: 'issue-preview', text: issue.bodyPreview }) : null,
        h('div', { className: 'card-meta' }, [
          h('span', { text: `@${issue.author}` }),
          h('span', { text: '·' }),
          h('span', { text: formatRelativeTime(issue.updatedAt) }),
          issue.commentsCount > 0 ? h('span', { text: `· ${issue.commentsCount} 条讨论` }) : null
        ])
      ];

      if (issue.labels && issue.labels.length > 0) {
        children.push(
          h(
            'div',
            { className: 'label-row' },
            issue.labels.slice(0, 4).map((l) => buildSafeLabelPill(l))
          )
        );
      }

      if (issue.linked) {
        children.push(
          h('div', { className: 'linked-strip', title: issue.linked.headline }, [
            h('span', { className: 'status-dot', style: { color: 'var(--orca-primary, #7c6cf6)' } }),
            h('span', { className: 'linked-strip-text', text: issue.linked.headline })
          ])
        );
      }

      const card = h(
        'button',
        {
          type: 'button',
          className: `issue-card${selected ? ' selected' : ''}`,
          onclick: () => selectIssue(issue.number)
        },
        children
      );
      els.issueList.appendChild(card);
    }
  }

  function renderDetailSummaryTab(detail) {
    const frag = document.createDocumentFragment();
    const issue = detail.issue;
    const rs = detail.resultSummary || {};
    const imgCount = countImagesInText(issue.body);
    const metaParts = [`@${issue.author}`, formatRelativeTime(issue.createdAt)];
    if (imgCount > 0) metaParts.push(`${imgCount} 张图片`);

    // 0. Issue Body & Images directly visible at the top of the default tab
    frag.appendChild(
      h('div', { className: 'panel-card' }, [
        h('div', { className: 'section-heading' }, [
          '议题内容',
          h('span', { className: 'section-sub', text: metaParts.join(' · ') })
        ]),
        renderSafeRichText(issue.body, {
          issueNumber: issue.number,
          issueUrl: issue.url,
          isDemo: Boolean(detail.isDemo)
        })
      ])
    );

    // 1. Main Result / Status Highlight Card
    const cardChildren = [
      h('div', { className: 'section-heading' }, [
        'Antigravity 修改结果与进展',
        detail.worker && detail.worker.agent
          ? h('span', { className: 'section-sub', text: `执行助手：${detail.worker.agent}` })
          : null
      ])
    ];

    if (rs.question) {
      const qBox = h('div', { className: 'result-highlight needs-you' }, [
        h('div', { className: 'result-headline', text: '待确认方案' }),
        h('div', { className: 'result-body', text: rs.question.text })
      ]);
      if (Array.isArray(rs.question.options) && rs.question.options.length > 0) {
        qBox.appendChild(
          h(
            'div',
            { className: 'option-list' },
            rs.question.options.map((opt, idx) => h('div', { className: 'option-item', text: `${idx + 1}. ${opt}` }))
          )
        );
      }
      cardChildren.push(qBox);
    } else if (rs.headline || rs.body) {
      const boxTone = detail.fusedStatus === 'resolved' ? ' resolved' : '';
      cardChildren.push(
        h('div', { className: `result-highlight${boxTone}` }, [
          rs.headline ? h('div', { className: 'result-headline', text: rs.headline }) : null,
          rs.body ? h('div', { className: 'result-body', text: rs.body }) : null,
          rs.waitNote ? h('div', { className: 'muted-note', text: `等待说明：${rs.waitNote}` }) : null
        ])
      );
    } else {
      const snap = ui.snapshot;
      const isAutoRepo = !snap || snap.isAutoManagedRepo !== false;
      const autoRepo = (snap && snap.autoRepo) || 'LMLXN/sakura-os';
      cardChildren.push(
        h('div', {
          className: 'muted-note',
          text: isAutoRepo
            ? '这条议题目前还没有关联的 Antigravity 处理记录。点击上方「立即处理」即可让自动巡检接单处理。'
            : `当前正在浏览其他仓库的议题（自动巡检与修改仅针对 ${autoRepo}），可以直接在上方查看议题正文、附图与讨论。`
        })
      );
    }

    // 2. Checklist (update_steps)
    const checklist = detail.process && Array.isArray(detail.process.checklist) ? detail.process.checklist : [];
    if (checklist.length > 0) {
      const iconMap = { done: '✓', in_progress: '⏳', failed: '✕', skipped: '–', pending: '○' };
      const doneCount = checklist.filter((c) => c.status === 'done').length;
      cardChildren.push(
        h('div', { className: 'section-heading' }, [
          '执行计划清单',
          h('span', { className: 'section-sub', text: `${doneCount} / ${checklist.length} 已完成` })
        ])
      );
      cardChildren.push(
        h(
          'div',
          { className: 'checklist' },
          checklist.map((step) =>
            h('div', { className: `check-row check-${step.status}` }, [
              h('span', { className: 'check-icon', text: iconMap[step.status] || '○' }),
              h('span', { text: step.title })
            ])
          )
        )
      );
    }

    frag.appendChild(h('div', { className: 'panel-card' }, cardChildren));

    // 3. Modified Files Card
    const files = detail.process && Array.isArray(detail.process.modifiedFiles) ? detail.process.modifiedFiles : [];
    if (files.length > 0) {
      const actionLabel = { created: '新增', edited: '修改', diff: '改动' };
      frag.appendChild(
        h('div', { className: 'panel-card' }, [
          h('div', { className: 'section-heading' }, [
            '涉及改动文件',
            h('span', { className: 'section-sub', text: `${files.length} 个文件` })
          ]),
          h(
            'div',
            { className: 'chip-wrap' },
            files.map((f) =>
              h('span', { className: 'file-chip', title: f.path }, [
                h('span', { className: 'file-tag', text: actionLabel[f.action] || '改动' }),
                f.displayPath
              ])
            )
          )
        ])
      );
    }

    // 4. Verification Runs Card (aggregated by check category, latest status wins)
    const verifs = detail.process && Array.isArray(detail.process.verifications) ? detail.process.verifications : [];
    if (verifs.length > 0) {
      const passedCount = verifs.filter((v) => v.passed).length;
      frag.appendChild(
        h('div', { className: 'panel-card' }, [
          h('div', { className: 'section-heading' }, [
            '验证与构建记录',
            h('span', { className: 'section-sub', text: `${passedCount} / ${verifs.length} 项通过` })
          ]),
          h(
            'div',
            { className: 'timeline-list' },
            verifs.map((v, idx) => {
              const key = `verify:${idx}:${v.label}`;
              const expanded = ui.expandedSteps.has(key);
              const attempts = typeof v.attempts === 'number' && v.attempts > 1 ? v.attempts : 1;
              const priorFailures = typeof v.priorFailures === 'number' && v.priorFailures > 0 ? v.priorFailures : 0;
              let metaText = '';
              if (v.passed && priorFailures > 0) {
                metaText = `经 ${priorFailures} 次重试后通过（共 ${attempts} 次）`;
              } else if (!v.passed && attempts > 1) {
                metaText = `共尝试 ${attempts} 次，最近一次异常`;
              } else if (attempts > 1) {
                metaText = `共执行 ${attempts} 次`;
              }
              const compactCmd = String(v.command || '').replace(/\s+/g, ' ').trim();
              const hasDetail = Boolean(compactCmd || v.outputSnippet);
              return h('div', { className: 'verify-row-wrap' }, [
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'verify-row',
                    title: hasDetail ? '点击展开或收起命令与输出摘要' : undefined,
                    onclick: () => {
                      if (!hasDetail) return;
                      if (expanded) ui.expandedSteps.delete(key);
                      else ui.expandedSteps.add(key);
                      renderDetail();
                    }
                  },
                  [
                    h('div', { className: 'verify-main' }, [
                      h('div', { className: 'verify-head' }, [
                        h('span', { className: 'verify-label', text: v.label }),
                        metaText ? h('span', { className: 'verify-meta', text: metaText }) : null
                      ]),
                      compactCmd ? h('span', { className: 'verify-cmd', text: compactCmd }) : null
                    ]),
                    h('span', {
                      className: `verify-pill ${v.passed ? 'pass' : 'fail'}`,
                      text: v.passed ? '✓ 通过' : '✕ 异常'
                    })
                  ]
                ),
                expanded && hasDetail
                  ? h('pre', {
                      className: 'step-detail-pre verify-detail-pre',
                      text: [compactCmd ? `$ ${compactCmd}` : '', v.outputSnippet ? `\n${v.outputSnippet}` : '']
                        .filter(Boolean)
                        .join('\n')
                    })
                  : null
              ]);
            })
          )
        ])
      );
    }

    // 5. Orca Item Event Stream
    const events = detail.item && Array.isArray(detail.item.events) ? detail.item.events : [];
    if (events.length > 0) {
      frag.appendChild(
        h('div', { className: 'panel-card' }, [
          h('div', { className: 'section-heading' }, [
            `Orca 任务进展流（#${detail.item.item.number}）`,
            h('span', { className: 'section-sub', text: `${events.length} 条记录` })
          ]),
          h(
            'div',
            { className: 'timeline-list' },
            events
              .slice()
              .reverse()
              .map((ev) => {
                const key = `ev:${ev.id}`;
                const expanded = ui.expandedSteps.has(key);
                return h('div', { className: 'timeline-item' }, [
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'timeline-toggle',
                      onclick: () => {
                        if (!ev.detail) return;
                        if (expanded) ui.expandedSteps.delete(key);
                        else ui.expandedSteps.add(key);
                        renderDetail();
                      }
                    },
                    [
                      h('span', { className: 'step-badge step-note', text: '任务' }),
                      h('div', { className: 'step-body' }, [
                        h('div', { className: 'step-head' }, [
                          h('span', { className: 'step-title', text: ev.summary }),
                          h('span', { className: 'step-time', text: formatRelativeTime(ev.at) })
                        ]),
                        ev.detail && !expanded
                          ? h('span', { className: 'step-summary', text: '点击展开完整说明' })
                          : null
                      ])
                    ]
                  ),
                  ev.detail && expanded ? h('pre', { className: 'step-detail-pre', text: ev.detail }) : null
                ]);
              })
          )
        ])
      );
    }

    return frag;
  }

  function renderDetailTimelineTab(detail) {
    const proc = detail.process;
    const allSteps = proc && Array.isArray(proc.timeline) ? proc.timeline : [];
    const steps = ui.timelineOnlyKey
      ? allSteps.filter((s) => s.kind === 'edit' || s.kind === 'verify' || s.kind === 'error' || s.kind === 'note')
      : allSteps;

    const toolbar = h('div', { className: 'timeline-toolbar' }, [
      h('span', {
        className: 'section-heading',
        text: `修改过程时间线（${steps.length} 步）`
      }),
      h('div', { className: 'topbar-actions' }, [
        h(
          'button',
          {
            type: 'button',
            className: `btn btn-ghost btn-xs${ui.timelineOnlyKey ? ' active' : ''}`,
            onclick: () => {
              ui.timelineOnlyKey = !ui.timelineOnlyKey;
              renderDetail();
            }
          },
          ui.timelineOnlyKey ? '查看全部步骤' : '仅看改动与验证'
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary btn-xs',
            disabled: ui.detailLoading,
            onclick: () => loadIssueDetail(detail.issue.number, true)
          },
          ui.detailLoading ? '刷新中…' : '刷新实时进度'
        )
      ])
    ]);

    if (steps.length === 0) {
      return h('div', { className: 'panel-card' }, [
        toolbar,
        h('div', {
          className: 'muted-note',
          text: proc
            ? '当前筛选条件下没有可展示的过程步骤，可点击「查看全部步骤」或稍后刷新。'
            : '这条议题还没有关联的 Antigravity 执行过程日志。'
        })
      ]);
    }

    const list = h(
      'div',
      { className: 'timeline-list' },
      steps.map((step) => {
        const key = `step:${step.id}`;
        const expanded = ui.expandedSteps.has(key);
        return h('div', { className: 'timeline-item' }, [
          h(
            'button',
            {
              type: 'button',
              className: 'timeline-toggle',
              onclick: () => {
                if (!step.detail) return;
                if (expanded) ui.expandedSteps.delete(key);
                else ui.expandedSteps.add(key);
                renderDetail();
              }
            },
            [
              h('span', {
                className: `step-badge step-${step.kind}`,
                text: STEP_KIND_LABEL[step.kind] || '步骤'
              }),
              h('div', { className: 'step-body' }, [
                h('div', { className: 'step-head' }, [
                  h('span', { className: 'step-title', text: step.title }),
                  h('span', { className: 'step-time', text: step.timestamp ? formatClock(step.timestamp) : '' })
                ]),
                h('span', { className: 'step-summary', text: step.summary })
              ])
            ]
          ),
          step.detail && expanded ? h('pre', { className: 'step-detail-pre', text: step.detail }) : null
        ]);
      })
    );

    const children = [toolbar, list];
    if (proc && proc.truncated) {
      children.push(
        h('div', {
          className: 'muted-note',
          text: '提示：该次任务的完整过程较长，看板已自动摘要展示关键步骤；需要查看完整上下文可点击上方「打开 Antigravity 窗口」。'
        })
      );
    }

    return h('div', { className: 'panel-card' }, children);
  }

  function renderDetailDiscussionTab(detail) {
    const frag = document.createDocumentFragment();
    const issue = detail.issue;
    const richCtx = {
      issueNumber: issue.number,
      issueUrl: issue.url,
      isDemo: Boolean(detail.isDemo)
    };

    const comments = Array.isArray(issue.comments) ? issue.comments : [];
    frag.appendChild(
      h('div', { className: 'panel-card' }, [
        h('div', { className: 'section-heading' }, [
          'GitHub 评论讨论',
          h('span', { className: 'section-sub', text: `${comments.length} 条` })
        ]),
        comments.length === 0
          ? h('div', { className: 'muted-note', text: '这条议题暂时还没有评论（议题正文和附图可直接在上方的「议题与进展」里查看）。' })
          : h(
              'div',
              { className: 'timeline-list' },
              comments.map((c) =>
                h('div', { className: 'comment-card' }, [
                  h('div', { className: 'comment-head' }, [
                    h('span', { className: 'comment-author', text: `@${c.author}` }),
                    h('span', { text: formatRelativeTime(c.createdAt) })
                  ]),
                  renderSafeRichText(c.body, richCtx)
                ])
              )
            )
      ])
    );

    return frag;
  }

  function renderDetail() {
    const hasSelection = ui.selectedNumber !== null;
    els.workspaceGrid.classList.toggle('has-selection', hasSelection);
    clearEl(els.detailContent);

    if (!hasSelection) {
      els.detailContent.appendChild(
        h('div', { className: 'empty-card' }, [
          h('div', { className: 'empty-icon', text: '◈', 'aria-hidden': 'true' }),
          h('div', { className: 'empty-title', text: '点选左侧任意一条议题' }),
          h('div', {
            className: 'empty-desc',
            text: '在这里可以看到 Antigravity 修改这条议题的每一步过程、改动文件、验证结果与讨论记录。'
          })
        ])
      );
      return;
    }

    // Back bar (visible in narrow sidebar mode)
    els.detailContent.appendChild(
      h('div', { className: 'back-btn-wrap' }, [
        h(
          'button',
          {
            type: 'button',
            className: 'btn btn-ghost btn-sm',
            onclick: () => {
              clearSelection();
              renderAll();
            }
          },
          '← 返回议题列表'
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'btn btn-ghost btn-xs',
            disabled: ui.detailLoading,
            onclick: () => loadIssueDetail(ui.selectedNumber, true)
          },
          ui.detailLoading ? '同步中…' : '刷新详情'
        )
      ])
    );

    if (ui.detailLoading && !ui.detail) {
      els.detailContent.appendChild(
        h('div', { className: 'empty-card' }, [
          h('div', { className: 'empty-title', text: `正在加载议题 #${ui.selectedNumber}…` }),
          h('div', { className: 'empty-desc', text: '正在读取 GitHub 讨论、Orca 任务状态与 Antigravity 修改过程。' })
        ])
      );
      return;
    }

    if (ui.detailError && !ui.detail) {
      els.detailContent.appendChild(
        h('div', { className: 'empty-card' }, [
          h('div', { className: 'empty-title', text: '读取详情遇到问题' }),
          h('div', { className: 'empty-desc', text: ui.detailError }),
          h(
            'button',
            {
              type: 'button',
              className: 'btn btn-secondary btn-sm',
              onclick: () => loadIssueDetail(ui.selectedNumber, true)
            },
            '重试'
          )
        ])
      );
      return;
    }

    const detail = ui.detail;
    if (!detail) return;

    const issue = detail.issue;
    const focus = detail.focus || {};
    const canJump = Boolean(focus.canFocusTerminal || focus.canResumeSession || focus.canOpenWorkspace);
    const jumpLabel = focus.canFocusTerminal
      ? '聚焦运行中 Antigravity'
      : focus.canResumeSession
        ? '恢复 Antigravity 对话'
        : focus.canOpenWorkspace
          ? '打开对应工作区'
          : '打开 Antigravity 窗口';

    const actionButtons = [
      h(
        'button',
        {
          type: 'button',
          className: canJump ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm',
          disabled: ui.busyAction === 'focus' || (!canJump && !ui.demoMode),
          title: canJump
            ? focus.workspaceLabel || '跳转到对应的 Antigravity 窗口或工作区'
            : '当前没有关联到可跳转的窗口或工作区',
          onclick: () => handleFocusWork(detail)
        },
        ui.busyAction === 'focus' ? '切换中…' : jumpLabel
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          onclick: () => safeOpenGitHubUrl(issue.url)
        },
        '在 GitHub 查看 ↗'
      )
    ];

    const isAutoRepo = !ui.snapshot || ui.snapshot.isAutoManagedRepo !== false;
    if (issue.state === 'OPEN' && detail.fusedStatus !== 'working' && isAutoRepo) {
      actionButtons.push(
        h(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            disabled: ui.busyAction === 'sweep',
            onclick: () => handleTriggerSweep(issue.number)
          },
          ui.busyAction === 'sweep' ? '触发中…' : '立即处理'
        )
      );
    }

    if (issue.state === 'OPEN' && !detail.isDemo) {
      actionButtons.push(
        h(
          'button',
          {
            type: 'button',
            className: 'btn btn-success btn-sm',
            disabled: ui.busyAction === 'close',
            onclick: () => {
              ui.showCloseConfirm = !ui.showCloseConfirm;
              renderDetail();
            }
          },
          '标记为已解决'
        )
      );
    }

    const headerChildren = [
      h('div', { className: 'detail-header-top' }, [
        h('div', { className: 'card-meta' }, [
          h('span', { className: 'issue-num', text: `#${issue.number}` }),
          detail.item ? h('span', { className: 'gh-label', text: `Orca 任务 #${detail.item.item.number}` }) : null,
          detail.isDemo ? h('span', { className: 'gh-label', text: '演示示例' }) : null
        ]),
        buildStatusBadge(detail.fusedStatus, detail.fusedLabel)
      ]),
      h('div', { className: 'detail-title', text: issue.title }),
      h('div', { className: 'card-meta' }, [
        h('span', { text: `发起人 @${issue.author}` }),
        h('span', { text: '·' }),
        h('span', { text: `更新于 ${formatRelativeTime(issue.updatedAt)}` }),
        focus.workspaceLabel ? h('span', { text: `· 工作区 ${focus.workspaceLabel}` }) : null
      ])
    ];

    if (issue.labels && issue.labels.length > 0) {
      headerChildren.push(
        h(
          'div',
          { className: 'label-row' },
          issue.labels.map((l) => buildSafeLabelPill(l))
        )
      );
    }

    headerChildren.push(h('div', { className: 'action-bar' }, actionButtons));

    if (ui.showCloseConfirm && issue.state === 'OPEN' && !detail.isDemo) {
      const textarea = h('textarea', {
        className: 'confirm-textarea',
        placeholder: '可选：补充一句解决说明并同步留言到 GitHub 议题…',
        oninput: (ev) => {
          ui.closeComment = ev.target.value;
        }
      });
      textarea.value = ui.closeComment;

      headerChildren.push(
        h('div', { className: 'confirm-box' }, [
          h('div', { className: 'confirm-title', text: `确认将议题 #${issue.number} 标记为已解决并关闭？` }),
          textarea,
          h('div', { className: 'confirm-actions' }, [
            h(
              'button',
              {
                type: 'button',
                className: 'btn btn-ghost btn-xs',
                onclick: () => {
                  ui.showCloseConfirm = false;
                  renderDetail();
                }
              },
              '取消'
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'btn btn-primary btn-xs',
                disabled: ui.busyAction === 'close',
                onclick: () => handleConfirmClose(issue.number)
              },
              ui.busyAction === 'close' ? '正在关闭…' : '确认关闭议题'
            )
          ])
        ])
      );
    }

    els.detailContent.appendChild(h('div', { className: 'panel-card' }, headerChildren));

    // Detail Sub-tabs
    const timelineCount = detail.process && Array.isArray(detail.process.timeline) ? detail.process.timeline.length : 0;
    const commentCount = Array.isArray(issue.comments) ? issue.comments.length : 0;
    const subTabs = [
      { id: 'summary', label: '议题与进展' },
      { id: 'timeline', label: `修改过程 (${timelineCount})` },
      { id: 'discussion', label: `评论讨论 (${commentCount})` }
    ];
    els.detailContent.appendChild(
      h(
        'div',
        { className: 'sub-tabs', role: 'tablist' },
        subTabs.map((t) =>
          h(
            'button',
            {
              type: 'button',
              role: 'tab',
              'aria-selected': ui.detailTab === t.id ? 'true' : 'false',
              className: `sub-tab${ui.detailTab === t.id ? ' active' : ''}`,
              onclick: () => {
                ui.detailTab = t.id;
                renderDetail();
              }
            },
            t.label
          )
        )
      )
    );

    if (ui.detailTab === 'summary') {
      els.detailContent.appendChild(renderDetailSummaryTab(detail));
    } else if (ui.detailTab === 'timeline') {
      els.detailContent.appendChild(renderDetailTimelineTab(detail));
    } else {
      els.detailContent.appendChild(renderDetailDiscussionTab(detail));
    }

    if (Array.isArray(detail.warnings) && detail.warnings.length > 0 && !detail.isDemo) {
      els.detailContent.appendChild(h('div', { className: 'muted-note', text: detail.warnings.join(' · ') }));
    }
  }

  function renderAll() {
    renderTopbar();
    renderList();
    renderDetail();
  }

  async function loadBoard(forceRefresh) {
    if (forceRefresh) ui.busyAction = 'refresh';
    renderTopbar();
    try {
      const snap = await window.orca.plugin.request('issues.list', {
        forceRefresh: Boolean(forceRefresh),
        demo: ui.demoMode
      });
      ui.snapshot = snap;
      if (!ui.filterInitialized) {
        ui.filterInitialized = true;
      }
      if (ui.selectedNumber !== null && !snap.issues.some((i) => i.number === ui.selectedNumber)) {
        ui.selectedNumber = null;
        ui.detail = null;
      }
    } catch (err) {
      showToast(`刷新列表失败：${err && err.message ? err.message : String(err)}`);
    } finally {
      if (ui.busyAction === 'refresh') ui.busyAction = null;
      renderAll();
    }
  }

  async function loadIssueDetail(issueNumber, forceRefresh) {
    if (issueNumber === null || issueNumber === undefined) return;
    ui.detailLoading = true;
    ui.detailError = null;
    renderDetail();
    try {
      const detail = await window.orca.plugin.request('issues.getDetail', {
        number: issueNumber,
        forceRefresh: Boolean(forceRefresh),
        demo: ui.demoMode
      });
      if (ui.selectedNumber === issueNumber) {
        ui.detail = detail;
      }
    } catch (err) {
      if (ui.selectedNumber === issueNumber) {
        ui.detailError = err && err.message ? err.message : '加载议题详情失败';
      }
    } finally {
      ui.detailLoading = false;
      renderDetail();
    }
  }

  function selectIssue(issueNumber) {
    ui.selectedNumber = issueNumber;
    ui.detail = null;
    ui.detailError = null;
    ui.detailTab = 'summary';
    ui.showCloseConfirm = false;
    ui.closeComment = '';
    ui.expandedSteps.clear();
    renderAll();
    void loadIssueDetail(issueNumber, false);
  }

  function toggleDemoMode(next) {
    ui.demoMode = typeof next === 'boolean' ? next : !ui.demoMode;
    ui.selectedNumber = null;
    ui.detail = null;
    ui.showCloseConfirm = false;
    ui.filter = 'all';
    void loadBoard(false);
  }

  async function handleFocusWork(detail) {
    ui.busyAction = 'focus';
    renderDetail();
    try {
      const f = detail.focus || {};
      const res = await window.orca.plugin.request('issues.focusWork', {
        number: detail.issue.number,
        dispatchId: f.dispatchId || null,
        terminalId: f.terminalId || null,
        workspaceId: f.workspaceId || null,
        sessionId: f.sessionId || null,
        agent: f.agent || null,
        demo: ui.demoMode
      });
      showToast(res && res.message ? res.message : '操作已完成');
    } catch (err) {
      showToast(`切换窗口失败：${err && err.message ? err.message : String(err)}`);
    } finally {
      ui.busyAction = null;
      renderDetail();
    }
  }

  async function handleTriggerSweep(issueNumber) {
    ui.busyAction = 'sweep';
    renderAll();
    try {
      const res = await window.orca.plugin.request('issues.triggerNow', {
        number: issueNumber,
        demo: ui.demoMode
      });
      showToast(res && res.message ? res.message : '已触发自动巡检');
    } catch (err) {
      showToast(`触发巡检失败：${err && err.message ? err.message : String(err)}`);
    } finally {
      ui.busyAction = null;
      renderAll();
    }
  }

  async function handleConfirmClose(issueNumber) {
    ui.busyAction = 'close';
    renderDetail();
    try {
      const res = await window.orca.plugin.request('issues.closeIssue', {
        number: issueNumber,
        comment: ui.closeComment,
        confirmed: true,
        demo: ui.demoMode
      });
      showToast(res && res.message ? res.message : '议题已关闭');
      if (res && res.ok) {
        ui.showCloseConfirm = false;
        ui.closeComment = '';
        if (res.snapshot) ui.snapshot = res.snapshot;
        await loadIssueDetail(issueNumber, false);
      }
    } catch (err) {
      showToast(`关闭议题失败：${err && err.message ? err.message : String(err)}`);
    } finally {
      ui.busyAction = null;
      renderAll();
    }
  }

  async function loadRepos(forceRefresh) {
    ui.reposLoading = true;
    ui.reposError = null;
    renderRepoMenu();
    try {
      const res = await window.orca.plugin.request('issues.listRepos', {
        forceRefresh: Boolean(forceRefresh),
        demo: ui.demoMode
      });
      ui.repos = Array.isArray(res && res.repos) ? res.repos : [];
      ui.reposError = (res && res.error) || null;
    } catch (err) {
      ui.reposError = err && err.message ? err.message : '读取仓库列表失败';
    } finally {
      ui.reposLoading = false;
      renderRepoMenu();
    }
  }

  function toggleRepoMenu(next) {
    const open = typeof next === 'boolean' ? next : !ui.repoMenuOpen;
    ui.repoMenuOpen = open;
    renderRepoMenu();
    if (open) {
      void loadRepos(ui.repos.length === 0);
    }
  }

  async function handleSelectRepo(rawRepo) {
    const target = String(rawRepo || '').trim();
    if (!target) return;
    if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(target)) {
      showToast('请输入合法的仓库名，格式为 owner/repo（例如 LMLXN/sakura-os）');
      return;
    }

    ui.repoMenuOpen = false;
    ui.busyAction = 'selectRepo';
    ui.filter = 'all';
    ui.search = '';
    els.searchInput.value = '';
    clearSelection();
    renderAll();

    try {
      const snap = await window.orca.plugin.request('issues.selectRepo', {
        repo: target,
        demo: ui.demoMode
      });
      ui.snapshot = snap;
      els.customRepoInput.value = '';
      if (snap && snap.error) {
        showToast(`切换仓库失败：${snap.error}`);
      } else {
        const hint = snap && snap.isAutoManagedRepo === false ? '（仅查看，自动修改仍针对主项目）' : '';
        showToast(`已切换到 ${target}${hint}`);
      }
    } catch (err) {
      showToast(`切换仓库失败：${err && err.message ? err.message : String(err)}`);
    } finally {
      ui.busyAction = null;
      renderAll();
    }
  }

  // Event bindings
  els.repoSwitcherBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    toggleRepoMenu();
  });

  els.refreshReposBtn.addEventListener('click', () => {
    void loadRepos(true);
  });

  els.customRepoForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    void handleSelectRepo(els.customRepoInput.value);
  });

  els.returnAutoRepoBtn.addEventListener('click', () => {
    const autoRepo = (ui.snapshot && ui.snapshot.autoRepo) || 'LMLXN/sakura-os';
    void handleSelectRepo(autoRepo);
  });

  els.repoLinkBtn.addEventListener('click', () => {
    const repo = (ui.snapshot && ui.snapshot.repo) || 'LMLXN/sakura-os';
    safeOpenGitHubUrl(`https://github.com/${repo}/issues`);
  });

  document.addEventListener('click', (ev) => {
    if (!ui.repoMenuOpen) return;
    if (els.repoMenu.contains(ev.target) || els.repoSwitcherBtn.contains(ev.target)) return;
    toggleRepoMenu(false);
  });

  els.refreshBtn.addEventListener('click', () => {
    void loadBoard(true);
  });

  els.sweepBtn.addEventListener('click', () => {
    void handleTriggerSweep(ui.selectedNumber || undefined);
  });

  els.demoToggleBtn.addEventListener('click', () => toggleDemoMode());
  els.exitDemoBtn.addEventListener('click', () => toggleDemoMode(false));

  els.searchInput.addEventListener('input', (ev) => {
    ui.search = ev.target.value || '';
    if (ui.selectedNumber !== null) clearSelection();
    renderAll();
  });

  els.clearSearchBtn.addEventListener('click', () => {
    ui.search = '';
    els.searchInput.value = '';
    if (ui.selectedNumber !== null) clearSelection();
    renderAll();
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (ui.lightbox) {
        closeLightbox();
      } else if (ui.repoMenuOpen) {
        toggleRepoMenu(false);
      }
    }
  });

  if (window.orca && window.orca.plugin) {
    window.orca.plugin.on('issues.state', (nextSnap) => {
      if (ui.demoMode) return;
      ui.snapshot = nextSnap;
      renderAll();
    });
  }

  if (window.orca && typeof window.orca.on === 'function') {
    window.orca.on('theme', () => {
      renderAll();
    });
  }

  // Initial load
  void loadBoard(false);
})();
