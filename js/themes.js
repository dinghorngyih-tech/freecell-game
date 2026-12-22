/**
 * 牌桌主題（Table Themes）與牌背皮膚（Card Backs）收集解鎖系統
 */
(function (root) {
  'use strict';

  const STORAGE_KEY = 'freecell_appearance_v1';

  const TABLE_THEMES = [
    {
      id: 'casino-green',
      category: 'theme',
      categoryLabel: '牌桌',
      name: '經典賭場綠',
      desc: '沉穩的墨綠色絨布漸層背景',
      conditionLabel: '預設解鎖',
      checkUnlock: () => true,
      getProgress: () => ({ current: 1, target: 1, ratio: 1, text: '已解鎖', hintText: '' }),
    },
    {
      id: 'royal-navy',
      category: 'theme',
      categoryLabel: '牌桌',
      name: '皇家深海藍',
      desc: '質感深海軍藍搭配微光暗紋',
      conditionLabel: '累積贏得 3 局解鎖',
      checkUnlock: (s) => s.won >= 3,
      getProgress: (s) => {
        const cur = Math.min(s.won, 3);
        const rem = Math.max(0, 3 - s.won);
        return {
          current: cur,
          target: 3,
          ratio: cur / 3,
          text: `進度：${cur} / 3 勝`,
          hintText: `距離解鎖「皇家深海藍」牌桌還差 ${rem} 勝！`,
        };
      },
    },
    {
      id: 'night-dark',
      category: 'theme',
      categoryLabel: '牌桌',
      name: '護眼暗夜黑',
      desc: '專為夜間長時間解謎設計的極簡深灰黑',
      conditionLabel: '累積贏得 10 局解鎖',
      checkUnlock: (s) => s.won >= 10,
      getProgress: (s) => {
        const cur = Math.min(s.won, 10);
        const rem = Math.max(0, 10 - s.won);
        return {
          current: cur,
          target: 10,
          ratio: cur / 10,
          text: `進度：${cur} / 10 勝`,
          hintText: `距離解鎖「護眼暗夜黑」牌桌還差 ${rem} 勝！`,
        };
      },
    },
    {
      id: 'vintage-parchment',
      category: 'theme',
      categoryLabel: '牌桌',
      name: '復古羊皮紙',
      desc: '溫暖古典米黃紙張質感與深咖啡色字體',
      conditionLabel: '獲得 1 次 S 級純淨通關解鎖',
      checkUnlock: (s) => (s.sRankCount || 0) >= 1,
      getProgress: (s) => {
        const cur = Math.min(s.sRankCount || 0, 1);
        return {
          current: cur,
          target: 1,
          ratio: cur,
          text: `進度：${cur} / 1 次 S 級`,
          hintText: '無悔棋且 ≤ 65 步過關即可解鎖「復古羊皮紙」牌桌！',
        };
      },
    },
  ];

  const CARD_BACKS = [
    {
      id: 'classic-diamond',
      category: 'back',
      categoryLabel: '牌背',
      name: '經典紅藍菱格',
      desc: '傳統微軟接龍風格交叉細網格花紋',
      conditionLabel: '預設解鎖',
      checkUnlock: () => true,
      getProgress: () => ({ current: 1, target: 1, ratio: 1, text: '已解鎖', hintText: '' }),
    },
    {
      id: 'gold-geometric',
      category: 'back',
      categoryLabel: '牌背',
      name: '極簡幾何金線',
      desc: '深色底搭配雙層金色細邊框與中心菱形',
      conditionLabel: '最高連勝達 3 連勝解鎖',
      checkUnlock: (s) => s.bestStreak >= 3,
      getProgress: (s) => {
        const cur = Math.min(s.bestStreak, 3);
        const rem = Math.max(0, 3 - s.bestStreak);
        return {
          current: cur,
          target: 3,
          ratio: cur / 3,
          text: `進度：${cur} / 3 連勝`,
          hintText: `距離解鎖「極簡幾何金線」牌背還差 ${rem} 連勝！`,
        };
      },
    },
    {
      id: 'wave-pattern',
      category: 'back',
      categoryLabel: '牌背',
      name: '海浪波紋',
      desc: '日系復古藍白波浪幾何重複紋理',
      conditionLabel: '任意 1 局耗時 ≤ 90 秒解鎖',
      checkUnlock: (s) => s.bestTimeSeconds !== null && s.bestTimeSeconds <= 90,
      getProgress: (s) => {
        const best = s.bestTimeSeconds;
        const done = best !== null && best <= 90;
        const ratio = done ? 1 : best !== null ? Math.min(0.9, 90 / Math.max(best, 91)) : 0;
        return {
          current: done ? 1 : 0,
          target: 1,
          ratio,
          text: best !== null ? `最佳：${best} 秒（目標 ≤ 90 秒）` : '尚未達成（目標 ≤ 90 秒）',
          hintText: '在 90 秒內完成任意 1 局即可解鎖「海浪波紋」牌背！',
        };
      },
    },
    {
      id: 'obsidian-crown',
      category: 'back',
      categoryLabel: '牌背',
      name: '傳說黑金王冠',
      desc: '黑曜石質感底色搭配燙金邊框與中央王冠 ♛',
      conditionLabel: '通過經典 #617 關或累積 25 勝解鎖',
      checkUnlock: (s) => Boolean(s.dealRecords?.['617']) || s.won >= 25,
      getProgress: (s) => {
        const won617 = Boolean(s.dealRecords?.['617']);
        const cur = Math.min(s.won, 25);
        const rem = Math.max(0, 25 - s.won);
        return {
          current: won617 ? 25 : cur,
          target: 25,
          ratio: won617 ? 1 : cur / 25,
          text: `進度：${cur} / 25 勝（或通過 #617）`,
          hintText: `距離解鎖「傳說黑金王冠」牌背還差 ${rem} 勝（或直接挑戰 #617 關）！`,
        };
      },
    },
  ];

  const DEFAULT_APPEARANCE = {
    selectedTheme: 'casino-green',
    selectedBack: 'classic-diamond',
    unlockedThemes: ['casino-green'],
    unlockedBacks: ['classic-diamond'],
  };

  function loadAppearance() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_APPEARANCE, unlockedThemes: ['casino-green'], unlockedBacks: ['classic-diamond'] };
      const parsed = JSON.parse(raw);
      return {
        selectedTheme: parsed.selectedTheme || 'casino-green',
        selectedBack: parsed.selectedBack || 'classic-diamond',
        unlockedThemes: Array.isArray(parsed.unlockedThemes) ? parsed.unlockedThemes : ['casino-green'],
        unlockedBacks: Array.isArray(parsed.unlockedBacks) ? parsed.unlockedBacks : ['classic-diamond'],
      };
    } catch (_) {
      return { ...DEFAULT_APPEARANCE, unlockedThemes: ['casino-green'], unlockedBacks: ['classic-diamond'] };
    }
  }

  function saveAppearance(app) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(app));
    } catch (_) {
      // 忽略無痕模式錯誤
    }
  }

  /**
   * 根據最新戰績評估所有解鎖條件，並回傳本次新解鎖的清單
   */
  function evaluateUnlocks(stats) {
    const app = loadAppearance();
    const newlyUnlocked = [];

    TABLE_THEMES.forEach((item) => {
      if (!app.unlockedThemes.includes(item.id) && item.checkUnlock(stats)) {
        app.unlockedThemes.push(item.id);
        newlyUnlocked.push(item);
      }
    });

    CARD_BACKS.forEach((item) => {
      if (!app.unlockedBacks.includes(item.id) && item.checkUnlock(stats)) {
        app.unlockedBacks.push(item.id);
        newlyUnlocked.push(item);
      }
    });

    if (newlyUnlocked.length > 0) {
      saveAppearance(app);
    }

    return { appearance: app, newlyUnlocked };
  }

  function selectItem(category, id) {
    const app = loadAppearance();
    if (category === 'theme' && app.unlockedThemes.includes(id)) {
      app.selectedTheme = id;
      saveAppearance(app);
    } else if (category === 'back' && app.unlockedBacks.includes(id)) {
      app.selectedBack = id;
      saveAppearance(app);
    }
    return app;
  }

  /**
   * 取得距離解鎖最近的一項未解鎖外觀（用於過關彈窗進度推進條）
   */
  function getClosestLockedProgress(stats, app) {
    const locked = [];

    TABLE_THEMES.forEach((item) => {
      if (!app.unlockedThemes.includes(item.id)) {
        locked.push({ item, progress: item.getProgress(stats) });
      }
    });

    CARD_BACKS.forEach((item) => {
      if (!app.unlockedBacks.includes(item.id)) {
        locked.push({ item, progress: item.getProgress(stats) });
      }
    });

    if (locked.length === 0) return null;
    locked.sort((a, b) => b.progress.ratio - a.progress.ratio);
    return locked[0];
  }

  root.FreeCellThemes = {
    TABLE_THEMES,
    CARD_BACKS,
    loadAppearance,
    saveAppearance,
    evaluateUnlocks,
    selectItem,
    getClosestLockedProgress,
  };
})(window);
