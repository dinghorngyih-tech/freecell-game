/**
 * 本地戰績統計模組（使用 localStorage 儲存，支援破紀錄偵測與單關卡紀錄）
 */
(function (root) {
  'use strict';

  const STORAGE_KEY = 'freecell_modern_stats_v1';

  const DEFAULT_STATS = {
    played: 0,
    won: 0,
    currentStreak: 0,
    bestStreak: 0,
    bestTimeSeconds: null,
    bestMoves: null,
    sRankCount: 0,
    dealRecords: {},
  };

  function loadStats() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_STATS, dealRecords: {} };
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_STATS,
        ...parsed,
        dealRecords: parsed.dealRecords && typeof parsed.dealRecords === 'object' ? parsed.dealRecords : {},
      };
    } catch (_) {
      return { ...DEFAULT_STATS, dealRecords: {} };
    }
  }

  function saveStats(stats) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
    } catch (_) {
      // 忽略無痕模式或空間不足錯誤
    }
  }

  function recordGameStarted() {
    const stats = loadStats();
    stats.played += 1;
    saveStats(stats);
    return stats;
  }

  function recordGameAbortedIfPlayed(wasStarted) {
    if (!wasStarted) return loadStats();
    const stats = loadStats();
    stats.currentStreak = 0;
    saveStats(stats);
    return stats;
  }

  /**
   * 記錄勝利並比對歷史紀錄
   * @returns {{ stats: object, isNewBestTime: boolean, timeSaved: number, isNewBestMoves: boolean, movesSaved: number }}
   */
  function recordGameWon(elapsedSeconds, moves, dealNumber, isSRank = false) {
    const stats = loadStats();
    const dealKey = String(dealNumber || 1);
    const prevDeal = stats.dealRecords[dealKey] || null;

    const prevBestTime = prevDeal?.bestTimeSeconds ?? stats.bestTimeSeconds;
    const prevBestMoves = prevDeal?.bestMoves ?? stats.bestMoves;

    const isNewBestTime = prevBestTime !== null && elapsedSeconds < prevBestTime;
    const timeSaved = isNewBestTime ? prevBestTime - elapsedSeconds : 0;

    const isNewBestMoves = prevBestMoves !== null && moves < prevBestMoves;
    const movesSaved = isNewBestMoves ? prevBestMoves - moves : 0;

    // 首次破關時（全域無紀錄）也視為新紀錄
    const isFirstGlobalTime = stats.bestTimeSeconds === null;
    const isFirstGlobalMoves = stats.bestMoves === null;

    stats.won += 1;
    if (isSRank) {
      stats.sRankCount = (stats.sRankCount || 0) + 1;
    }
    stats.currentStreak += 1;
    if (stats.currentStreak > stats.bestStreak) {
      stats.bestStreak = stats.currentStreak;
    }

    if (stats.bestTimeSeconds === null || elapsedSeconds < stats.bestTimeSeconds) {
      stats.bestTimeSeconds = elapsedSeconds;
    }
    if (stats.bestMoves === null || moves < stats.bestMoves) {
      stats.bestMoves = moves;
    }

    stats.dealRecords[dealKey] = {
      bestTimeSeconds: prevDeal?.bestTimeSeconds != null ? Math.min(prevDeal.bestTimeSeconds, elapsedSeconds) : elapsedSeconds,
      bestMoves: prevDeal?.bestMoves != null ? Math.min(prevDeal.bestMoves, moves) : moves,
    };

    saveStats(stats);
    return {
      stats,
      isNewBestTime: isNewBestTime || isFirstGlobalTime,
      timeSaved,
      isNewBestMoves: isNewBestMoves || isFirstGlobalMoves,
      movesSaved,
    };
  }

  function resetStats() {
    const fresh = { ...DEFAULT_STATS, dealRecords: {} };
    saveStats(fresh);
    return fresh;
  }

  root.FreeCellStats = {
    loadStats,
    recordGameStarted,
    recordGameAbortedIfPlayed,
    recordGameWon,
    resetStats,
  };
})(window);
