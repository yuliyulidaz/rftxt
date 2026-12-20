/**
 * rofan.ai 대화 추출 북마클릿 v0.0.2 (Clean)
 * 대화 페이지에서 실행하면 상태창과 요약을 제외한 대화를 txt 파일로 다운로드합니다.
 *
 * 로드 방식: 초기 스크롤 → ∧ 버튼 반복 클릭으로 이전 대화 로드
 */
(async function () {
  // === 오버레이 UI ===
  const overlay = document.createElement('div');
  overlay.style.cssText =
    'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.7);' +
    'color:#fff;display:flex;align-items:center;justify-content:center;z-index:99999;' +
    'font-size:18px;font-family:sans-serif;flex-direction:column;gap:12px;';
  const statusText = document.createElement('div');
  statusText.textContent = '소중한 순간을 모두 불러오는 중.';
  const statusText2 = document.createElement('div');
  statusText2.textContent = '이대로 가만히 기다려주세요.';
  statusText2.style.fontSize = '16px';
  const progressText = document.createElement('div');
  progressText.style.fontSize = '14px';
  progressText.style.opacity = '0.7';
  const cancelBtn = document.createElement('div');
  cancelBtn.textContent = '실행 취소';
  cancelBtn.style.cssText =
    'margin-top:12px;padding:5px 16px;background:rgba(255,255,255,0.15);' +
    'border:1px solid rgba(255,255,255,0.3);border-radius:4px;cursor:pointer;' +
    'font-size:11px;transition:background 0.2s;';
  cancelBtn.onmouseenter = function() { cancelBtn.style.background = 'rgba(255,80,80,0.5)'; };
  cancelBtn.onmouseleave = function() { cancelBtn.style.background = 'rgba(255,255,255,0.15)'; };
  let cancelled = false;
  cancelBtn.onclick = function() { cancelled = true; };

  overlay.appendChild(statusText);
  overlay.appendChild(statusText2);
  overlay.appendChild(progressText);
  overlay.appendChild(cancelBtn);
  document.body.appendChild(overlay);

  function updateStatus(msg, msg2, detail) {
    statusText.textContent = msg;
    if (msg2 !== undefined) statusText2.textContent = msg2;
    if (detail !== undefined) progressText.textContent = detail;
  }

  const delay = (ms) => new Promise((r) => setTimeout(r, ms));

  const clean = true;
  const rowSelector = [
    'div.mt-5', '[data-message-id]', '[data-message-author-role]',
    '[data-role="user"]', '[data-role="assistant"]', '[data-role="character"]',
    '.chat-message'
  ].join(',');
  const messageSelector = [
    rowSelector, 'div[style*="font-size"]', 'span[style*="font-size"]',
    '[data-message-content]', '.message-content', '.markdown', '.markdown-body',
    '.prose', '.whitespace-pre-wrap', '.whitespace-pre-line', 'p', 'blockquote', 'pre'
  ].join(',');

  // === 스크롤 컨테이너 찾기 ===
  function findScrollContainer() {
    const candidates = document.querySelectorAll('div');
    for (const div of candidates) {
      const style = getComputedStyle(div);
      if (
        (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
        div.scrollHeight > div.clientHeight &&
        div.clientHeight > 200
      ) {
        if (div.querySelector('div.mt-5') || div.querySelector('p.mt-1')) {
          return div;
        }
      }
    }
    // 짧은 대화는 아직 스크롤이 생기지 않을 수 있다.
    for (const div of candidates) {
      const style = getComputedStyle(div);
      if ((style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          div.clientHeight > 0 && div.querySelector(rowSelector + ',p.mt-1')) return div;
    }
    let best = null;
    let bestHeight = 0;
    for (const div of candidates) {
      const style = getComputedStyle(div);
      if (
        (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
        div.scrollHeight > div.clientHeight &&
        div.scrollHeight > bestHeight
      ) {
        best = div;
        bestHeight = div.scrollHeight;
      }
    }
    return best && best.querySelector(messageSelector) ? best : null;
  }

  const container = findScrollContainer();
  if (!container) {
    updateStatus('스크롤 컨테이너를 찾을 수 없습니다.');
    setTimeout(() => overlay.remove(), 2000);
    return;
  }

  // === ∧ 버튼 찾기 함수 ===
  // SVG가 포함된 작은 클릭 가능 요소 중 수직으로 쌍을 이루는 것을 찾아 위쪽을 반환
  function findUpButton() {
    const svgs = document.querySelectorAll('svg');
    const candidates = [];
    for (const svg of svgs) {
      const parent = svg.closest('button, [role="button"], div[class*="cursor"], div[onclick], a');
      const el = parent || svg.parentElement;
      if (!el || el.closest('header, nav, aside, form, dialog, [role="toolbar"], [role="dialog"], .justify-end.items-center')) continue;
      if (el.closest('[data-message-id], [data-message-author-role], .prose, .markdown, p, [contenteditable="true"]')) continue;
      const label = [el.title, el.getAttribute('aria-label'), el.textContent].join(' ');
      if (/삭제|수정|편집|재생성|공유|북마크|신고|설정|전송|delete|edit|regenerate|share|bookmark|report|settings|send/i.test(label)) continue;
      const rect = el.getBoundingClientRect();
      // 작은 클릭 가능 요소 (아이콘 버튼 크기)
      if (rect.width > 10 && rect.width < 80 && rect.height > 10 && rect.height < 80 &&
          rect.top > 0 && rect.bottom < window.innerHeight) {
        candidates.push({ el: el, rect: rect });
      }
    }
    // 수직으로 가까이 있는 쌍 찾기 (∧∨ 버튼)
    for (let i = 0; i < candidates.length; i++) {
      for (let j = i + 1; j < candidates.length; j++) {
        const a = candidates[i], b = candidates[j];
        const xDiff = Math.abs(a.rect.left - b.rect.left);
        const yDiff = Math.abs(a.rect.top - b.rect.top);
        // 수평 위치 비슷하고, 수직으로 가까이 쌍을 이루는 것
        if (xDiff < 20 && yDiff > 20 && yDiff < 120) {
          // 위에 있는 것이 ∧ 버튼
          return a.rect.top < b.rect.top ? a.el : b.el;
        }
      }
    }
    return null;
  }

  // === UI 요소 숨기기 (오클릭 방지) ===
  const hiddenElements = [];

  function isToolbar(el) {
    return el.matches('.justify-end.items-center') &&
      el.querySelector('button, svg, [role="button"]') &&
      !el.querySelector('p.mt-1, .prose, .markdown, [data-message-content], div[style*="font-size"]');
  }

  function hideUIElements() {
    // 컨테이너 내 툴바 (북마크/댓글/편집/삭제/새로고침)
    container.querySelectorAll('.justify-end.items-center').forEach((toolbar) => {
      if (toolbar.style.display !== 'none' && isToolbar(toolbar)) {
        hiddenElements.push({ el: toolbar, prev: toolbar.style.display });
        toolbar.style.display = 'none';
      }
    });
    // 상단 헤더의 이미지 보기/설정 버튼
    document.querySelectorAll('button[title="이미지 보기"], button[title="설정"]').forEach((btn) => {
      if (btn.style.display !== 'none') {
        hiddenElements.push({ el: btn, prev: btn.style.display });
        btn.style.display = 'none';
      }
    });
    // 상단 헤더의 점 세개 메뉴 버튼 (title 없는 헤더 내 버튼)
    document.querySelectorAll('header button').forEach((btn) => {
      if (btn.style.display !== 'none' && !hiddenElements.some(h => h.el === btn)) {
        hiddenElements.push({ el: btn, prev: btn.style.display });
        btn.style.display = 'none';
      }
    });
  }

  function restoreUIElements() {
    hiddenElements.forEach(({ el, prev }) => { el.style.display = prev; });
  }

  hideUIElements();

  // === Step 1: 초기 스크롤 (∧ 버튼 출현 유도) ===
  updateStatus('대화 로딩 준비 중...', '', 'v0.0.2 · 이전 대화 찾는 중');

  // 맨 위로 스크롤 시도
  for (let i = 0; i < 10 && !cancelled; i++) {
    container.scrollTop = 0;
    container.scrollBy(0, -container.clientHeight);
    container.dispatchEvent(new Event('scroll', { bubbles: true }));
    await delay(300);
    if (findUpButton()) break;
  }

  // === Step 2: ∧ 버튼 반복 클릭 (폴링 방식) ===
  let clickCount = 0;
  const maxClicks = 2000;
  let exitReason = '';

  // 클릭 후 로딩 완료 대기: 버튼 사라짐 확인 → 버튼 재출현 대기
  async function waitForLoadComplete() {
    // Phase 1: 버튼이 사라지는 것을 확인 (최대 3초)
    for (let i = 0; i < 6 && !cancelled; i++) {
      await delay(500);
      if (!findUpButton()) break; // 사라짐 확인
    }
    // Phase 2: 버튼이 다시 나타나거나 25초 경과할 때까지 대기
    for (let i = 0; i < 25 && !cancelled; i++) {
      await delay(1000);
      updateStatus('소중한 순간을 모두 불러오는 중.', '이대로 가만히 기다려주세요.', clickCount + '회 클릭 | 로딩 대기 ' + (i + 1) + '/25초');
      if (findUpButton()) return true; // 버튼 돌아옴 = 로딩 완료
    }
    return false; // 25초 동안 버튼 안 돌아옴
  }

  while (clickCount < maxClicks && !cancelled) {
    // 버튼 찾기 (없으면 15초까지 폴링 대기)
    let upBtn = findUpButton();
    if (!upBtn) {
      // 로딩 중 버튼 사라진 상태 — 돌아올 때까지 대기
      for (let i = 0; i < 15 && !cancelled; i++) {
        await delay(1000);
        updateStatus('소중한 순간을 모두 불러오는 중.', '이대로 가만히 기다려주세요.', '버튼 대기 ' + (i + 1) + '/15초 (클릭 ' + clickCount + '회)');
        upBtn = findUpButton();
        if (upBtn) break;
      }
      if (!upBtn) {
        // 스크롤로 버튼 재출현 유도
        container.scrollTop = 0;
        container.dispatchEvent(new Event('scroll', { bubbles: true }));
        await delay(2000);
        upBtn = findUpButton();
      }
      if (!upBtn) {
        for (let i = 0; i < 10 && !cancelled; i++) {
          await delay(1000);
          updateStatus('모든 순간이 담겼는지 확인 중...', '', (i + 1) + '/10초 | 클릭 ' + clickCount + '회');
          upBtn = findUpButton();
          if (upBtn) break;
        }
        if (!upBtn) {
          exitReason = '최상단 도달 (클릭 ' + clickCount + '회)';
          break;
        }
      }
    }

    // 클릭 & 로딩 완료 대기
    if (cancelled) break;
    upBtn.click();
    clickCount++;
    hideUIElements();
    const loaded = await waitForLoadComplete();

    if (!loaded) {
      let found = false;
      for (let i = 0; i < 10 && !cancelled; i++) {
        await delay(1000);
        updateStatus('모든 순간이 담겼는지 확인 중...', '', (i + 1) + '/10초 | 클릭 ' + clickCount + '회');
        if (findUpButton()) { found = true; break; }
      }
      if (!found) {
        exitReason = '최상단 도달 (클릭 ' + clickCount + '회)';
        break;
      }
    }
  }

  if (cancelled) {
    restoreUIElements();
    updateStatus('실행이 취소되었습니다.', '', '클릭 ' + clickCount + '회 진행 후 취소');
    setTimeout(() => overlay.remove(), 2000);
    return;
  }

  if (clickCount >= maxClicks) exitReason = '최대 클릭 ' + maxClicks + '회 도달';

  restoreUIElements();
  updateStatus('텍스트 추출 중...', '', '');
  await delay(500);
  if (cancelled) {
    overlay.remove();
    return;
  }

  // 메시지 바깥의 조작 버튼과 숨긴 화면은 읽지 않는다.
  // user-select 속성 하나만으로 본문을 통째로 제외하지 않는다.
  const controls = [
    'button', 'input', 'textarea', 'select', 'option', 'svg', 'script', 'style',
    'noscript', 'template', 'nav', 'header', 'footer', 'aside', 'dialog', 'time',
    '[contenteditable="true"]', '[role="toolbar"]', '[role="menu"]',
    '[role="dialog"]', '[role="tooltip"]', '[role="button"]', '[role="status"]',
    '[aria-hidden="true"]', '[hidden]', '.sr-only'
  ].join(',');

  function skip(el) {
    if (el.matches(controls) || isToolbar(el)) return true;
    if (clean && el.matches('details, sub')) return true;
    if (el.style.userSelect === 'none' && !el.childElementCount &&
        /^(공유|복사|삭제|편집|수정|재생성|북마크|신고|설정)$/.test(el.textContent.trim())) return true;
    const style = getComputedStyle(el);
    return style.display === 'none' || style.visibility === 'hidden';
  }

  // 새 본문은 글자 크기를 상속받거나 span과 br만으로 구성될 수 있다.
  // 메시지 하나를 찾으면 그 안의 중첩된 본문을 별개 메시지로 다시 수집하지 않는다.
  function isMessage(el) {
    if (!el.matches('div, section, article, span')) return el.matches(messageSelector);
    // 여러 대화를 묶는 바깥 div를 한 사람의 메시지로 취급하지 않는다.
    if (el.matches(rowSelector)) {
      return [...el.children].filter(child => child.matches(rowSelector)).length < 2;
    }
    if (el.querySelector(rowSelector)) return false;
    if (el.matches(messageSelector)) return true;
    if ([...el.children].some(child => child.matches('p, br, i, em, strong, span:not(.sr-only)'))) return true;
    // 별도 서식이 없는 말풍선은 확인된 메시지 바로 옆에서만 허용한다.
    return !el.childElementCount && (el.previousElementSibling?.matches(messageSelector) ||
      el.nextElementSibling?.matches(messageSelector));
  }

  function readMessage(root) {
    let text = '';
    function newline() {
      if (text && !text.endsWith('\n')) text += '\n';
    }
    function visit(el) {
      for (const node of el.childNodes) {
        if (node.nodeType === Node.TEXT_NODE) {
          if (node.data.trim() || !/[\r\n]/.test(node.data)) text += node.data;
          continue;
        }
        if (node.nodeType !== Node.ELEMENT_NODE || skip(node)) continue;
        if (node.tagName === 'BR') {
          text += '\n';
          continue;
        }
        const block = node.matches('p, div, section, article, li, tr, pre, blockquote, h1, h2, h3, h4, h5, h6, details, summary');
        if (block) newline();
        visit(node);
        if (block) newline();
      }
    }
    visit(root);
    return text.replace(/[ \t]*\n[ \t]*/g, '\n').trim();
  }

  // 요약 제거는 이번 메시지 안에서만 적용한다. 다음 답변까지 지우지 않는다.
  function removeSummaryBlocks(text) {
    return text.replace(/(^|\n)[ \t]*(?:[▶▼]?\s*🗂\uFE0F?\s*상황\s*요약|#{0,3}\s*📌\s*미래\s*약속)[\s\S]*?(?=\n\n\n|\n\n[^\-{|#]|$)/g, '')
      .replace(/\n{3,}/g, '\n\n').trim();
  }

  const lines = [];
  function collect(parent) {
    for (const el of parent.children) {
      if (skip(el)) continue;
      if (!isMessage(el)) {
        collect(el);
        continue;
      }
      const text = readMessage(el);
      const line = clean ? removeSummaryBlocks(text) : text;
      if (line) lines.push(line);
    }
  }

  collect(container);
  if (!lines.length) {
    updateStatus('추출할 대화를 찾을 수 없습니다.', '대화창에서 다시 실행해 주세요.', '');
    setTimeout(() => overlay.remove(), 3500);
    return;
  }
  const fullText = lines.join('\n\n');

  // === 파일 다운로드 ===
  updateStatus('파일 생성 중...');
  const now = new Date();
  const dateStr =
    now.getFullYear() + '-' +
    String(now.getMonth() + 1).padStart(2, '0') + '-' +
    String(now.getDate()).padStart(2, '0');
  const fileName = 'rofan_대화_' + (clean ? 'clean_' : '') + dateStr + '.txt';

  const bom = new Uint8Array([0xef, 0xbb, 0xbf]);
  const blob = new Blob([bom, fullText], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  // === 완료 ===
  updateStatus('완료! ' + lines.length + '개 블록 추출됨', '', '종료: ' + exitReason + ' | ' + fileName);
  setTimeout(() => overlay.remove(), 3000);
})();
