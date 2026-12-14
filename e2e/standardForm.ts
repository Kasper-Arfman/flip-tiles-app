// A board's standard form, the key its stars are saved under (the same as standardForm in
// levels.ts, which a browser test can't import).
const SYMMETRIES = [
  (r: number, c: number) => [r, c], (r: number, c: number) => [c, 4 - r],
  (r: number, c: number) => [4 - r, 4 - c], (r: number, c: number) => [4 - c, r],
  (r: number, c: number) => [r, 4 - c], (r: number, c: number) => [4 - r, c],
  (r: number, c: number) => [c, r], (r: number, c: number) => [4 - c, 4 - r],
].map((f) => Array.from({ length: 25 }, (_, k) => {
  const [r, c] = f(Math.floor(k / 5), k % 5);
  return r * 5 + c;
}));
export function standardForm(board: string) {
  const bits = board.replace(/\s/g, "");
  const all = 2 ** 25 - 1;
  let best = all;
  for (const perm of SYMMETRIES) {
    let t = 0;
    for (let k = 0; k < 25; k++) if (bits[k] === "1") t |= 1 << perm[k];
    best = Math.min(best, t, all ^ t);
  }
  return Array.from({ length: 5 }, (_, r) =>
    Array.from({ length: 5 }, (_, c) => (best >>> (r * 5 + c)) & 1).join("")).join(" ");
}
