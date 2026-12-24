/**
 * 新接龍（FreeCell）主應用程式邏輯與互動控制器
 */
(function () {
  'use strict';

  const Rng = window.FreeCellRng;
  const Rules = window.FreeCellRules;
  const Hint = window.FreeCellHint;
  const Stats = window.FreeCellStats;
  const Themes = window.FreeCellThemes;
  const Cloud = window.FreeCellCloud;
  const Cascade = window.FreeCellCascade;

  // 應用程式狀態
  let gameState = null;
  let historyStack = [];
  let selectedSource = null;
  let activeHint = null;
  let hintCandidates = [];
  let hintCycleIndex = 0;
  let undoCountUsed = 0;
  let hintCountUsed = 0;
  let lastShareText = '';
  let smartClickEnabled = true;
  let autoTimerId = null;
  let clockTimerId = null;
  let elapsedSeconds = 0;
  let hasStartedCurrentDeal = false;
  let isGameFinished = false;

  // 拖曳狀態
  let dragCtx = null;

  // DOM 參照
  const elDealNum = document.getElementById('deal-number-text');
  const elMoves = document.getElementById('moves-text');
  const elTimer = document.getElementById('timer-text');
  const elSupermove = document.getElementById('supermove-text');
  const elBtnSmartClick = document.getElementById('btn-smart-click');
  const elBtnUndo = document.getElementById('btn-undo');
  const elBtnHint = document.getElementById('btn-hint');
  const elBtnRestart = document.getElementById('btn-restart');
  const elBtnNewDeal = document.getElementById('btn-new-deal');
  const elBtnAppearance = document.getElementById('btn-appearance');
  const elBtnStats = document.getElementById('btn-stats');
  const elBtnCloudSync = document.getElementById('btn-cloud-sync');
  const elCloudSyncLabel = document.getElementById('cloud-sync-label');
  const elBtnDealPicker = document.getElementById('btn-deal-picker');
  const elToast = document.getElementById('toast-banner');
  const elToastMsg = document.getElementById('toast-message');
  const elToastActions = document.getElementById('toast-actions');
  const elDragLayer = document.getElementById('drag-layer');
  const elFlyLayer = document.getElementById('fly-layer');
  const elCascadeCanvas = document.getElementById('cascade-canvas');
  const elBtnShareResult = document.getElementById('btn-share-result');
  const elBoard = document.getElementById('board');

  const freeCellEls = Array.from(document.querySelectorAll('.free-cell'));
  const foundationEls = {
    C: document.querySelector('.foundation[data-suit="C"]'),
    D: document.querySelector('.foundation[data-suit="D"]'),
    H: document.querySelector('.foundation[data-suit="H"]'),
    S: document.querySelector('.foundation[data-suit="S"]'),
  };
  const tableauCols = Array.from(document.querySelectorAll('.tableau-col'));

  function formatTime(totalSec) {
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function stopAutoLoop() {
    if (autoTimerId !== null) {
      clearTimeout(autoTimerId);
      autoTimerId = null;
    }
  }

  function stopClock() {
    if (clockTimerId !== null) {
      clearInterval(clockTimerId);
      clockTimerId = null;
    }
  }

  function startClockIfNeeded() {
    if (hasStartedCurrentDeal) return;
    hasStartedCurrentDeal = true;
    Stats.recordGameStarted();
    clockTimerId = setInterval(() => {
      elapsedSeconds += 1;
      elTimer.textContent = formatTime(elapsedSeconds);
    }, 1000);
  }

  const DEFAULT_STATUS_TEXT = '拖曳或單擊卡片移動｜紅黑交錯、點數遞減即可相接';

  function showToast(message, buttons = [], autoHideMs = 0, isWarning = false) {
    elToastMsg.textContent = message;
    elToastActions.innerHTML = '';
    buttons.forEach((b) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn';
      btn.textContent = b.label;
      btn.addEventListener('click', () => {
        hideToast();
        b.onClick();
      });
      elToastActions.appendChild(btn);
    });
    const warn = isWarning || message.includes('⚠️') || message.includes('最多僅能') || message.includes('死局');
    elToast.classList.remove('is-idle', 'is-active', 'is-warning');
    elToast.classList.add(warn ? 'is-warning' : 'is-active');
    if (autoHideMs > 0) {
      setTimeout(() => {
        if (elToastMsg.textContent === message) {
          hideToast();
        }
      }, autoHideMs);
    }
  }

  function hideToast() {
    elToastMsg.textContent = DEFAULT_STATUS_TEXT;
    elToastActions.innerHTML = '';
    elToast.classList.remove('is-active', 'is-warning');
    elToast.classList.add('is-idle');
  }

  function clearHighlights() {
    selectedSource = null;
    activeHint = null;
    hintCandidates = [];
    hintCycleIndex = 0;
  }

  function getCurrentGameSnapshot() {
    if (!gameState) return null;
    return {
      dealNumber: gameState.dealNumber,
      moves: gameState.moves,
      elapsedSeconds,
      undoCountUsed,
      hintCountUsed,
      isGameFinished,
      state: gameState,
    };
  }

  function restoreGameSnapshot(snapshot) {
    if (!snapshot || !snapshot.state || snapshot.isGameFinished) return false;
    stopAutoLoop();
    stopClock();
    Cascade?.stopCascade(elCascadeCanvas);
    gameState = snapshot.state;
    historyStack = [];
    elapsedSeconds = Number(snapshot.elapsedSeconds || 0);
    undoCountUsed = Number(snapshot.undoCountUsed || 0);
    hintCountUsed = Number(snapshot.hintCountUsed || 0);
    hasStartedCurrentDeal = gameState.moves > 0;
    isGameFinished = false;
    clearHighlights();
    hideToast();
    elTimer.textContent = formatTime(elapsedSeconds);
    if (hasStartedCurrentDeal) {
      clockTimerId = setInterval(() => {
        elapsedSeconds += 1;
        elTimer.textContent = formatTime(elapsedSeconds);
      }, 1000);
    }
    render();
    return true;
  }

  /**
   * 開始指定局號的新局
   */
  function startDeal(dealNumber, isRestart = false, skipSync = false) {
    stopAutoLoop();
    stopClock();
    Cascade?.stopCascade(elCascadeCanvas);
    if (!isGameFinished && hasStartedCurrentDeal && !isRestart) {
      Stats.recordGameAbortedIfPlayed(true);
    }
    gameState = Rng.createInitialState(dealNumber);
    historyStack = [];
    elapsedSeconds = 0;
    undoCountUsed = 0;
    hintCountUsed = 0;
    lastShareText = '';
    hasStartedCurrentDeal = false;
    isGameFinished = false;
    clearHighlights();
    hideToast();
    closeAllModals();
    elTimer.textContent = '00:00';
    render();
    if (!skipSync) {
      Cloud?.markLocalChanged(getCurrentGameSnapshot(), true);
    }
    scheduleSafeAutoFoundation();
  }

  function randomDealNumber() {
    return Math.floor(Math.random() * 32000) + 1;
  }

  /**
   * 執行玩家操作移動（會存入 Undo 堆疊）
   */
  function performPlayerMove(move) {
    if (isGameFinished) return false;
    const prevSnapshot = Rules.cloneState(gameState);
    const next = Rules.executeMove(gameState, move);
    if (!next) return false;

    startClockIfNeeded();
    historyStack.push(prevSnapshot);
    gameState = next;
    clearHighlights();
    hideToast();
    render();

    if (Rules.isGameWon(gameState)) {
      handleVictory();
      return true;
    }

    Cloud?.markLocalChanged(getCurrentGameSnapshot(), false);
    scheduleSafeAutoFoundation();
    return true;
  }

  function evaluateVictoryGrade(moves, undoUsed, hintUsed) {
    if (undoUsed >= 3 || hintUsed >= 3) {
      return { grade: 'B', cls: 'grade-b', label: 'B 級｜通關級', pure: false, shareLabel: 'B 級（通關級）' };
    }
    if (moves <= 65 && undoUsed === 0 && hintUsed === 0) {
      return {
        grade: 'S',
        cls: 'grade-s',
        label: 'S 級｜大師級',
        pure: true,
        shareLabel: 'S 級（👑 無悔棋純淨通關）',
      };
    }
    if (moves <= 85 || hintUsed === 0) {
      return { grade: 'A', cls: 'grade-a', label: 'A 級｜高手級', pure: false, shareLabel: 'A 級（高手級）' };
    }
    return { grade: 'B', cls: 'grade-b', label: 'B 級｜通關級', pure: false, shareLabel: 'B 級（通關級）' };
  }

  function handleVictory() {
    stopAutoLoop();
    stopClock();
    isGameFinished = true;

    const moves = gameState.moves;
    const timeStr = formatTime(elapsedSeconds);
    const evalResult = evaluateVictoryGrade(moves, undoCountUsed, hintCountUsed);
    const { stats, isNewBestTime, timeSaved, isNewBestMoves, movesSaved } = Stats.recordGameWon(
      elapsedSeconds,
      moves,
      gameState.dealNumber,
      evalResult.grade === 'S'
    );
    Cloud?.markLocalChanged(getCurrentGameSnapshot(), true);

    // 評估外觀新解鎖與最近未解鎖進度
    const unlockEval = Themes ? Themes.evaluateUnlocks(stats) : { appearance: null, newlyUnlocked: [] };
    const unlockListEl = document.getElementById('victory-unlock-list');
    unlockListEl.innerHTML = '';
    if (unlockEval.newlyUnlocked.length > 0) {
      unlockEval.newlyUnlocked.forEach((item) => {
        const banner = document.createElement('div');
        banner.className = 'unlock-banner';
        banner.innerHTML = `
          <span>🎉 解鎖新外觀：【${item.name}】${item.categoryLabel}！</span>
          <button type="button" class="unlock-apply-btn">立即套用</button>
        `;
        banner.querySelector('.unlock-apply-btn').addEventListener('click', (e) => {
          const updated = Themes.selectItem(item.category, item.id);
          applyAppearance(updated);
          e.currentTarget.textContent = '已套用 ✓';
          e.currentTarget.disabled = true;
        });
        unlockListEl.appendChild(banner);
      });
      unlockListEl.classList.remove('hidden');
    } else {
      unlockListEl.classList.add('hidden');
    }

    const nextBoxEl = document.getElementById('victory-next-unlock');
    const closest = Themes && unlockEval.appearance ? Themes.getClosestLockedProgress(stats, unlockEval.appearance) : null;
    if (closest) {
      document.getElementById('victory-next-unlock-text').textContent = closest.progress.hintText;
      document.getElementById('victory-next-unlock-fill').style.width = `${Math.round(closest.progress.ratio * 100)}%`;
      nextBoxEl.classList.remove('hidden');
    } else {
      nextBoxEl.classList.add('hidden');
    }

    // 準備過關彈窗內容
    const gradeEl = document.getElementById('victory-grade-badge');
    gradeEl.className = `grade-badge ${evalResult.cls}`;
    gradeEl.textContent = evalResult.label;

    const pureEl = document.getElementById('victory-pure-badge');
    pureEl.classList.toggle('hidden', !evalResult.pure);

    document.getElementById('victory-subtitle').textContent = `你成功解開了第 #${gameState.dealNumber} 關`;
    document.getElementById('victory-moves').textContent = String(moves);
    document.getElementById('victory-time').textContent = timeStr;

    const movesBestEl = document.getElementById('victory-moves-best');
    if (isNewBestMoves) {
      movesBestEl.textContent = movesSaved > 0 ? `NEW BEST! (-${movesSaved} 步)` : 'NEW BEST!';
      movesBestEl.classList.remove('hidden');
    } else {
      movesBestEl.classList.add('hidden');
    }

    const timeBestEl = document.getElementById('victory-time-best');
    if (isNewBestTime) {
      timeBestEl.textContent = timeSaved > 0 ? `NEW BEST! (快了 ${timeSaved} 秒)` : 'NEW BEST!';
      timeBestEl.classList.remove('hidden');
    } else {
      timeBestEl.classList.add('hidden');
    }

    const streakBannerEl = document.getElementById('victory-streak-banner');
    if (stats.currentStreak >= 2) {
      document.getElementById('victory-streak-text').textContent = `目前 ${stats.currentStreak} 連勝！挑戰下一關延續紀錄`;
      streakBannerEl.classList.remove('hidden');
    } else {
      streakBannerEl.classList.add('hidden');
    }

    const shareUrl = window.location.hostname.includes('pages.dev')
      ? window.location.origin
      : 'https://my-freecell-2026.pages.dev';
    lastShareText = [
      `♠ 新接龍 FreeCell #${gameState.dealNumber} 挑戰成功！`,
      `🏆 評級：${evalResult.shareLabel}`,
      `⏱️ 耗時：${timeStr} ｜ 👣 步數：${moves} 步`,
      `🔥 目前連勝：${stats.currentStreak} 連勝`,
      `👉 挑戰網址：${shareUrl}`,
    ].join('\n');

    elBtnShareResult.textContent = '📋 複製戰績分享';

    const showModal = () => {
      Cascade?.stopCascade(elCascadeCanvas);
      document.getElementById('victory-overlay').classList.remove('hidden');
    };

    if (Cascade) {
      Cascade.startCascade(elCascadeCanvas, foundationEls, showModal);
    } else {
      showModal();
    }
  }

  function getCardElementBySource(source) {
    if (source.zone === 'freeCell') {
      return freeCellEls[source.index]?.querySelector('.card') || null;
    }
    if (source.zone === 'tableau') {
      const colEl = tableauCols[source.index];
      if (!colEl) return null;
      const cards = colEl.querySelectorAll('.card');
      const idx = typeof source.cardIndex === 'number' ? source.cardIndex : cards.length - 1;
      return cards[idx] || null;
    }
    return null;
  }

  function animateFlyToFoundation(move, card) {
    const srcEl = getCardElementBySource(move.from);
    const dstEl = foundationEls[move.to.suit];
    if (!srcEl || !dstEl || !elFlyLayer) return;

    const srcRect = srcEl.getBoundingClientRect();
    const dstRect = dstEl.getBoundingClientRect();
    if (!srcRect.width || !dstRect.width) return;

    const flyCard = createCardElement(card, null);
    flyCard.style.left = `${srcRect.left}px`;
    flyCard.style.top = `${srcRect.top}px`;
    flyCard.style.width = `${srcRect.width}px`;
    flyCard.style.height = `${srcRect.height}px`;
    flyCard.style.transform = 'translate3d(0, 0, 0)';
    elFlyLayer.appendChild(flyCard);

    const dx = dstRect.left - srcRect.left;
    const dy = dstRect.top - srcRect.top;

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        flyCard.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      });
    });

    setTimeout(() => {
      flyCard.remove();
    }, 180);
  }

  /**
   * 自動安全收牌與必勝全場飛牌（含連環飛牌動畫）
   */
  function scheduleSafeAutoFoundation() {
    stopAutoLoop();
    if (isGameFinished) return;

    const forceAll = Rules.canAutoCompleteAll(gameState);
    const nextAuto = Rules.findNextAutoFoundationMove(gameState, forceAll);
    if (!nextAuto) {
      checkDeadlock();
      return;
    }

    const delay = forceAll ? 85 : 120;
    autoTimerId = setTimeout(() => {
      const moving = Rules.getMovingCards(gameState, nextAuto.from);
      if (moving.length === 1) {
        animateFlyToFoundation(nextAuto, moving[0]);
      }
      const next = Rules.executeMove(gameState, nextAuto);
      if (next) {
        gameState = next;
        render();
        if (Rules.isGameWon(gameState)) {
          handleVictory();
          return;
        }
        scheduleSafeAutoFoundation();
      }
    }, delay);
  }

  function checkDeadlock() {
    if (isGameFinished || autoTimerId !== null) return;
    const analysis = Hint.analyzeBoard(gameState);
    if (analysis.isDeadlock) {
      showToast('目前已無任何合法移動步數（死局）', [
        { label: '悔棋', onClick: undoMove },
        { label: '重開本局', onClick: () => startDeal(gameState.dealNumber, true) },
      ]);
    }
  }

  function undoMove() {
    if (historyStack.length === 0 || isGameFinished) return;
    stopAutoLoop();
    undoCountUsed += 1;
    gameState = historyStack.pop();
    clearHighlights();
    hideToast();
    render();
  }

  function describeMove(move) {
    const moving = Rules.getMovingCards(gameState, move.from);
    const lead = moving[0];
    const cardName = lead ? `${lead.symbol}${lead.label}` : '卡片';
    const stackNote = moving.length > 1 ? `（共 ${moving.length} 張）` : '';

    if (move.to.zone === 'foundation') {
      return `將 ${cardName} 送入右上角收集區`;
    }
    if (move.to.zone === 'freeCell') {
      return `將 ${cardName} 移至暫存格 ${move.to.index + 1}`;
    }
    const targetCol = gameState.tableau[move.to.index];
    if (targetCol.length === 0) {
      return `將 ${cardName}${stackNote} 移至第 ${move.to.index + 1} 欄空白區`;
    }
    const top = targetCol[targetCol.length - 1];
    return `將 ${cardName}${stackNote} 接到 ${top.symbol}${top.label} 下方`;
  }

  function showHint() {
    if (isGameFinished) return;
    stopAutoLoop();

    if (hintCandidates.length === 0) {
      hintCandidates = Hint.getCandidateMoves(gameState);
      hintCycleIndex = 0;
    } else {
      hintCycleIndex = (hintCycleIndex + 1) % hintCandidates.length;
    }

    if (hintCandidates.length === 0) {
      checkDeadlock();
      return;
    }

    hintCountUsed += 1;
    selectedSource = null;
    activeHint = hintCandidates[hintCycleIndex].move;
    render();
    const hintText = describeMove(activeHint);
    const cycleNote =
      hintCandidates.length > 1
        ? `（建議 ${hintCycleIndex + 1}/${hintCandidates.length}，再按一次看其他步法）`
        : '（目前僅此可行步法）';
    showToast(`💡 ${hintText} ${cycleNote}`, [], 3400);
  }

  const PIP_LAYOUTS = {
    1: [{ x: 50, y: 50, ace: true }],
    2: [
      { x: 50, y: 24 },
      { x: 50, y: 76, flip: true },
    ],
    3: [
      { x: 50, y: 20 },
      { x: 50, y: 50 },
      { x: 50, y: 80, flip: true },
    ],
    4: [
      { x: 28, y: 18 },
      { x: 72, y: 18 },
      { x: 28, y: 82, flip: true },
      { x: 72, y: 82, flip: true },
    ],
    5: [
      { x: 28, y: 18 },
      { x: 72, y: 18 },
      { x: 50, y: 50 },
      { x: 28, y: 82, flip: true },
      { x: 72, y: 82, flip: true },
    ],
    6: [
      { x: 28, y: 16 },
      { x: 72, y: 16 },
      { x: 28, y: 50 },
      { x: 72, y: 50 },
      { x: 28, y: 84, flip: true },
      { x: 72, y: 84, flip: true },
    ],
    7: [
      { x: 28, y: 16 },
      { x: 72, y: 16 },
      { x: 50, y: 33 },
      { x: 28, y: 50 },
      { x: 72, y: 50 },
      { x: 28, y: 84, flip: true },
      { x: 72, y: 84, flip: true },
    ],
    8: [
      { x: 28, y: 16 },
      { x: 72, y: 16 },
      { x: 50, y: 33 },
      { x: 28, y: 50 },
      { x: 72, y: 50 },
      { x: 50, y: 67, flip: true },
      { x: 28, y: 84, flip: true },
      { x: 72, y: 84, flip: true },
    ],
    9: [
      { x: 28, y: 14 },
      { x: 72, y: 14 },
      { x: 28, y: 38 },
      { x: 72, y: 38 },
      { x: 50, y: 50 },
      { x: 28, y: 62, flip: true },
      { x: 72, y: 62, flip: true },
      { x: 28, y: 86, flip: true },
      { x: 72, y: 86, flip: true },
    ],
    10: [
      { x: 28, y: 14 },
      { x: 72, y: 14 },
      { x: 50, y: 26 },
      { x: 28, y: 38 },
      { x: 72, y: 38 },
      { x: 28, y: 62, flip: true },
      { x: 72, y: 62, flip: true },
      { x: 50, y: 74, flip: true },
      { x: 28, y: 86, flip: true },
      { x: 72, y: 86, flip: true },
    ],
  };

  function renderCourtSvg(card) {
    const isRed = card.color === 'red';
    const primary = isRed ? '#b91c1c' : '#1e293b';
    const accent = isRed ? '#ef4444' : '#334155';
    const gold = '#d97706';
    const goldLight = '#fbbf24';
    const skin = '#fde6d2';
    const skinShadow = '#f3cbb0';

    let figure = '';

    if (card.rank === 11) {
      // Jack (侍從 / 騎士)：羽飾帽、年輕臉龐、戰袍與長戟
      figure = `
        <!-- 戰袍與披肩 -->
        <path d="M16 94 C18 71 26 65 40 65 C54 65 62 71 64 94 Z" fill="${primary}" />
        <path d="M24 94 L40 67 L56 94 Z" fill="${gold}" opacity="0.88" />
        <path d="M30 94 L40 72 L50 94 Z" fill="${accent}" />
        <!-- 領口 -->
        <path d="M31 65 L40 73 L49 65 Z" fill="#ffffff" />
        <!-- 脖子與臉龐 -->
        <rect x="35" y="55" width="10" height="12" rx="4" fill="${skinShadow}" />
        <ellipse cx="40" cy="44" rx="12.5" ry="14.5" fill="${skin}" stroke="#78350f" stroke-width="0.9" />
        <!-- 捲髮 -->
        <path d="M26 42 C24 33 29 27 40 27 C51 27 56 33 54 42 C53 36 48 33 40 33 C32 33 27 36 26 42 Z" fill="#92400e" />
        <!-- 五官 -->
        <circle cx="35.5" cy="43" r="1.4" fill="#1e293b" />
        <circle cx="44.5" cy="43" r="1.4" fill="#1e293b" />
        <path d="M38 48 L40 49.5 L42 48" fill="none" stroke="#b45309" stroke-width="1" stroke-linecap="round" />
        <path d="M36 52.5 Q40 54.5 44 52.5" fill="none" stroke="#9a3412" stroke-width="1.1" stroke-linecap="round" />
        <!-- 羽飾貝雷帽 -->
        <path d="M23 32 C24 20 34 15 44 17 C53 18 57 25 55 32 Z" fill="${primary}" stroke="${goldLight}" stroke-width="1" />
        <path d="M22 31 Q40 27 56 32" fill="none" stroke="${goldLight}" stroke-width="2.2" stroke-linecap="round" />
        <path d="M51 20 C59 12 67 13 65 21 C61 23 56 23 51 20 Z" fill="${goldLight}" />
        <!-- 右側長戟 -->
        <line x1="65" y1="26" x2="65" y2="94" stroke="${gold}" stroke-width="2.2" />
        <path d="M65 16 L69 27 L65 30 L61 27 Z" fill="#94a3b8" stroke="#475569" stroke-width="0.7" />
      `;
    } else if (card.rank === 12) {
      // Queen (皇后)：三尖后冠、波浪長髮、珍珠項鍊、禮服與花朵
      figure = `
        <!-- 禮服 -->
        <path d="M15 94 C17 70 25 65 40 65 C55 65 63 70 65 94 Z" fill="${primary}" />
        <path d="M26 94 L40 67 L54 94 Z" fill="#fef3c7" opacity="0.92" />
        <path d="M32 94 L40 73 L48 94 Z" fill="${accent}" opacity="0.85" />
        <!-- 珍珠項鍊 -->
        <path d="M30 65 Q40 73 50 65" fill="none" stroke="#ffffff" stroke-width="2" stroke-dasharray="1.5 2.5" stroke-linecap="round" />
        <!-- 脖子與臉龐 -->
        <rect x="35.5" y="55" width="9" height="11" rx="4" fill="${skinShadow}" />
        <!-- 長捲髮背面 -->
        <path d="M23 36 C20 50 22 64 26 70 L54 70 C58 64 60 50 57 36 Z" fill="#78350f" />
        <ellipse cx="40" cy="44" rx="12" ry="14" fill="${skin}" stroke="#78350f" stroke-width="0.9" />
        <!-- 瀏海 -->
        <path d="M28 40 C29 31 35 28 40 31 C45 28 51 31 52 40 C49 35 45 34 40 36 C35 34 31 35 28 40 Z" fill="#92400e" />
        <!-- 五官與紅唇 -->
        <circle cx="35.5" cy="43.5" r="1.4" fill="#1e293b" />
        <circle cx="44.5" cy="43.5" r="1.4" fill="#1e293b" />
        <circle cx="32.5" cy="47.5" r="2" fill="#fda4af" opacity="0.55" />
        <circle cx="47.5" cy="47.5" r="2" fill="#fda4af" opacity="0.55" />
        <path d="M36.5 52 Q40 54.5 43.5 52" fill="none" stroke="#be123c" stroke-width="1.4" stroke-linecap="round" />
        <!-- 皇后皇冠 -->
        <path d="M27 31 L29 18 L35 24 L40 13 L45 24 L51 18 L53 31 Z" fill="${goldLight}" stroke="${gold}" stroke-width="1" />
        <circle cx="40" cy="23" r="2" fill="${primary}" />
        <circle cx="32.5" cy="26" r="1.3" fill="${accent}" />
        <circle cx="47.5" cy="26" r="1.3" fill="${accent}" />
        <!-- 手持花朵 -->
        <line x1="62" y1="62" x2="62" y2="94" stroke="#15803d" stroke-width="2" />
        <circle cx="62" cy="59" r="5" fill="${isRed ? '#e11d48' : goldLight}" />
        <circle cx="62" cy="59" r="2" fill="#fef08a" />
      `;
    } else {
      // King (國王)：五尖王冠、絡腮鬍、皇家貂皮披風與寶劍
      figure = `
        <!-- 皇家披風與貂皮領 -->
        <path d="M13 94 C15 69 24 64 40 64 C56 64 65 69 67 94 Z" fill="${primary}" />
        <path d="M22 65 Q40 77 58 65 L61 73 Q40 84 19 73 Z" fill="#f8fafc" stroke="#cbd5e1" stroke-width="0.8" />
        <path d="M30 94 L40 75 L50 94 Z" fill="${gold}" />
        <!-- 臉龐 -->
        <ellipse cx="40" cy="43" rx="13" ry="14.5" fill="${skin}" stroke="#78350f" stroke-width="0.9" />
        <!-- 國王捲髮與濃密鬍鬚 -->
        <path d="M25 40 C24 30 31 25 40 25 C49 25 56 30 55 40 C52 34 47 32 40 32 C33 32 28 34 25 40 Z" fill="#64748b" />
        <path d="M27 46 C27 58 33 63 40 63 C47 63 53 58 53 46 C50 51 45 53 40 53 C35 53 30 51 27 46 Z" fill="#64748b" />
        <!-- 五官與八字鬍 -->
        <circle cx="35.5" cy="41.5" r="1.5" fill="#1e293b" />
        <circle cx="44.5" cy="41.5" r="1.5" fill="#1e293b" />
        <path d="M32 48 Q36 45.5 40 48 Q44 45.5 48 48" fill="none" stroke="#475569" stroke-width="1.8" stroke-linecap="round" />
        <!-- 國王五尖王冠 -->
        <path d="M26 29 L26 15 L32 22 L40 12 L48 22 L54 15 L54 29 Z" fill="${goldLight}" stroke="${gold}" stroke-width="1.1" />
        <rect x="26" y="27" width="28" height="4" rx="1" fill="${gold}" />
        <circle cx="40" cy="21" r="2" fill="${primary}" />
        <circle cx="31" cy="24" r="1.4" fill="${accent}" />
        <circle cx="49" cy="24" r="1.4" fill="${accent}" />
        <!-- 寶劍 -->
        <line x1="16" y1="36" x2="16" y2="94" stroke="#94a3b8" stroke-width="2.4" stroke-linecap="round" />
        <line x1="11" y1="74" x2="21" y2="74" stroke="${gold}" stroke-width="2.5" stroke-linecap="round" />
        <circle cx="16" cy="79" r="2" fill="${goldLight}" />
      `;
    }

    return `
      <svg class="court-svg" viewBox="0 0 80 100" aria-hidden="true">
        <rect x="2" y="2" width="76" height="96" rx="5" fill="#fffdf8" stroke="${gold}" stroke-width="1.2" opacity="0.95" />
        <rect x="5" y="5" width="70" height="90" rx="3" fill="none" stroke="${primary}" stroke-width="0.6" opacity="0.3" />
        ${figure}
        <text x="11" y="16" font-size="11" fill="${primary}" font-family="serif">${card.symbol}</text>
        <text x="69" y="92" font-size="11" fill="${primary}" font-family="serif" text-anchor="end">${card.symbol}</text>
      </svg>
    `;
  }

  function renderCardCenter(card) {
    if (card.rank >= 11) {
      return `
        <div class="card-center card-court">
          <div class="court-frame">
            ${renderCourtSvg(card)}
          </div>
        </div>
      `;
    }

    const sizeClass =
      card.rank === 1
        ? ''
        : card.rank <= 3
          ? 'pips-lg'
          : card.rank <= 5
            ? 'pips-md'
            : card.rank <= 7
              ? 'pips-sm'
              : '';

    const layout = PIP_LAYOUTS[card.rank] || [{ x: 50, y: 50, ace: true }];
    const pipsHtml = layout
      .map((p) => {
        const cls = ['pip', p.ace ? 'pip-ace' : '', p.flip ? 'pip-flip' : ''].filter(Boolean).join(' ');
        return `<span class="${cls}" style="left:${p.x}%;top:${p.y}%">${card.symbol}</span>`;
      })
      .join('');

    return `<div class="card-center card-pips ${sizeClass}">${pipsHtml}</div>`;
  }

  /**
   * 建立單張撲克牌 DOM
   */
  function createCardElement(card, sourceMeta) {
    const el = document.createElement('div');
    el.className = `card ${card.color}`;
    el.dataset.cardId = card.id;

    if (sourceMeta) {
      el.dataset.zone = sourceMeta.zone;
      el.dataset.index = String(sourceMeta.index ?? '');
      if (sourceMeta.suit) {
        el.dataset.suit = sourceMeta.suit;
      }
      if (typeof sourceMeta.cardIndex === 'number') {
        el.dataset.cardIndex = String(sourceMeta.cardIndex);
      }
    }

    el.innerHTML = `
      <div class="card-top">
        <span class="card-rank">${card.label}</span>
        <span class="card-suit-sm">${card.symbol}</span>
      </div>
      ${renderCardCenter(card)}
      <div class="card-bottom">
        <span class="card-rank">${card.label}</span>
        <span class="card-suit-sm">${card.symbol}</span>
      </div>
    `;

    return el;
  }

  function isSameSource(a, b) {
    if (!a || !b) return false;
    return a.zone === b.zone && a.index === b.index && a.suit === b.suit && a.cardIndex === b.cardIndex;
  }

  /**
   * 重新繪製整個牌桌與頂部狀態
   */
  function render() {
    elDealNum.textContent = `#${gameState.dealNumber}`;
    elMoves.textContent = String(gameState.moves);
    const maxNonEmpty = Rules.getMaxMovableCards(gameState, false);
    const maxToEmpty = Rules.getMaxMovableCards(gameState, true);
    const hasEmptyCol = gameState.tableau.some((col) => col.length === 0);
    elSupermove.textContent = hasEmptyCol ? `${maxNonEmpty} (空列:${maxToEmpty})` : String(maxNonEmpty);
    elBtnUndo.disabled = historyStack.length === 0 || isGameFinished;

    // 1. 繪製 4 個 FreeCells
    freeCellEls.forEach((slotEl, idx) => {
      slotEl.classList.remove('hint-target-glow', 'drop-target-active');
      const oldCard = slotEl.querySelector('.card');
      if (oldCard) oldCard.remove();

      const card = gameState.freeCells[idx];
      if (card) {
        const src = { zone: 'freeCell', index: idx };
        const cardEl = createCardElement(card, src);
        if (isSameSource(selectedSource, src)) cardEl.classList.add('selected');
        if (activeHint && isSameSource(activeHint.from, src)) cardEl.classList.add('hint-source');
        slotEl.appendChild(cardEl);
      }

      if (activeHint && activeHint.to.zone === 'freeCell' && activeHint.to.index === idx) {
        slotEl.classList.add('hint-target-glow');
      }
    });

    // 2. 繪製 4 個 Foundations
    Rng.SUITS.forEach((suit) => {
      const slotEl = foundationEls[suit];
      slotEl.classList.remove('hint-target-glow', 'drop-target-active');
      const oldCard = slotEl.querySelector('.card');
      if (oldCard) oldCard.remove();

      const topRank = gameState.foundations[suit];
      if (topRank > 0) {
        const meta = Rng.SUIT_META[suit];
        const card = {
          id: `${Rng.RANK_LABELS[topRank]}${suit}`,
          suit,
          rank: topRank,
          color: meta.color,
          label: Rng.RANK_LABELS[topRank],
          symbol: meta.symbol,
        };
        const src = { zone: 'foundation', suit };
        const cardEl = createCardElement(card, src);
        if (isSameSource(selectedSource, src)) cardEl.classList.add('selected');
        slotEl.appendChild(cardEl);
      }

      if (activeHint && activeHint.to.zone === 'foundation' && activeHint.to.suit === suit) {
        slotEl.classList.add('hint-target-glow');
      }
    });

    // 3. 繪製 8 列 Tableau
    const isMobile = window.innerWidth <= 640;
    const baseOverlap = isMobile ? 19 : 27;

    tableauCols.forEach((colEl, colIdx) => {
      colEl.classList.remove('hint-target-glow', 'drop-target-active');
      colEl.innerHTML = '';

      const col = gameState.tableau[colIdx];
      // 若該列過長，動態微幅壓縮重疊間距避免溢出螢幕
      const overlap = col.length > 12 ? Math.max(isMobile ? 14 : 19, baseOverlap - (col.length - 12) * 1.4) : baseOverlap;

      col.forEach((card, cardIdx) => {
        const src = { zone: 'tableau', index: colIdx, cardIndex: cardIdx };
        const cardEl = createCardElement(card, src);
        cardEl.style.top = `${Math.round(cardIdx * overlap)}px`;
        cardEl.style.zIndex = String(cardIdx + 1);

        if (
          selectedSource &&
          selectedSource.zone === 'tableau' &&
          selectedSource.index === colIdx &&
          cardIdx >= selectedSource.cardIndex
        ) {
          cardEl.classList.add('selected');
        }

        if (
          activeHint &&
          activeHint.from.zone === 'tableau' &&
          activeHint.from.index === colIdx &&
          cardIdx >= activeHint.from.cardIndex
        ) {
          cardEl.classList.add('hint-source');
        }

        colEl.appendChild(cardEl);
      });

      const cardHeightSample = colEl.clientWidth * 1.4 || 120;
      colEl.style.height = col.length > 0 ? `${Math.round((col.length - 1) * overlap + cardHeightSample)}px` : '';

      if (activeHint && activeHint.to.zone === 'tableau' && activeHint.to.index === colIdx) {
        if (col.length === 0) {
          colEl.classList.add('hint-target-glow');
        } else if (colEl.lastElementChild) {
          colEl.lastElementChild.classList.add('hint-target-glow');
        }
      }
    });
  }

  // ==================== 指標拖曳與點擊手勢 ====================

  function getSourceFromCardEl(cardEl) {
    const zone = cardEl.dataset.zone;
    if (zone === 'freeCell') {
      return { zone: 'freeCell', index: Number(cardEl.dataset.index) };
    }
    if (zone === 'foundation') {
      return { zone: 'foundation', suit: cardEl.dataset.suit };
    }
    if (zone === 'tableau') {
      return {
        zone: 'tableau',
        index: Number(cardEl.dataset.index),
        cardIndex: Number(cardEl.dataset.cardIndex),
      };
    }
    return null;
  }

  function findDropTargetAtPoint(clientX, clientY, source) {
    const els = document.elementsFromPoint(clientX, clientY);
    for (const el of els) {
      const slot = el.closest('[data-zone]');
      if (!slot) continue;
      const zone = slot.dataset.zone;
      if (zone === 'freeCell') {
        const move = { from: source, to: { zone: 'freeCell', index: Number(slot.dataset.index) } };
        if (Rules.canExecuteMove(gameState, move)) return { move, targetEl: slot };
      } else if (zone === 'foundation') {
        const move = { from: source, to: { zone: 'foundation', suit: slot.dataset.suit } };
        if (Rules.canExecuteMove(gameState, move)) return { move, targetEl: slot };
      } else if (zone === 'tableau') {
        const move = { from: source, to: { zone: 'tableau', index: Number(slot.dataset.index) } };
        if (Rules.canExecuteMove(gameState, move)) return { move, targetEl: slot };
      }
    }
    return null;
  }

  function clearDropHighlight() {
    document.querySelectorAll('.drop-target-active').forEach((el) => {
      el.classList.remove('drop-target-active');
    });
  }

  function onBoardPointerDown(e) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (isGameFinished || autoTimerId !== null) return;

    const cardEl = e.target.closest('.card');
    if (!cardEl) {
      // 點擊空白槽位（可能是要把已選取的牌移過來）
      const emptySlot = e.target.closest('[data-zone]');
      if (emptySlot && selectedSource) {
        const zone = emptySlot.dataset.zone;
        let move = null;
        if (zone === 'freeCell') {
          move = { from: selectedSource, to: { zone: 'freeCell', index: Number(emptySlot.dataset.index) } };
        } else if (zone === 'foundation') {
          move = { from: selectedSource, to: { zone: 'foundation', suit: emptySlot.dataset.suit } };
        } else if (zone === 'tableau') {
          move = { from: selectedSource, to: { zone: 'tableau', index: Number(emptySlot.dataset.index) } };
        }
        if (move && performPlayerMove(move)) return;
        if (zone === 'tableau' && gameState.tableau[Number(emptySlot.dataset.index)].length === 0) {
          const moving = Rules.getMovingCards(gameState, selectedSource);
          const maxEmpty = Rules.getMaxMovableCards(gameState, true);
          if (moving.length > maxEmpty) {
            showToast(`移至空白欄最多僅能移動 ${maxEmpty} 張（目標空列不計入倍數）`, [], 2600);
          }
        }
      }
      clearHighlights();
      render();
      return;
    }

    const source = getSourceFromCardEl(cardEl);
    if (!source) return;

    // 檢查是否為可抓取的牌（必須是單張或合法連續序列，且不超過最大移動張數）
    const movingCards = Rules.getMovingCards(gameState, source);
    const isSequenceValid =
      source.zone === 'freeCell' || source.zone === 'foundation' || Rules.isValidTableauSequence(movingCards);
    const maxMovable = Rules.getMaxMovableCards(gameState, false);

    // 若使用者在已經選取了某張牌的情況下點擊另一張牌，先保留 pointerup 時處理點擊移動
    dragCtx = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      cardRect: cardEl.getBoundingClientRect(),
      source,
      movingCards,
      canDrag: isSequenceValid && movingCards.length <= maxMovable,
      isDragging: false,
      originEls: [],
    };

    try {
      cardEl.setPointerCapture(e.pointerId);
    } catch (_) {
      // 忽略不支援情況
    }
  }

  function startDraggingVisuals(ctx, clientX, clientY) {
    ctx.isDragging = true;
    const isMobile = window.innerWidth <= 640;
    const overlap = isMobile ? 19 : 27;

    elDragLayer.innerHTML = '';
    elDragLayer.classList.remove('hidden');

    // 標記原本位置卡片半透明
    if (ctx.source.zone === 'freeCell') {
      const origin = freeCellEls[ctx.source.index].querySelector('.card');
      if (origin) {
        origin.classList.add('dragging-origin');
        ctx.originEls.push(origin);
      }
    } else if (ctx.source.zone === 'foundation') {
      const origin = foundationEls[ctx.source.suit]?.querySelector('.card');
      if (origin) {
        origin.classList.add('dragging-origin');
        ctx.originEls.push(origin);
      }
    } else if (ctx.source.zone === 'tableau') {
      const colEl = tableauCols[ctx.source.index];
      const allCards = Array.from(colEl.querySelectorAll('.card'));
      for (let i = ctx.source.cardIndex; i < allCards.length; i++) {
        allCards[i].classList.add('dragging-origin');
        ctx.originEls.push(allCards[i]);
      }
    }

    ctx.movingCards.forEach((card, idx) => {
      const clone = createCardElement(card, null);
      clone.style.top = `${idx * overlap}px`;
      clone.style.zIndex = String(idx + 1);
      elDragLayer.appendChild(clone);
    });

    ctx.offsetX = ctx.startX - ctx.cardRect.left;
    ctx.offsetY = ctx.startY - ctx.cardRect.top;
    updateDragPosition(clientX, clientY);
  }

  function updateDragPosition(clientX, clientY) {
    if (!dragCtx || !dragCtx.isDragging) return;
    const x = clientX - dragCtx.offsetX;
    const y = clientY - dragCtx.offsetY;
    elDragLayer.style.transform = `translate3d(${x}px, ${y}px, 0)`;

    clearDropHighlight();
    const drop = findDropTargetAtPoint(clientX, clientY, dragCtx.source);
    if (drop) {
      drop.targetEl.classList.add('drop-target-active');
    }
  }

  function onBoardPointerMove(e) {
    if (!dragCtx || e.pointerId !== dragCtx.pointerId) return;
    const dx = e.clientX - dragCtx.startX;
    const dy = e.clientY - dragCtx.startY;
    if (!dragCtx.isDragging && Math.hypot(dx, dy) > 6) {
      if (!dragCtx.canDrag) {
        const maxMovable = Rules.getMaxMovableCards(gameState, false);
        showToast(
          `⚠️ 無法整疊移動：需紅黑交錯遞減且不超過 ${maxMovable} 張`,
          [],
          2500,
          true
        );
        dragCtx = null;
        return;
      }
      startDraggingVisuals(dragCtx, e.clientX, e.clientY);
    }
    if (dragCtx.isDragging) {
      updateDragPosition(e.clientX, e.clientY);
    }
  }

  function onBoardPointerUp(e) {
    if (!dragCtx || e.pointerId !== dragCtx.pointerId) return;
    const ctx = dragCtx;
    dragCtx = null;

    clearDropHighlight();

    if (ctx.isDragging) {
      elDragLayer.classList.add('hidden');
      elDragLayer.innerHTML = '';
      ctx.originEls.forEach((el) => el.classList.remove('dragging-origin'));

      const drop = findDropTargetAtPoint(e.clientX, e.clientY, ctx.source);
      if (drop) {
        performPlayerMove(drop.move);
      } else {
        // 檢查是否因拖曳至空白欄超出容量或其他違規而被擋下
        const els = document.elementsFromPoint(e.clientX, e.clientY);
        const emptyColEl = els.find(
          (el) => el.classList?.contains('tableau-col') && gameState.tableau[Number(el.dataset.index)]?.length === 0
        );
        if (emptyColEl) {
          const maxEmpty = Rules.getMaxMovableCards(gameState, true);
          if (ctx.movingCards.length > maxEmpty) {
            showToast(`⚠️ 移至空白欄最多僅能移動 ${maxEmpty} 張（目標空列不計入倍數）`, [], 2600, true);
            return;
          }
        }
        const targetSlot = els.find((el) => el.closest?.('[data-zone]'))?.closest('[data-zone]');
        if (targetSlot && !(targetSlot.dataset.zone === ctx.source.zone && Number(targetSlot.dataset.index) === ctx.source.index)) {
          showToast('⚠️ 無法放置於此位置：請確認紅黑交錯遞減或花色順序規則', [], 2400, true);
        }
      }
      return;
    }

    // 未拖曳：處理單擊操作（已捨棄雙擊，避免平板誤觸畫面放大）
    handleCardTap(ctx.source);
  }

  function shakeCard(source) {
    const el = getCardElementBySource(source);
    if (!el) return;
    el.classList.remove('card-shake');
    void el.offsetWidth;
    el.classList.add('card-shake');
  }

  function handleCardTap(source) {
    // 1. 若已選取來源且點到其他牌，先嘗試移動過去
    if (selectedSource && !isSameSource(selectedSource, source)) {
      if (source.zone === 'tableau') {
        const move = { from: selectedSource, to: { zone: 'tableau', index: source.index } };
        if (performPlayerMove(move)) return;
      } else if (source.zone === 'freeCell') {
        const move = { from: selectedSource, to: { zone: 'freeCell', index: source.index } };
        if (performPlayerMove(move)) return;
      } else if (source.zone === 'foundation') {
        const move = { from: selectedSource, to: { zone: 'foundation', suit: source.suit } };
        if (performPlayerMove(move)) return;
      }
    }

    // 2. 智慧單擊移牌模式：點一下即自動移至最佳合法去處
    if (smartClickEnabled) {
      const quickMove = Rules.findQuickMoveTarget(gameState, source, true);
      if (quickMove && performPlayerMove(quickMove)) {
        return;
      }
      shakeCard(source);
      showToast('⚠️ 此牌目前沒有合法的可移動位置', [], 2200, true);
      return;
    }

    // 單擊選取或取消選取
    const movingCards = Rules.getMovingCards(gameState, source);
    const isSequenceValid =
      source.zone === 'freeCell' || source.zone === 'foundation' || Rules.isValidTableauSequence(movingCards);
    if (!isSequenceValid) {
      clearHighlights();
      render();
      return;
    }

    if (isSameSource(selectedSource, source)) {
      selectedSource = null;
    } else {
      selectedSource = source;
      activeHint = null;
    }
    render();
  }

  // ==================== Modal 與控制列事件 ====================

  function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
  }

  function closeAllModals() {
    document.querySelectorAll('.modal-backdrop').forEach((m) => m.classList.add('hidden'));
  }

  function refreshStatsModal() {
    const s = Stats.loadStats();
    document.getElementById('stat-played').textContent = String(s.played);
    document.getElementById('stat-won').textContent = String(s.won);
    const rate = s.played > 0 ? Math.round((s.won / s.played) * 100) : 0;
    document.getElementById('stat-winrate').textContent = `${rate}%`;
    document.getElementById('stat-streak').textContent = String(s.currentStreak);
    document.getElementById('stat-best-streak').textContent = String(s.bestStreak);
    document.getElementById('stat-best-time').textContent =
      s.bestTimeSeconds !== null ? formatTime(s.bestTimeSeconds) : '--:--';
    document.getElementById('stat-best-moves').textContent =
      s.bestMoves !== null ? `${s.bestMoves} 步` : '--';
  }

  elBoard.addEventListener('pointerdown', onBoardPointerDown);
  window.addEventListener('pointermove', onBoardPointerMove);
  window.addEventListener('pointerup', onBoardPointerUp);
  window.addEventListener('pointercancel', onBoardPointerUp);
  window.addEventListener('resize', () => {
    if (gameState) render();
  });

  elBtnSmartClick.addEventListener('click', () => {
    smartClickEnabled = !smartClickEnabled;
    elBtnSmartClick.classList.toggle('active', smartClickEnabled);
    elBtnSmartClick.setAttribute('aria-pressed', String(smartClickEnabled));
    clearHighlights();
    render();
    showToast(
      smartClickEnabled
        ? '⚡ 已開啟「智慧單擊移牌」：點一下牌即自動移至最佳位置'
        : '👆 已切換為「點選模式」：點一下選牌、再點目標位置移牌',
      [],
      2400
    );
  });

  elBtnUndo.addEventListener('click', undoMove);
  elBtnHint.addEventListener('click', showHint);
  elBtnRestart.addEventListener('click', () => startDeal(gameState.dealNumber, true));
  elBtnNewDeal.addEventListener('click', () => startDeal(randomDealNumber()));

  elBtnDealPicker.addEventListener('click', () => {
    document.getElementById('deal-input').value = String(gameState.dealNumber);
    openModal('deal-modal');
  });

  document.getElementById('deal-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = parseInt(document.getElementById('deal-input').value, 10);
    if (Number.isInteger(val) && val >= 1) {
      startDeal(val);
    }
  });

  document.querySelectorAll('[data-quick-deal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = parseInt(btn.dataset.quickDeal, 10);
      startDeal(val);
    });
  });

  function applyAppearance(app) {
    if (!app) return;
    document.body.dataset.tableTheme = app.selectedTheme;
    document.body.dataset.cardBack = app.selectedBack;
  }

  function refreshAppearanceModal() {
    if (!Themes) return;
    const stats = Stats.loadStats();
    const { appearance } = Themes.evaluateUnlocks(stats);

    const renderGroup = (containerId, items, unlockedList, selectedId) => {
      const grid = document.getElementById(containerId);
      grid.innerHTML = '';
      items.forEach((item) => {
        const isUnlocked = unlockedList.includes(item.id);
        const isSelected = selectedId === item.id;
        const progress = item.getProgress(stats);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `appearance-item${isUnlocked ? '' : ' locked'}${isSelected ? ' selected' : ''}`;

        const swatchHtml =
          item.category === 'theme'
            ? `<div class="theme-swatch" data-theme-id="${item.id}"></div>`
            : `<div class="back-swatch card-back-art" data-card-back="${item.id}"></div>`;

        const statusText = isUnlocked ? (isSelected ? '✓ 使用中' : '點擊套用') : `🔒 ${progress.text}`;

        btn.innerHTML = `
          ${swatchHtml}
          <div class="appearance-info">
            <div class="appearance-name">${item.name}</div>
            <div class="appearance-desc">${item.desc}</div>
            <div class="appearance-status">${statusText}</div>
          </div>
        `;

        if (isUnlocked) {
          btn.addEventListener('click', () => {
            const updated = Themes.selectItem(item.category, item.id);
            applyAppearance(updated);
            refreshAppearanceModal();
            Cloud?.markLocalChanged(getCurrentGameSnapshot(), true);
          });
        }
        grid.appendChild(btn);
      });
    };

    renderGroup('theme-grid', Themes.TABLE_THEMES, appearance.unlockedThemes, appearance.selectedTheme);
    renderGroup('cardback-grid', Themes.CARD_BACKS, appearance.unlockedBacks, appearance.selectedBack);
  }

  elBtnAppearance.addEventListener('click', () => {
    refreshAppearanceModal();
    openModal('appearance-modal');
  });

  elBtnStats.addEventListener('click', () => {
    refreshStatsModal();
    openModal('stats-modal');
  });

  document.getElementById('btn-reset-stats').addEventListener('click', () => {
    Stats.resetStats();
    refreshStatsModal();
  });

  elBtnShareResult.addEventListener('click', async () => {
    if (!lastShareText) return;
    try {
      await navigator.clipboard.writeText(lastShareText);
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = lastShareText;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    elBtnShareResult.textContent = '✅ 已複製到剪貼簿！';
    setTimeout(() => {
      elBtnShareResult.textContent = '📋 複製戰績分享';
    }, 2000);
  });

  document.getElementById('btn-next-deal').addEventListener('click', () => {
    startDeal(gameState.dealNumber + 1);
  });

  document.getElementById('btn-random-after-win').addEventListener('click', () => {
    startDeal(randomDealNumber());
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', closeAllModals);
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeAllModals();
    });
  });

  // 鍵盤快捷鍵：Ctrl+Z / Cmd+Z 悔棋、H 提示
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undoMove();
    } else if (e.key.toLowerCase() === 'h') {
      showHint();
    }
  });

  // ==================== 雲端帳號與衝突選擇邏輯 ====================

  let pendingConflict = null;

  function formatTimestamp(ms) {
    if (!ms) return '--';
    const d = new Date(ms);
    return d.toLocaleString('zh-TW', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function formatSaveSummary(save) {
    if (!save) return '無紀錄';
    const won = save.stats?.won ?? 0;
    const deal = save.currentGame?.dealNumber ? `#${save.currentGame.dealNumber}` : '無';
    const moves = save.currentGame?.moves ?? 0;
    const time = formatTimestamp(save.updatedAt);
    return `勝場：${won} 勝<br>進行局號：${deal}（${moves} 步）<br>更新：${time}`;
  }

  function updateCloudButtonUI(info) {
    if (!elBtnCloudSync || !elCloudSyncLabel) return;
    elBtnCloudSync.classList.remove('cloud-synced', 'cloud-syncing', 'cloud-offline');

    if (info.status === 'syncing') {
      elBtnCloudSync.classList.add('cloud-syncing');
      elCloudSyncLabel.textContent = '同步中';
    } else if (info.status === 'synced') {
      elBtnCloudSync.classList.add('cloud-synced');
      elCloudSyncLabel.textContent = '已同步';
    } else if (info.status === 'offline') {
      elBtnCloudSync.classList.add('cloud-offline');
      elCloudSyncLabel.textContent = '離線';
    } else if (info.status === 'conflict') {
      elBtnCloudSync.classList.add('cloud-offline');
      elCloudSyncLabel.textContent = '需確認';
    } else {
      elCloudSyncLabel.textContent = '訪客';
    }
  }

  function refreshCloudModal() {
    if (!Cloud) return;
    const info = Cloud.getStateInfo();
    const guestView = document.getElementById('cloud-guest-view');
    const userView = document.getElementById('cloud-user-view');
    const unconfNote = document.getElementById('cloud-unconfigured-note');
    const signInBtn = document.getElementById('btn-google-signin');

    if (info.user) {
      guestView.classList.add('hidden');
      userView.classList.remove('hidden');
      document.getElementById('cloud-user-email').textContent = info.user.email || info.user.displayName || '已登入玩家';
      const syncTime = info.meta?.localUpdatedAt ? formatTimestamp(info.meta.localUpdatedAt) : '--';
      document.getElementById('cloud-user-meta').textContent =
        `存檔路徑：users/${info.user.uid}/saves/${info.activeSlot} ｜ 版本 v${info.meta?.syncedRevision || 0} ｜ ${syncTime}`;
    } else {
      userView.classList.add('hidden');
      guestView.classList.remove('hidden');
      unconfNote.classList.toggle('hidden', info.isConfigured);
      signInBtn.disabled = !info.isConfigured;
    }
  }

  function openConflictDialog({ localSave, cloudSave, isGuestUpload }) {
    pendingConflict = { localSave, cloudSave, isGuestUpload };
    document.getElementById('conflict-local-info').innerHTML = formatSaveSummary(localSave);
    const cloudBox = document.getElementById('conflict-cloud-box');
    const btnLocal = document.getElementById('btn-choose-local');
    const btnCloud = document.getElementById('btn-choose-cloud');

    if (isGuestUpload) {
      document.getElementById('conflict-desc').textContent =
        '你已成功登入！雲端目前尚無存檔，是否要將本機的訪客遊玩進度上傳建立雲端存檔？';
      document.getElementById('conflict-cloud-info').innerHTML = '雲端尚無紀錄<br>（可選擇從全新進度開始）';
      btnLocal.textContent = '上傳本機進度至雲端';
      btnCloud.textContent = '放棄本機、建立全新雲端存檔';
      cloudBox.classList.remove('hidden');
    } else {
      document.getElementById('conflict-desc').textContent =
        '偵測到本機與雲端存檔都有更新紀錄，請選擇要保留哪一份進度以避免資料覆蓋：';
      document.getElementById('conflict-cloud-info').innerHTML = formatSaveSummary(cloudSave);
      btnLocal.textContent = '保留本機並覆蓋雲端';
      btnCloud.textContent = '使用雲端存檔';
      cloudBox.classList.remove('hidden');
    }
    openModal('conflict-modal');
  }

  elBtnCloudSync.addEventListener('click', () => {
    refreshCloudModal();
    openModal('cloud-modal');
  });

  document.getElementById('btn-google-signin').addEventListener('click', async () => {
    if (!Cloud) return;
    const res = await Cloud.signInWithGoogle();
    if (!res.ok && res.reason !== 'unconfigured') {
      showToast(`登入失敗：${res.reason}`, [], 3000);
    } else if (res.ok) {
      closeAllModals();
    }
  });

  document.getElementById('btn-manual-sync').addEventListener('click', async () => {
    if (!Cloud) return;
    const ok = await Cloud.pushLocalToCloud();
    refreshCloudModal();
    showToast(ok ? '☁️ 已成功同步最新進度至雲端' : '⚠️ 目前無法連線，進度已保留在本機', [], 2500);
  });

  document.getElementById('btn-signout').addEventListener('click', async () => {
    if (!Cloud) return;
    await Cloud.signOutUser();
    refreshCloudModal();
    showToast('已登出雲端帳號，切換回訪客本機模式', [], 2400);
  });

  document.getElementById('btn-choose-local').addEventListener('click', async () => {
    if (!Cloud || !pendingConflict) return;
    const baseRev = pendingConflict.isGuestUpload ? 0 : pendingConflict.cloudSave?.revision || 0;
    pendingConflict = null;
    closeAllModals();
    await Cloud.pushLocalToCloud(baseRev);
    showToast('☁️ 已將本機進度同步至雲端', [], 2500);
  });

  document.getElementById('btn-choose-cloud').addEventListener('click', async () => {
    if (!Cloud || !pendingConflict) return;
    const { cloudSave, isGuestUpload } = pendingConflict;
    pendingConflict = null;
    closeAllModals();
    if (isGuestUpload) {
      Stats.resetStats();
      Themes?.saveAppearance({
        selectedTheme: 'casino-green',
        selectedBack: 'classic-diamond',
        unlockedThemes: ['casino-green'],
        unlockedBacks: ['classic-diamond'],
      });
      applyAppearance(Themes?.loadAppearance());
      startDeal(1, false, true);
      await Cloud.pushLocalToCloud(0);
    } else if (cloudSave) {
      Cloud.applyCloudSaveLocally(cloudSave);
    }
  });

  // 啟動遊戲：套用外觀設定並還原上次進度（若無則從經典第 #1 關開始）
  if (Themes) {
    const { appearance } = Themes.evaluateUnlocks(Stats.loadStats());
    applyAppearance(appearance);
  }

  const savedSnapshot = Cloud?.loadLocalGameSnapshot();
  if (!restoreGameSnapshot(savedSnapshot)) {
    startDeal(1, false, true);
  }

  if (Cloud) {
    Cloud.init({
      onStatusChange: (info) => {
        updateCloudButtonUI(info);
        if (!document.getElementById('cloud-modal').classList.contains('hidden')) {
          refreshCloudModal();
        }
      },
      onApplyRemoteSave: (remoteSave) => {
        if (Themes) {
          const { appearance } = Themes.evaluateUnlocks(Stats.loadStats());
          applyAppearance(appearance);
        }
        if (remoteSave.currentGame && !restoreGameSnapshot(remoteSave.currentGame)) {
          startDeal(remoteSave.currentGame.dealNumber || 1, false, true);
        } else {
          render();
        }
        showToast('☁️ 已從雲端載入你的跨裝置存檔', [], 2500);
      },
      onConflictDetected: ({ localSave, cloudSave }) => {
        openConflictDialog({ localSave, cloudSave, isGuestUpload: false });
      },
      onAskUploadGuestSave: (localSave) => {
        openConflictDialog({ localSave, cloudSave: null, isGuestUpload: true });
      },
    });
  }
})();
