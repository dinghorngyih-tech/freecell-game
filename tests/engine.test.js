// 使用 macOS 內建 JavaScriptCore (jsc) 執行核心引擎單元測試
load('/Users/tinghung-yi/.gemini/antigravity/scratch/freecell-game/js/rng.js');
load('/Users/tinghung-yi/.gemini/antigravity/scratch/freecell-game/js/rules.js');
load('/Users/tinghung-yi/.gemini/antigravity/scratch/freecell-game/js/hint.js');

const Rng = globalThis.FreeCellRng;
const Rules = globalThis.FreeCellRules;
const Hint = globalThis.FreeCellHint;

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) {
    print('FAIL: ' + message);
    failed++;
  } else {
    passed++;
  }
}

function makeCard(rank, suit) {
  const meta = Rng.SUIT_META[suit];
  return {
    id: `${Rng.RANK_LABELS[rank]}${suit}`,
    suit,
    rank,
    color: meta.color,
    label: Rng.RANK_LABELS[rank],
    symbol: meta.symbol,
  };
}

// 1. 發牌測試：52 張牌完整無重複，列數與張數正確
(function testDealIntegrity() {
  const state = Rng.createInitialState(1);
  assert(state.tableau.length === 8, '共有 8 列牌疊');
  const seen = new Set();
  const expectedCounts = [7, 7, 7, 7, 6, 6, 6, 6];
  state.tableau.forEach((col, idx) => {
    assert(col.length === expectedCounts[idx], `第 ${idx} 列張數應為 ${expectedCounts[idx]}`);
    col.forEach((c) => seen.add(c.id));
  });
  assert(seen.size === 52, '發出的 52 張牌皆不重複');

  // 驗證經典微軟 Deal #1 第一列第一張為 J♦
  assert(state.tableau[0][0].id === 'JD', `Deal #1 第 0 列首張應為 JD，實際為 ${state.tableau[0][0].id}`);
  // 驗證 Deal #11982 可正常產生且與 Deal #1 不同
  const state11982 = Rng.createInitialState(11982);
  assert(state11982.tableau[0][0].id !== state.tableau[0][0].id, 'Deal #11982 與 Deal #1 牌局不同');
})();

// 2. Supermove 容量公式測試
(function testSupermoveFormula() {
  const state = Rng.createInitialState(1);
  // 4 個空暫存格 + 0 個空牌列 => (1 + 4) * 2^0 = 5
  assert(Rules.getMaxMovableCards(state, false) === 5, '4 空暫存格 0 空列可移動 5 張');

  // 清空 2 列 => (1 + 4) * 2^2 = 20；若目標就是空列 => (1 + 4) * 2^1 = 10
  state.tableau[6] = [];
  state.tableau[7] = [];
  assert(Rules.getMaxMovableCards(state, false) === 20, '4 空暫存格 2 空列移至非空列可移動 20 張');
  assert(Rules.getMaxMovableCards(state, true) === 10, '4 空暫存格 2 空列移至空列時應扣減目標空列為 10 張');

  // 佔滿 2 個暫存格 => (1 + 2) * 2^2 = 12
  state.freeCells[0] = makeCard(1, 'S');
  state.freeCells[1] = makeCard(2, 'S');
  assert(Rules.getMaxMovableCards(state, false) === 12, '2 空暫存格 2 空列可移動 12 張');
})();

// 3. 合法移動與整疊移動測試
(function testMoveValidationAndExecution() {
  const state = {
    dealNumber: 99,
    freeCells: [null, null, null, null],
    foundations: { C: 0, D: 0, H: 0, S: 0 },
    tableau: [
      [makeCard(10, 'S'), makeCard(7, 'S'), makeCard(6, 'H'), makeCard(5, 'C')],
      [makeCard(8, 'D')],
      [], [], [], [], [], [],
    ],
    moves: 0,
  };

  // 嘗試整疊移動 7S-6H-5C (3 張) 到 8D 上（共 4 空暫存格 + 6 空列，容量充足）
  const move = { from: { zone: 'tableau', index: 0, cardIndex: 1 }, to: { zone: 'tableau', index: 1 } };
  assert(Rules.canExecuteMove(state, move), '合法紅黑交錯遞減整疊可移至 8D 上');

  const next = Rules.executeMove(state, move);
  assert(next !== null && next.moves === 1, '執行移動後步數應增加 1');
  assert(next.tableau[0].length === 1 && next.tableau[1].length === 4, '移動後兩列張數正確');
  assert(state.tableau[0].length === 4, '原狀態應保持不變 (Immutable)');

  // 嘗試從 index 0 (10S-7S...) 整疊移動應被阻擋
  const invalidSeq = { from: { zone: 'tableau', index: 0, cardIndex: 0 }, to: { zone: 'tableau', index: 2 } };
  assert(!Rules.canExecuteMove(state, invalidSeq), '非連續遞減序列不可整疊移動');
})();

// 4. 安全自動收牌與必勝收牌條件測試
(function testAutoCompleteRules() {
  const foundations = { C: 2, D: 2, H: 2, S: 1 };
  assert(Rules.isSafeToAutoFoundation(makeCard(3, 'D'), foundations) === false, 'D3 在 S2 未收齊時不應自動收牌');
  foundations.S = 2;
  assert(Rules.isSafeToAutoFoundation(makeCard(3, 'D'), foundations) === true, 'D3 在 C2, S2 皆收齊時可安全收牌');

  const winnableState = {
    dealNumber: 1,
    freeCells: [makeCard(4, 'S'), null, null, null],
    foundations: { C: 2, D: 2, H: 2, S: 2 },
    tableau: [
      [makeCard(13, 'S'), makeCard(10, 'H'), makeCard(5, 'C')],
      [makeCard(9, 'D'), makeCard(4, 'C')],
      [], [], [], [], [], [],
    ],
    moves: 10,
  };
  assert(Rules.canAutoCompleteAll(winnableState) === true, '所有列皆嚴格遞減時應觸發全自動收牌');

  winnableState.tableau[1].push(makeCard(8, 'S')); // 4C 底下壓了 8S (逆序)
  assert(Rules.canAutoCompleteAll(winnableState) === false, '存在小牌壓大牌時不可全自動收牌');
})();

// 5. 智慧提示與死局偵測測試
(function testHintAndDeadlock() {
  const stateWithAce = {
    dealNumber: 1,
    freeCells: [makeCard(1, 'H'), null, null, null],
    foundations: { C: 0, D: 0, H: 0, S: 0 },
    tableau: [[makeCard(9, 'S')], [makeCard(8, 'D')], [], [], [], [], [], []],
    moves: 0,
  };
  const analysis1 = Hint.analyzeBoard(stateWithAce);
  assert(!analysis1.isDeadlock && analysis1.bestMove.to.zone === 'foundation', '提示應優先推薦把 A♥ 送入收集區');

  // 構造完全死局：4 暫存格全滿，8 列皆為同花色/大牌且無空列、無可進收集區、無可相接
  const deadState = {
    dealNumber: 1,
    freeCells: [makeCard(13, 'C'), makeCard(13, 'D'), makeCard(13, 'H'), makeCard(13, 'S')],
    foundations: { C: 0, D: 0, H: 0, S: 0 },
    tableau: [
      [makeCard(12, 'C')], [makeCard(12, 'S')],
      [makeCard(12, 'D')], [makeCard(12, 'H')],
      [makeCard(10, 'C')], [makeCard(10, 'S')],
      [makeCard(10, 'D')], [makeCard(10, 'H')],
    ],
    moves: 20,
  };
  const analysis2 = Hint.analyzeBoard(deadState);
  assert(analysis2.isDeadlock === true && analysis2.bestMove === null, '無任何合法移動時應偵測為死局');
})();

// 6. 收集區移出與智慧單擊安全優先順序測試
(function testFoundationWithdrawAndSafeQuickMove() {
  const state = {
    dealNumber: 1,
    freeCells: [null, null, null, null],
    foundations: { C: 2, D: 2, H: 4, S: 1 },
    tableau: [
      [makeCard(5, 'S')],
      [makeCard(4, 'C')],
      [makeCard(3, 'D')],
      [], [], [], [], [],
    ],
    moves: 5,
  };

  // 從收集區把 H4 移回第 0 列 S5 下方
  const pullBack = { from: { zone: 'foundation', suit: 'H' }, to: { zone: 'tableau', index: 0 } };
  assert(Rules.canExecuteMove(state, pullBack), '應允許從收集區把 H4 移回 S5 下方');
  const next = Rules.executeMove(state, pullBack);
  assert(next.foundations.H === 3 && next.tableau[0].length === 2, '移出後收集區點數應減 1 且牌疊新增 H4');

  // 智慧點擊：D3 在 S2 還沒收齊時非安全牌，應優先接到 C4 上，而不是強行進收集區
  const quickUnsafe = Rules.findQuickMoveTarget(state, { zone: 'tableau', index: 2, cardIndex: 0 }, true);
  assert(quickUnsafe && quickUnsafe.to.zone === 'tableau' && quickUnsafe.to.index === 1, '非安全牌 D3 應優先接到 C4 下方');

  // 當 S2 也收齊後，D3 成為安全牌，應優先進收集區
  state.foundations.S = 2;
  const quickSafe = Rules.findQuickMoveTarget(state, { zone: 'tableau', index: 2, cardIndex: 0 }, true);
  assert(quickSafe && quickSafe.to.zone === 'foundation' && quickSafe.to.suit === 'D', '安全牌 D3 應優先送入收集區');
})();

print(`=== 測試結果：通過 ${passed} 項，失敗 ${failed} 項 ===`);
if (failed > 0) {
  throw new Error('Unit tests failed');
}
