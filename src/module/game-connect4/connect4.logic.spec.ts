import {
  COLS,
  createBoard,
  dropDisc,
  findWin,
  isBoardFull,
  landingRow,
  ROWS,
  type Board,
  type Disc,
} from "./connect4.logic";

const play = (moves: Array<[number, Disc]>) => {
  let board = createBoard();
  let last = { row: -1, col: -1 };
  for (const [col, disc] of moves) {
    const result = dropDisc(board, col, disc);
    if (!result) throw new Error(`illegal move ${col}`);
    board = result.board;
    last = { row: result.row, col };
  }
  return { board, ...last };
};

describe("connect4 logic", () => {
  it("drops discs to the lowest empty row", () => {
    const { board, row } = play([
      [3, 1],
      [3, 2],
    ]);
    expect(row).toBe(ROWS - 2);
    expect(board[ROWS - 1][3]).toBe(1);
    expect(board[ROWS - 2][3]).toBe(2);
  });

  it("rejects full or invalid columns", () => {
    let board: Board = createBoard();
    for (let i = 0; i < ROWS; i++) board = dropDisc(board, 0, 1).board;
    expect(landingRow(board, 0)).toBe(-1);
    expect(dropDisc(board, 0, 2)).toBeNull();
    expect(dropDisc(board, COLS, 1)).toBeNull();
    expect(dropDisc(board, 1.5, 1)).toBeNull();
  });

  it("detects horizontal, vertical and diagonal wins", () => {
    const h = play([
      [0, 1],
      [1, 1],
      [2, 1],
      [3, 1],
    ]);
    expect(findWin(h.board, h.row, h.col)).toHaveLength(4);

    const v = play([
      [5, 2],
      [5, 2],
      [5, 2],
      [5, 2],
    ]);
    expect(findWin(v.board, v.row, v.col)).toHaveLength(4);

    // ↗ diagonal: (5,0) (4,1) (3,2) (2,3)
    const d = play([
      [0, 1],
      [1, 2],
      [1, 1],
      [2, 2],
      [2, 2],
      [2, 1],
      [3, 2],
      [3, 2],
      [3, 2],
      [3, 1],
    ]);
    expect(findWin(d.board, d.row, d.col)).toHaveLength(4);
  });

  it("does not report three in a row", () => {
    const t = play([
      [0, 1],
      [1, 1],
      [2, 1],
    ]);
    expect(findWin(t.board, t.row, t.col)).toBeNull();
  });

  it("detects a full board", () => {
    let board = createBoard();
    for (let col = 0; col < COLS; col++) {
      for (let i = 0; i < ROWS; i++) {
        board = dropDisc(board, col, ((col + i) % 2) + 1 === 1 ? 1 : 2).board;
      }
    }
    expect(isBoardFull(board)).toBe(true);
  });
});
