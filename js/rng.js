/**
 * 微軟經典新接龍（FreeCell）發牌與資料結構模組
 * 相容經典 #1 ~ #32000 關卡編號
 */
(function (root) {
  'use strict';

  const SUITS = ['C', 'D', 'H', 'S']; // 梅花、方塊、紅心、黑桃
  const SUIT_META = {
    C: { symbol: '♣', name: '梅花', color: 'black' },
    D: { symbol: '♦', name: '方塊', color: 'red' },
    H: { symbol: '♥', name: '紅心', color: 'red' },
    S: { symbol: '♠', name: '黑桃', color: 'black' },
  };
  const RANK_LABELS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

  /**
   * 建立標準 52 張牌（依微軟新接龍初始順序：A♣, A♦, A♥, A♠, 2♣, ...）
   */
  function createOrderedDeck() {
    const deck = [];
    for (let rank = 1; rank <= 13; rank++) {
      for (let s = 0; s < SUITS.length; s++) {
        const suit = SUITS[s];
        deck.push({
          id: `${RANK_LABELS[rank]}${suit}`,
          suit,
          rank,
          color: SUIT_META[suit].color,
          label: RANK_LABELS[rank],
          symbol: SUIT_META[suit].symbol,
        });
      }
    }
    return deck;
  }

  /**
   * 微軟 C Runtime 線性同餘亂數產生器 (LCG)
   * @param {number} seed 關卡編號 (1 ~ 32000+)
   */
  function createMicrosoftRng(seed) {
    let state = seed >>> 0;
    return function nextRand() {
      state = (state * 214013 + 2531011) & 0x7fffffff;
      return state >>> 16;
    };
  }

  /**
   * 依據關卡編號發牌成 8 列牌疊（前 4 列 7 張、後 4 列 6 張）
   * @param {number} dealNumber 關卡編號
   */
  function dealCards(dealNumber) {
    const num = Number.isInteger(dealNumber) && dealNumber >= 1 ? dealNumber : 1;
    const deck = createOrderedDeck();
    const rand = createMicrosoftRng(num);
    const tableau = [[], [], [], [], [], [], [], []];

    let wLeft = 52;
    for (let i = 0; i < 52; i++) {
      const j = rand() % wLeft;
      tableau[i % 8].push(deck[j]);
      deck[j] = deck[--wLeft];
    }

    return tableau;
  }

  /**
   * 建立初始遊戲狀態
   * @param {number} dealNumber
   */
  function createInitialState(dealNumber) {
    const normalized = Number.isInteger(dealNumber) && dealNumber >= 1 ? dealNumber : 1;
    return {
      dealNumber: normalized,
      freeCells: [null, null, null, null],
      foundations: { C: 0, D: 0, H: 0, S: 0 },
      tableau: dealCards(normalized),
      moves: 0,
    };
  }

  const api = {
    SUITS,
    SUIT_META,
    RANK_LABELS,
    createOrderedDeck,
    createMicrosoftRng,
    dealCards,
    createInitialState,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.FreeCellRng = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
