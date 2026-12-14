/**
 * Pure rules of "4 Liên Tiếp": 6 rows × 7 columns, discs fall to the lowest
 * empty cell of a column, four in a row (any direction) wins.
 */
export const ROWS = 6;
export const COLS = 7;
export const CONNECT = 4;

export type Disc = 1 | 2;
export type Cell = 0 | Disc;
/** board[row][col], row 0 is the TOP row */
export type Board = Cell[][];
export type CellPos = [row: number, col: number];

export function createBoard(): Board {
  return Array.from({ length: ROWS }, () => Array<Cell>(COLS).fill(0));
}

export const otherDisc = (disc: Disc): Disc => (disc === 1 ? 2 : 1);

/** Lowest empty row of `col`, or -1 when the column is full / invalid. */
export function landingRow(board: Board, col: number): number {
  if (!Number.isInteger(col) || col < 0 || col >= COLS) return -1;
  for (let row = ROWS - 1; row >= 0; row--) {
    if (board[row][col] === 0) return row;
  }
  return -1;
}

/** Returns a NEW board with the disc dropped, or null if the move is illegal. */
export function dropDisc(
  board: Board,
  col: number,
  disc: Disc,
): { board: Board; row: number } | null {
  const row = landingRow(board, col);
  if (row < 0) return null;
  const next = board.map((r) => [...r]);
  next[row][col] = disc;
  return { board: next, row };
}

const DIRECTIONS: CellPos[] = [
  [0, 1], // horizontal
  [1, 0], // vertical
  [1, 1], // diagonal ↘
  [1, -1], // diagonal ↙
];

/** Winning line through (row, col) — at least CONNECT cells — or null. */
export function findWin(
  board: Board,
  row: number,
  col: number,
): CellPos[] | null {
  const disc = board[row]?.[col];
  if (!disc) return null;

  for (const [dr, dc] of DIRECTIONS) {
    const line: CellPos[] = [[row, col]];
    for (const sign of [1, -1]) {
      let r = row + dr * sign;
      let c = col + dc * sign;
      while (r >= 0 && r < ROWS && c >= 0 && c < COLS && board[r][c] === disc) {
        line.push([r, c]);
        r += dr * sign;
        c += dc * sign;
      }
    }
    if (line.length >= CONNECT) return line;
  }
  return null;
}

export function isBoardFull(board: Board): boolean {
  return board[0].every((cell) => cell !== 0);
}
