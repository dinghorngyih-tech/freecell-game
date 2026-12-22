/**
 * 經典 Windows 接龍「卡牌彈跳瀑布（Card Cascade）」Canvas 動畫模組
 * 保留飛行殘影軌跡（不呼叫 clearRect）
 */
(function (root) {
  'use strict';

  const SUITS = ['S', 'H', 'D', 'C'];
  const SUIT_META = {
    C: { symbol: '♣', color: '#0f172a' },
    D: { symbol: '♦', color: '#dc2626' },
    H: { symbol: '♥', color: '#dc2626' },
    S: { symbol: '♠', color: '#0f172a' },
  };
  const RANK_LABELS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

  let rafId = null;
  let endTimerId = null;
  let isRunning = false;

  function drawRoundedCard(ctx, x, y, w, h, rank, suit) {
    const r = Math.max(5, Math.round(w * 0.09));
    const meta = SUIT_META[suit];
    const label = RANK_LABELS[rank];

    ctx.save();
    // 白底圓角卡片
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();

    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#334155';
    ctx.stroke();

    // 左上角點數與花色
    ctx.fillStyle = meta.color;
    const fontSize = Math.max(11, Math.round(w * 0.2));
    ctx.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(label, x + Math.round(w * 0.1), y + Math.round(h * 0.07));
    ctx.fillText(meta.symbol, x + Math.round(w * 0.68), y + Math.round(h * 0.07));

    // 中央大花色
    const centerSize = Math.max(18, Math.round(w * 0.42));
    ctx.font = `${centerSize}px serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(meta.symbol, x + w / 2, y + h / 2);
    ctx.restore();
  }

  function startCascade(canvas, foundationEls, onComplete) {
    stopCascade(canvas);
    if (!canvas) {
      if (onComplete) onComplete();
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    canvas.width = vw * dpr;
    canvas.height = vh * dpr;
    canvas.classList.remove('hidden');

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, vw, vh);

    // 收集 4 個收集區起點座標
    const origins = SUITS.map((suit) => {
      const el = foundationEls[suit];
      const rect = el ? el.getBoundingClientRect() : null;
      return {
        suit,
        x: rect ? rect.left : vw * 0.65,
        y: rect ? rect.top : 80,
        w: rect && rect.width ? rect.width : 80,
        h: rect && rect.height ? rect.height : 112,
      };
    });

    // 依序從 K 到 A 建立 52 張排程卡片
    const queue = [];
    for (let rank = 13; rank >= 1; rank--) {
      for (let s = 0; s < origins.length; s++) {
        queue.push({ rank, origin: origins[s] });
      }
    }

    const activeCards = [];
    let spawnIndex = 0;
    let frameCount = 0;
    const gravity = 0.68;
    isRunning = true;

    function finish() {
      if (!isRunning) return;
      isRunning = false;
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (endTimerId !== null) clearTimeout(endTimerId);
      rafId = null;
      endTimerId = null;
      canvas.removeEventListener('pointerdown', handleSkip);
      if (onComplete) onComplete();
    }

    function handleSkip() {
      finish();
    }

    canvas.addEventListener('pointerdown', handleSkip);

    function spawnNext() {
      if (spawnIndex >= queue.length) return;
      const item = queue[spawnIndex++];
      const o = item.origin;
      // 隨機向左或向右彈出（偏左為主讓畫面充滿軌跡）
      const dir = Math.random() < 0.7 ? -1 : 1;
      const vx = dir * (2.6 + Math.random() * 5.2);
      const vy = -(1.5 + Math.random() * 4.5);
      activeCards.push({
        x: o.x,
        y: o.y,
        w: o.w,
        h: o.h,
        vx,
        vy,
        rank: item.rank,
        suit: o.suit,
      });
    }

    // 立即先彈出第一張
    spawnNext();

    function tick() {
      if (!isRunning) return;
      frameCount += 1;

      // 每 3 幀彈出一張新牌（約 50ms 一張）
      if (frameCount % 3 === 0) {
        spawnNext();
      }

      for (let i = activeCards.length - 1; i >= 0; i--) {
        const c = activeCards[i];
        c.vy += gravity;
        c.x += c.vx;
        c.y += c.vy;

        // 觸底能量衰減反彈
        if (c.y + c.h >= vh) {
          c.y = vh - c.h;
          c.vy = -c.vy * 0.75;
          if (Math.abs(c.vy) < 1.5) {
            c.vy = -2.2;
          }
        }

        // 關鍵：不呼叫 clearRect，直接繪製保留殘影軌跡
        drawRoundedCard(ctx, c.x, c.y, c.w, c.h, c.rank, c.suit);

        if (c.x + c.w < -40 || c.x > vw + 40) {
          activeCards.splice(i, 1);
        }
      }

      rafId = requestAnimationFrame(tick);
    }

    rafId = requestAnimationFrame(tick);
    // 約 2.8 秒後自動結束動畫並淡入結算彈窗
    endTimerId = setTimeout(finish, 2800);
  }

  function stopCascade(canvas) {
    isRunning = false;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (endTimerId !== null) {
      clearTimeout(endTimerId);
      endTimerId = null;
    }
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      canvas.classList.add('hidden');
    }
  }

  root.FreeCellCascade = {
    startCascade,
    stopCascade,
  };
})(window);
