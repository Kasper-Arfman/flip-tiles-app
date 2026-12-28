"""The 6x6 table: for every 6x6 board, the first move of a solution with the fewest moves (flips +
forces), like scripts/solve/5x5.py's 5x5_moves table.

Usage:
    python scripts/solve/6x6.py            build out/6x6_moves.bin (32 GiB; an hour or more)
    python scripts/solve/6x6.py --board 011010,100101,001100,110011,010010,101101
                                           one board: its minMoves, a best solution and minFlips
    python scripts/solve/6x6.py --test     checks this code on 4x4 and 5x5 (under a minute)
    add --threads N to leave some of the computer free (default: all cores)

Stop it at any moment (Ctrl+C, closing the window, a restart) and run the same command again: it
continues where it was, losing at most the chunk it was working on. The progress is kept in
out/6x6_work/. Needs numpy and numba (pip install numpy numba) and about 44 GiB free disk space
while building (32 GiB once done).

Boards: tile k = 6 * row + column, from the top left, is bit k (the top-left tile is the lowest bit),
0 = green, 1 = yellow; a board is solved when all its tiles have one color. A board and its color
inverse share their moves, so the table holds only the boards with tile 35 (bottom right) green:
board numbers below 2^35, one byte each, board x at byte x. For a board with tile 35 yellow, look up
its inverse (board ^ (2^36 - 1)).

A byte: bits 0-5 the tile index, bit 6 set for a force; 36 = solved. Of a board's best first moves
it holds the first in the order: flips on tiles 0-35, then forces on tiles 0-35. Following the
moves gives a fewest-moves solution, and its length is the board's minMoves; the boards per
minMoves are in out/6x6_summary.json. minFlips isn't stored: on 6x6 flips alone solve every board
in exactly one way per color, a quick calculation (flip_solver below).

How it works: a breadth-first search. Layer d is the set of boards whose minMoves is d, kept as a
bitset of 2^35 bits (4 GiB, on disk). A move XORs a board with a fixed pattern, so layer d + 1 is
every layer-d board XORed with each of the 72 move patterns, minus the boards of layers d and d - 1
(every move undoes itself, so a board's neighbours are at most one layer away). Then each new board
gets the first move that leads back into layer d. The work is split into chunks; after each chunk
the progress is saved to state.json.
"""

import argparse
import gzip
import hashlib
import json
import os
import shutil
import tempfile
import time
from collections import deque
from pathlib import Path

import numpy as np
from numba import njit, prange, set_num_threads

OUT = Path(__file__).resolve().parent / "out"
CHUNK_WORDS = 1 << 22  # 64-bit words of a layer per chunk: 32 MiB of bitset, 256 MiB of table
SWAP = np.array([0x5555555555555555, 0x3333333333333333, 0x0F0F0F0F0F0F0F0F,
                 0x00FF00FF00FF00FF, 0x0000FFFF0000FFFF, 0x00000000FFFFFFFF], dtype=np.uint64)

# The table's SHA-256 once built, so a rebuild can be checked against it.
KNOWN = {}


class Interrupted(Exception):
    """Raised by the self-test to stop a build part way."""


# --- The puzzle ----------------------------------------------------------------------------------

def flip_mask(n, k):
    r, c = divmod(k, n)
    m = 1 << k
    for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        if 0 <= r + dr < n and 0 <= c + dc < n:
            m |= 1 << ((r + dr) * n + c + dc)
    return m


def moves(n):
    """Every move as (pattern, code), in the table's order: flips on tiles 0.., then forces.
    code = tile, + 64 for a force."""
    return [((1 << k) if force else flip_mask(n, k), k | force << 6) for force in (0, 1) for k in range(n * n)]


def solved_code(n):
    return n * n


def canonical(n, b):
    """The board itself, or its color inverse if its last tile is yellow."""
    return b ^ ((1 << n * n) - 1) if b >> (n * n - 1) & 1 else b


def flip_solver(n):
    """solve(b): the flips that turn board b all green (on 6x6 they always exist, and are unique)."""
    pivots = {}
    for k in range(n * n):
        v, c = flip_mask(n, k), 1 << k
        while v:
            p = v.bit_length() - 1
            if p not in pivots:
                pivots[p] = (v, c)
                break
            v ^= pivots[p][0]
            c ^= pivots[p][1]
    if len(pivots) != n * n:
        raise ValueError(f"{n}x{n}: flips alone can't solve every board")

    def solve(b):
        f = 0
        while b:
            v, c = pivots[b.bit_length() - 1]
            b ^= v
            f ^= c
        return f
    return solve


def parse_board(n, text):
    digits = "".join(ch for ch in text if ch in "01")
    if len(digits) != n * n:
        raise SystemExit(f"a {n}x{n} board needs {n * n} digits 0/1 (rows from the top, left tile first)")
    return sum(int(ch) << k for k, ch in enumerate(digits))


# --- The search (compiled by numba) ------------------------------------------------------------

@njit(inline="always")
def popcount(x):
    x = x - ((x >> np.uint64(1)) & np.uint64(0x5555555555555555))
    x = (x & np.uint64(0x3333333333333333)) + ((x >> np.uint64(2)) & np.uint64(0x3333333333333333))
    x = (x + (x >> np.uint64(4))) & np.uint64(0x0F0F0F0F0F0F0F0F)
    return np.int64((x * np.uint64(0x0101010101010101)) >> np.uint64(56))


@njit(parallel=True, cache=True)
def expand(front, prev, out, start, his, group_start, group_lo, swap):
    """out[i] = the new boards in word start + i: layer `front` moved by every pattern, minus front and prev.
    A pattern c moves the word index by c >> 6 (his) and the bits inside a word by c & 63 (group_lo);
    the patterns are grouped by c & 63, so each group's words are rearranged once."""
    total = 0
    for i in prange(out.shape[0]):
        w = start + i
        acc = np.uint64(0)
        for g in range(group_lo.shape[0]):
            x = np.uint64(0)
            for j in range(group_start[g], group_start[g + 1]):
                x |= front[w ^ his[j]]
            lo = group_lo[g]
            for s in range(6):
                if (lo >> s) & 1:
                    sh = np.uint64(1 << s)
                    x = ((x & swap[s]) << sh) | ((x >> sh) & swap[s])
            acc |= x
        acc &= ~(front[w] | prev[i])
        out[i] = acc
        total += popcount(acc)
    return total


@njit(parallel=True, cache=True)
def first_moves(bits, front, table, start, patterns, codes):
    """For every board in `bits` (words start..): table = the first move that leads into `front`.
    Returns how many boards found none (there must be none)."""
    bad = 0
    for i in prange(bits.shape[0]):
        x = bits[i]
        if x == 0:
            continue
        for j in range(64):
            if (x >> np.uint64(j)) & np.uint64(1):
                b = (start + i) * 64 + j
                found = False
                for g in range(patterns.shape[0]):
                    y = b ^ patterns[g]
                    if (front[y >> 6] >> np.uint64(y & 63)) & np.uint64(1):
                        table[i * 64 + j] = codes[g]
                        found = True
                        break
                if not found:
                    bad += 1
    return bad


# --- Files and progress --------------------------------------------------------------------------

def mapped(path, mode, dtype, offset=0, count=None):
    return np.memmap(path, dtype=dtype, mode=mode, offset=offset, shape=None if count is None else (count,))


def make_file(path, size):
    if not path.exists() or path.stat().st_size != size:
        with open(path, "wb") as f:
            f.truncate(size)


def save_json(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=1))
    # Windows refuses the replace while another program (a virus scanner, the search index, an
    # editor) has the file open for a moment: try again for a while before giving up
    for attempt in range(50):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            if attempt == 49:
                raise
            time.sleep(0.2)


def sha256(path, log):
    h = hashlib.sha256()
    size, done, t = path.stat().st_size, 0, time.time()
    with open(path, "rb") as f:
        while chunk := f.read(1 << 26):
            h.update(chunk)
            done += len(chunk)
            if time.time() - t > 20:
                log(f"  checksum: {done * 100 // size}%")
                t = time.time()
    return h.hexdigest()


class Clock:
    """Progress lines with the time left, and the self-test's stop after a number of chunks."""

    def __init__(self, log, stop_after):
        self.log, self.stop_after, self.done = log, stop_after, 0
        self.step, self.t0, self.first, self.shown = None, 0.0, 0, 0.0

    def tick(self, step, i, total):
        now = time.time()
        if step != self.step:
            self.step, self.t0, self.first = step, now, i - 1
        if i == total or now - self.shown > 20:
            left = (now - self.t0) / max(i - self.first, 1) * (total - i)
            self.log(f"  {step}: {i}/{total}" + (f", {left / 60:.1f} min left in this step" if i < total else ""))
            self.shown = now
        self.done += 1
        if self.stop_after is not None and self.done >= self.stop_after:
            raise Interrupted


# --- Building the table --------------------------------------------------------------------------

def build(n=6, out=OUT, chunk_words=CHUNK_WORDS, stop_after=None, log=print):
    bits = n * n - 1
    words = (1 << bits) // 64
    cw = min(chunk_words, words)
    chunks = words // cw
    name = f"{n}x{n}_moves.bin"
    final, work = out / name, out / f"{n}x{n}_work"
    if final.exists():
        shutil.rmtree(work, ignore_errors=True)
        log(f"{name} is already built")
        return final
    work.mkdir(parents=True, exist_ok=True)
    part, state_path = work / "moves.part", work / "state.json"
    layer_file = lambda d: work / f"layer{d:02}.bits"
    state = (json.loads(state_path.read_text()) if state_path.exists() else
             {"n": n, "chunk_words": cw, "phase": "start", "layer": 0, "chunk": 0, "layers": [], "counts": []})
    if state["n"] != n or state["chunk_words"] != cw:
        raise SystemExit(f"{work} holds another build: delete that folder to start again")
    if state["phase"] != "start":
        log(f"continuing: minMoves {state['layer'] + 1}, {state['phase']}, chunk {state['chunk']}/{chunks}")

    order = moves(n)
    # A pattern with the last tile set is XORed with all tiles too (the color inverse), which keeps
    # the last tile green, so the boards stay below 2^bits.
    patterns = np.array([canonical(n, m) for m, _ in order], dtype=np.int64)
    codes = np.array([code for _, code in order], dtype=np.uint8)
    # For expand: the patterns grouped by their low 6 bits (their effect inside a 64-bit word)
    grouped = sorted({int(c) for c in patterns}, key=lambda c: (c & 63, c))
    los = sorted({c & 63 for c in grouped})
    his = np.array([c >> 6 for c in grouped], dtype=np.int64)
    group_lo = np.array(los, dtype=np.int64)
    group_start = np.array([sum(1 for c in grouped if c & 63 < lo) for lo in los] + [len(grouped)], dtype=np.int64)
    clock = Clock(log, stop_after)

    def save():
        save_json(state_path, state)

    while True:
        phase = state["phase"]
        if phase == "start":
            make_file(part, 1 << bits)
            t = mapped(part, "r+", np.uint8, 0, 1)
            t[0] = solved_code(n)  # board 0: all green (and its inverse, all yellow)
            t.flush()
            del t
            make_file(layer_file(0), words * 8)
            f = mapped(layer_file(0), "r+", np.uint64, 0, 1)
            f[0] = 1
            f.flush()
            del f
            state.update(phase="find", layer=0, chunk=0, layers=[1], counts=[])
            save()
        elif phase == "find":
            # the boards of layer d + 1, into layer_file(d + 1)
            d = state["layer"]
            front = mapped(layer_file(d), "r", np.uint64)
            prev_path = layer_file(d - 1) if d else layer_file(d)
            make_file(layer_file(d + 1), words * 8)
            for i in range(state["chunk"], chunks):
                prev = mapped(prev_path, "r", np.uint64, i * cw * 8, cw)
                nxt = mapped(layer_file(d + 1), "r+", np.uint64, i * cw * 8, cw)
                count = expand(front, prev, nxt, i * cw, his, group_start, group_lo, SWAP)
                nxt.flush()
                del prev, nxt
                state["counts"] = state["counts"][:i] + [int(count)]
                state["chunk"] = i + 1
                save()
                clock.tick(f"minMoves {d + 1}, finding the boards", i + 1, chunks)
            del front
            total = sum(state["counts"])
            if total:
                log(f"minMoves {d + 1}: {total:,} boards")
            state.update(phase="moves" if total else "finish", chunk=0)
            save()
        elif phase == "moves":
            # each board of layer d + 1 gets its first move back into layer d
            d = state["layer"]
            front = mapped(layer_file(d), "r", np.uint64)
            for i in range(state["chunk"], chunks):
                b = mapped(layer_file(d + 1), "r", np.uint64, i * cw * 8, cw)
                t = mapped(part, "r+", np.uint8, i * cw * 64, cw * 64)
                bad = first_moves(b, front, t, i * cw, patterns, codes)
                if bad:
                    raise RuntimeError(f"{bad} boards of minMoves {d + 1} have no move to minMoves {d}")
                t.flush()
                del b, t
                state["chunk"] = i + 1
                save()
                clock.tick(f"minMoves {d + 1}, writing their moves", i + 1, chunks)
            del front
            state.update(phase="find", layer=d + 1, chunk=0, layers=state["layers"] + [sum(state["counts"])], counts=[])
            save()
            if d and layer_file(d - 1).exists():
                layer_file(d - 1).unlink()
        elif phase == "finish":
            # every board was reached exactly once (layers are disjoint), so every byte is written
            if sum(state["layers"]) != 1 << bits:
                raise RuntimeError(f"{sum(state['layers']):,} boards reached, not all {1 << bits:,}")
            for f in work.glob("layer*.bits"):
                f.unlink()
            log("checksum of the table...")
            digest = sha256(part, log)
            save_json(out / f"{n}x{n}_summary.json", {
                "file": name, "sha256": digest,
                "boards per minMoves": {str(d): c for d, c in enumerate(state["layers"])}})
            os.replace(part, final)
            shutil.rmtree(work, ignore_errors=True)
            log(f"done: {final}  (sha256 {digest})")
            if KNOWN.get(name) not in (None, digest):
                raise SystemExit(f"this table differs from the known one ({KNOWN[name]})")
            return final


# --- Looking up one board ------------------------------------------------------------------------

def solution(n, b, path):
    """The table's moves from board b to solved, as codes."""
    seq = []
    with open(path, "rb") as f:
        while True:
            f.seek(canonical(n, b))
            code = f.read(1)[0]
            if code == solved_code(n):
                return seq
            seq.append(code)
            b ^= (1 << (code & 63)) if code & 64 else flip_mask(n, code & 63)
            if len(seq) > 2 * n * n:
                raise RuntimeError("the table's moves don't reach a solved board")


def describe(n, b, out=OUT):
    solve = flip_solver(n)
    flips = [solve(b), solve(b ^ ((1 << n * n) - 1))]
    print(f"minFlips: {min(f.bit_count() for f in flips)}  "
          f"(flips only: {flips[0].bit_count()} to all green, {flips[1].bit_count()} to all yellow)")
    path = out / f"{n}x{n}_moves.bin"
    if not path.exists():
        print(f"minMoves: build {path.name} first")
        return
    seq = solution(n, b, path)
    forces = sum(1 for c in seq if c & 64)
    print(f"minMoves: {len(seq)}  (this solution: {len(seq) - forces} flips, {forces} forces)")
    for c in seq:
        k = c & 63
        print(f"  {'force' if c & 64 else 'flip '} row {k // n + 1}, column {k % n + 1}")


# --- Self-test -----------------------------------------------------------------------------------

def until_done(step):
    """Runs a build that stops every few chunks, again and again, as an interrupted run would."""
    stops = 0
    while True:
        try:
            return step(), stops
        except Interrupted:
            stops += 1


def lengths(n, table):
    """For every board below 2^(n*n - 1): the number of moves the table takes to solve it."""
    eff = np.zeros(128, dtype=np.int64)
    for m, code in moves(n):
        eff[code] = canonical(n, m)  # applying a canonical pattern to a canonical board stays canonical
    boards = np.arange(table.size, dtype=np.int64)
    steps = np.zeros(table.size, dtype=np.int64)
    for _ in range(4 * n * n):
        m = table[boards]
        live = m != solved_code(n)
        if not live.any():
            return steps
        boards[live] ^= eff[m[live]]
        steps += live
    raise RuntimeError("the table's moves don't reach a solved board")


def plain_bfs(n):
    """The fewest moves for every board (both colors), the slow and obvious way."""
    tiles = n * n
    dist = np.full(1 << tiles, -1, dtype=np.int64)
    q = deque([0, (1 << tiles) - 1])
    dist[0] = dist[(1 << tiles) - 1] = 0
    ms = [m for m, _ in moves(n)]
    while q:
        b = q.popleft()
        for m in ms:
            if dist[b ^ m] < 0:
                dist[b ^ m] = dist[b] + 1
                q.append(b ^ m)
    return dist


def selftest():
    quiet = lambda msg: None
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp)

        # 4x4, stopped every 3 chunks: its moves solve every board in the fewest moves
        _, stops = until_done(lambda: build(4, out, 64, stop_after=3, log=quiet))
        got = lengths(4, np.fromfile(out / "4x4_moves.bin", dtype=np.uint8))
        assert np.array_equal(got, plain_bfs(4)[: 1 << 15]), "4x4: not the fewest moves"
        print(f"4x4: every board solved in the fewest moves (the build stopped and continued {stops} times)")

        # 5x5 against the original solver's table (scripts/solve/5x5.py): the same solution lengths
        orig = OUT / "5x5_moves.bin.gz"
        if orig.exists():
            _, stops = until_done(lambda: build(5, out, 1 << 14, stop_after=5, log=quiet))
            got = lengths(5, np.fromfile(out / "5x5_moves.bin", dtype=np.uint8))
            old = np.frombuffer(gzip.decompress(orig.read_bytes()), dtype=np.uint8)
            # the original's codes: bits 0-4 the tile, bit 5 a force, 25 = solved
            old = np.where(old == 25, 25, (old & 31) | ((old & 32) << 1)).astype(np.uint8)
            assert np.array_equal(got, lengths(5, old)), "5x5: solution lengths differ from the original table"
            print(f"5x5: the same solution lengths as the original solver's table (stopped {stops} times)")
        else:
            print(f"5x5: skipped ({orig.name} is missing: python scripts/solve/5x5.py makes it)")

    # 6x6 flips only: the flip set really turns the board green
    rng = np.random.default_rng(1)
    solve = flip_solver(6)
    for _ in range(1000):
        b = int(rng.integers(0, 1 << 36))
        f, after = solve(b), b
        for k in range(36):
            if f >> k & 1:
                after ^= flip_mask(6, k)
        assert after == 0
    print("6x6: the flip sets solve their boards")
    print("all good")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--board", help="look up one board: 6 rows of 0/1, the left tile first")
    ap.add_argument("--test", action="store_true", help="check this code on 4x4 and 5x5")
    ap.add_argument("--threads", type=int, help="threads to use (default: all)")
    args = ap.parse_args()
    if args.threads:
        set_num_threads(args.threads)
    if args.test:
        selftest()
    elif args.board:
        describe(6, parse_board(6, args.board))
    else:
        build()
