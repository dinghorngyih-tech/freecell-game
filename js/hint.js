/**
 * 新接龍（FreeCell）輕量啟發式智慧提示與死局偵測模組
 */
(function (root) {
  'use strict';

  function getRules() {
    if (root.FreeCellRules) return root.FreeCellRules;
    if (typeof require === 'function') return require('./rules.js');
    throw new Error('FreeCellRules is required');
  }

  /**
   * 評估單步移動的啟發式分數
   */
  function scoreMove(state, move, Rules) {
    const { from, to } = move;
    let score = 0;

    const movingCards = Rules.getMovingCards(state, from);
    const leadCard = movingCards[0];

    // 1. 移入收集區（Foundation）
    if (to.zone === 'foundation') {
      return Rules.isSafeToAutoFoundation(leadCard, state.foundations) ? 120 : 95;
    }

    // 檢查來源移走後會露出什麼牌
    let exposedCard = null;
    let emptiesSourceCol = false;
    let breaksExistingSequence = false;

    if (from.zone === 'tableau') {
      const col = state.tableau[from.index];
      const start = typeof from.cardIndex === 'number' ? from.cardIndex : col.length - 1;
      if (start === 0) {
        emptiesSourceCol = true;
      } else {
        exposedCard = col[start - 1];
        if (
          exposedCard.color !== leadCard.color &&
          exposedCard.rank === leadCard.rank + 1
        ) {
          breaksExistingSequence = true;
        }
      }
    }

    // 2. 移入牌疊區（Tableau）
    if (to.zone === 'tableau') {
      const targetCol = state.tableau[to.index];
      const targetIsEmpty = targetCol.length === 0;

      // 過濾無意義移動：整疊從一列底端搬到空列
      if (targetIsEmpty && emptiesSourceCol) {
        return -1;
      }
      // 過濾無意義移動：從暫存格搬到空列，除非暫存格已經快滿或無其他選擇（給極低分）
      if (targetIsEmpty && from.zone === 'freeCell') {
        score += 4;
      } else if (targetIsEmpty) {
        score += 22;
      } else {
        // 接到另一張牌底下
        if (breaksExistingSequence) {
          // 拆開已經接好的同等級序列去接另一張相同點數與顏色的牌，通常無意義
          return -1;
        }
        score += 35;
        if (from.zone === 'freeCell') {
          score += 25; // 釋放暫存格非常有價值
        }
      }

      if (emptiesSourceCol && !targetIsEmpty) {
        score += 40; // 清空一列大幅增加 Supermove 容量
      }

      if (exposedCard) {
        if (Rules.canMoveToFoundation(exposedCard, state.foundations)) {
          score += 45;
        } else if (exposedCard.rank <= 2) {
          score += 30;
        } else {
          score += 12;
        }
      }

      return score;
    }

    // 3. 移入暫存格（FreeCell）
    if (to.zone === 'freeCell') {
      if (from.zone === 'freeCell') return -1; // 暫存格搬到暫存格完全無意義
      if (exposedCard) {
        if (Rules.canMoveToFoundation(exposedCard, state.foundations)) {
          return 38;
        }
        if (exposedCard.rank <= 2) {
          return 25;
        }
        if (!breaksExistingSequence) {
          return 8;
        }
      }
      return 2;
    }

    return score;
  }

  /**
   * 收集所有合法且具意義的候選移動，並依分數由高到低排序
   */
  function getCandidateMoves(state) {
    const Rules = getRules();
    const candidates = [];

    // A. 從 FreeCells 出發
    for (let i = 0; i < state.freeCells.length; i++) {
      const card = state.freeCells[i];
      if (!card) continue;
      const from = { zone: 'freeCell', index: i };

      // -> Foundation
      const toFoundation = { from, to: { zone: 'foundation', suit: card.suit } };
      if (Rules.canExecuteMove(state, toFoundation)) {
        candidates.push({ move: toFoundation, score: scoreMove(state, toFoundation, Rules) });
      }

      // -> Tableau
      for (let c = 0; c < state.tableau.length; c++) {
        const toTab = { from, to: { zone: 'tableau', index: c } };
        if (Rules.canExecuteMove(state, toTab)) {
          const s = scoreMove(state, toTab, Rules);
          if (s >= 0) candidates.push({ move: toTab, score: s });
        }
      }
    }

    // B. 從 Tableau 各列出發（支援單張與合法整疊）
    for (let c = 0; c < state.tableau.length; c++) {
      const col = state.tableau[c];
      if (col.length === 0) continue;

      // 找出從底部往上最長的合法序列起點
      let seqStart = col.length - 1;
      while (seqStart > 0) {
        const upper = col[seqStart - 1];
        const lower = col[seqStart];
        if (upper.color !== lower.color && upper.rank === lower.rank + 1) {
          seqStart -= 1;
        } else {
          break;
        }
      }

      for (let start = seqStart; start < col.length; start++) {
        const from = { zone: 'tableau', index: c, cardIndex: start };
        const isSingle = start === col.length - 1;

        if (isSingle) {
          const card = col[start];
          // -> Foundation
          const toFoundation = { from, to: { zone: 'foundation', suit: card.suit } };
          if (Rules.canExecuteMove(state, toFoundation)) {
            candidates.push({ move: toFoundation, score: scoreMove(state, toFoundation, Rules) });
          }

          // -> 第一個空的 FreeCell（不需重複列舉每個空暫存格）
          const emptyFcIdx = state.freeCells.findIndex((fc) => fc === null);
          if (emptyFcIdx !== -1) {
            const toFc = { from, to: { zone: 'freeCell', index: emptyFcIdx } };
            const s = scoreMove(state, toFc, Rules);
            if (s >= 0) candidates.push({ move: toFc, score: s });
          }
        }

        // -> 其他 Tableau 列（若為空列，只記錄第一個空列）
        let seenEmptyTarget = false;
        for (let tc = 0; tc < state.tableau.length; tc++) {
          if (tc === c) continue;
          const isTargetEmpty = state.tableau[tc].length === 0;
          if (isTargetEmpty) {
            if (seenEmptyTarget) continue;
            seenEmptyTarget = true;
          }
          const toTab = { from, to: { zone: 'tableau', index: tc } };
          if (Rules.canExecuteMove(state, toTab)) {
            const s = scoreMove(state, toTab, Rules);
            if (s >= 0) candidates.push({ move: toTab, score: s });
          }
        }
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    return candidates;
  }

  /**
   * 取得最佳提示與死局判定
   * @returns {{ bestMove: object|null, isDeadlock: boolean }}
   */
  function analyzeBoard(state) {
    const Rules = getRules();
    if (Rules.isGameWon(state)) {
      return { bestMove: null, isDeadlock: false };
    }
    const candidates = getCandidateMoves(state);
    if (candidates.length === 0) {
      return { bestMove: null, isDeadlock: true };
    }
    return { bestMove: candidates[0].move, isDeadlock: false };
  }

  const api = {
    getCandidateMoves,
    analyzeBoard,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.FreeCellHint = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
