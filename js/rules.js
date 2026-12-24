/**
 * 新接龍（FreeCell）規則引擎：
 * 合法移動驗證、Supermove 整疊移動上限計算、安全自動收牌判定
 */
(function (root) {
  'use strict';

  function cloneState(state) {
    return {
      dealNumber: state.dealNumber,
      freeCells: state.freeCells.slice(),
      foundations: {
        C: state.foundations.C,
        D: state.foundations.D,
        H: state.foundations.H,
        S: state.foundations.S,
      },
      tableau: state.tableau.map((col) => col.slice()),
      moves: state.moves,
    };
  }

  /**
   * 檢查一疊牌是否符合新接龍合法遞減序列（紅黑交錯、點數嚴格遞減 1）
   * @param {Array} cards
   */
  function isValidTableauSequence(cards) {
    if (!cards || cards.length === 0) return false;
    for (let i = 0; i < cards.length - 1; i++) {
      const upper = cards[i];
      const lower = cards[i + 1];
      if (upper.color === lower.color || upper.rank !== lower.rank + 1) {
        return false;
      }
    }
    return true;
  }

  /**
   * 計算 Supermove 最大可移動牌數：
   * (1 + 空暫存格數) * 2^(空牌列數)
   * 若目標本身是空牌列，必須排除該目標空列
   */
  function getMaxMovableCards(state, targetIsEmptyTableau) {
    const emptyFreeCells = state.freeCells.filter((c) => c === null).length;
    let emptyCols = state.tableau.filter((col) => col.length === 0).length;
    if (targetIsEmptyTableau && emptyCols > 0) {
      emptyCols -= 1;
    }
    return (1 + emptyFreeCells) * Math.pow(2, emptyCols);
  }

  function canMoveToTableau(leadCard, targetCol) {
    if (!leadCard) return false;
    if (targetCol.length === 0) return true;
    const targetTop = targetCol[targetCol.length - 1];
    return leadCard.color !== targetTop.color && leadCard.rank === targetTop.rank - 1;
  }

  function canMoveToFoundation(card, foundations) {
    if (!card) return false;
    return card.rank === foundations[card.suit] + 1;
  }

  /**
   * 判斷單張牌是否可以「安全地」自動送入收集區
   * 條件：點數 <= 2，或相反顏色的兩門花色在收集區皆已達到 (rank - 1)
   */
  function isSafeToAutoFoundation(card, foundations) {
    if (!canMoveToFoundation(card, foundations)) return false;
    if (card.rank <= 2) return true;
    if (card.color === 'red') {
      return foundations.C >= card.rank - 1 && foundations.S >= card.rank - 1;
    }
    return foundations.D >= card.rank - 1 && foundations.H >= card.rank - 1;
  }

  /**
   * 判斷是否已達成「確認必勝，可全自動收牌」條件：
   * 牌疊區每一列內部都已經沒有小牌壓在大牌底下的逆序（從底到頂嚴格遞減）
   */
  function canAutoCompleteAll(state) {
    if (isGameWon(state)) return false;
    for (let c = 0; c < state.tableau.length; c++) {
      const col = state.tableau[c];
      for (let i = 0; i < col.length - 1; i++) {
        if (col[i].rank <= col[i + 1].rank) {
          return false;
        }
      }
    }
    return true;
  }

  function isGameWon(state) {
    const f = state.foundations;
    return f.C === 13 && f.D === 13 && f.H === 13 && f.S === 13;
  }

  /**
   * 從來源位置取出要移動的牌陣列（不修改原 state）
   * source: { zone: 'freeCell'|'tableau', index: number, cardIndex?: number }
   */
  const SUIT_META = {
    C: { symbol: '♣', color: 'black' },
    D: { symbol: '♦', color: 'red' },
    H: { symbol: '♥', color: 'red' },
    S: { symbol: '♠', color: 'black' },
  };
  const RANK_LABELS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

  function getMovingCards(state, source) {
    if (source.zone === 'freeCell') {
      const card = state.freeCells[source.index];
      return card ? [card] : [];
    }
    if (source.zone === 'foundation') {
      const rank = state.foundations[source.suit] || 0;
      if (rank <= 0 || !SUIT_META[source.suit]) return [];
      const meta = SUIT_META[source.suit];
      return [
        {
          id: `${RANK_LABELS[rank]}${source.suit}`,
          suit: source.suit,
          rank,
          color: meta.color,
          label: RANK_LABELS[rank],
          symbol: meta.symbol,
        },
      ];
    }
    if (source.zone === 'tableau') {
      const col = state.tableau[source.index];
      if (!col || col.length === 0) return [];
      const start = typeof source.cardIndex === 'number' ? source.cardIndex : col.length - 1;
      if (start < 0 || start >= col.length) return [];
      return col.slice(start);
    }
    return [];
  }

  /**
   * 驗證移動是否合法
   * move: { from: { zone, index, cardIndex? }, to: { zone: 'freeCell'|'foundation'|'tableau', index? } }
   */
  function canExecuteMove(state, move) {
    if (!move || !move.from || !move.to) return false;
    const { from, to } = move;

    if (from.zone === to.zone && from.index === to.index && from.suit === to.suit) {
      return false;
    }

    if (from.zone === 'foundation' && to.zone === 'foundation') {
      return false;
    }

    const cards = getMovingCards(state, from);
    if (cards.length === 0) return false;

    if (from.zone === 'tableau' && !isValidTableauSequence(cards)) {
      return false;
    }

    if (to.zone === 'freeCell') {
      return cards.length === 1 && state.freeCells[to.index] === null;
    }

    if (to.zone === 'foundation') {
      return cards.length === 1 && canMoveToFoundation(cards[0], state.foundations);
    }

    if (to.zone === 'tableau') {
      const targetCol = state.tableau[to.index];
      if (!targetCol) return false;
      const targetIsEmpty = targetCol.length === 0;
      const maxMovable = getMaxMovableCards(state, targetIsEmpty);
      if (cards.length > maxMovable) return false;
      return canMoveToTableau(cards[0], targetCol);
    }

    return false;
  }

  /**
   * 執行移動並回傳新的 state（若不合法回傳 null）
   */
  function executeMove(state, move) {
    if (!canExecuteMove(state, move)) return null;
    const next = cloneState(state);
    const { from, to } = move;

    let cards = [];
    if (from.zone === 'freeCell') {
      cards = [next.freeCells[from.index]];
      next.freeCells[from.index] = null;
    } else if (from.zone === 'foundation') {
      cards = getMovingCards(state, from);
      next.foundations[from.suit] -= 1;
    } else if (from.zone === 'tableau') {
      const col = next.tableau[from.index];
      const start = typeof from.cardIndex === 'number' ? from.cardIndex : col.length - 1;
      cards = col.splice(start);
    }

    if (to.zone === 'freeCell') {
      next.freeCells[to.index] = cards[0];
    } else if (to.zone === 'foundation') {
      next.foundations[cards[0].suit] = cards[0].rank;
    } else if (to.zone === 'tableau') {
      next.tableau[to.index].push(...cards);
    }

    next.moves += 1;
    return next;
  }

  /**
   * 尋找下一個可自動收牌（安全或全場收牌模式）的單步移動
   */
  function findNextAutoFoundationMove(state, forceAll) {
    // 先檢查 FreeCells
    for (let i = 0; i < state.freeCells.length; i++) {
      const card = state.freeCells[i];
      if (!card) continue;
      const allowed = forceAll
        ? canMoveToFoundation(card, state.foundations)
        : isSafeToAutoFoundation(card, state.foundations);
      if (allowed) {
        return { from: { zone: 'freeCell', index: i }, to: { zone: 'foundation', suit: card.suit } };
      }
    }
    // 再檢查 Tableau 各列最底端（最上方可取牌）
    for (let c = 0; c < state.tableau.length; c++) {
      const col = state.tableau[c];
      if (col.length === 0) continue;
      const card = col[col.length - 1];
      const allowed = forceAll
        ? canMoveToFoundation(card, state.foundations)
        : isSafeToAutoFoundation(card, state.foundations);
      if (allowed) {
        return {
          from: { zone: 'tableau', index: c, cardIndex: col.length - 1 },
          to: { zone: 'foundation', suit: card.suit },
        };
      }
    }
    return null;
  }

  /**
   * 雙擊或快速點擊時，為指定來源尋找最佳合法目標
   */
  function findQuickMoveTarget(state, source, preferFoundationFirst) {
    const cards = getMovingCards(state, source);
    if (cards.length === 0) return null;

    // 1. 只有「安全不會擋路」的單張牌才優先送進收集區
    if (
      source.zone !== 'foundation' &&
      cards.length === 1 &&
      preferFoundationFirst &&
      isSafeToAutoFoundation(cards[0], state.foundations)
    ) {
      return { from: source, to: { zone: 'foundation', suit: cards[0].suit } };
    }

    // 2. 優先接續非空牌疊
    for (let c = 0; c < state.tableau.length; c++) {
      if (source.zone === 'tableau' && source.index === c) continue;
      if (state.tableau[c].length > 0) {
        const move = { from: source, to: { zone: 'tableau', index: c } };
        if (canExecuteMove(state, move)) return move;
      }
    }

    // 3. 移至空牌疊（若來源已經在該空牌疊底端則跳過）
    const isAlreadyColumnBase =
      source.zone === 'tableau' && (typeof source.cardIndex !== 'number' || source.cardIndex === 0);
    if (!isAlreadyColumnBase) {
      for (let c = 0; c < state.tableau.length; c++) {
        if (state.tableau[c].length === 0) {
          const move = { from: source, to: { zone: 'tableau', index: c } };
          if (canExecuteMove(state, move)) return move;
        }
      }
    }

    // 4. 單張可移至暫存格
    if (cards.length === 1 && source.zone !== 'freeCell') {
      for (let i = 0; i < state.freeCells.length; i++) {
        if (state.freeCells[i] === null) {
          return { from: source, to: { zone: 'freeCell', index: i } };
        }
      }
    }

    // 5. 若非安全牌但無其他任何去處時，最後才送入收集區
    if (source.zone !== 'foundation' && cards.length === 1 && canMoveToFoundation(cards[0], state.foundations)) {
      return { from: source, to: { zone: 'foundation', suit: cards[0].suit } };
    }

    return null;
  }

  const api = {
    cloneState,
    isValidTableauSequence,
    getMaxMovableCards,
    canMoveToTableau,
    canMoveToFoundation,
    isSafeToAutoFoundation,
    canAutoCompleteAll,
    isGameWon,
    getMovingCards,
    canExecuteMove,
    executeMove,
    findNextAutoFoundationMove,
    findQuickMoveTarget,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.FreeCellRules = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
