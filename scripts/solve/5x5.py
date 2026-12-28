"""
The 5x5 solution tables: for every board, the first move of an optimal solution.

    python scripts/solve/5x5.py           writes scripts/solve/out/5x5_moves.bin.gz and
                                          5x5_flips.bin.gz (under a minute)
    python scripts/solve/5x5.py --check   the same, and checks they are exactly the files the
                                          game's levels were made with (by their SHA-256)

Needs Python 3 with numpy (pip install numpy). The result is byte for byte the same on every
run: the search below is deterministic, and the files are gzipped without a time stamp. The
output folder is not in git: run this once after cloning, before scripts/curate-levels.mjs.

This is the solver the tables were first made with (main.py of the original flip-tiles
project), unchanged where it matters: when a board has several optimal first moves, the order in
which this search finds boards decides which one is stored, so a different search would store
other (equally good) moves.

Boards and moves
----------------
A board is one number: tile (r, c) is bit r*5 + c (the top-left tile is bit 0), 1 = yellow,
0 = green. Solved is all green (0) or all yellow (2^25 - 1). Flipping tile k inverts its cross,
state ^ MASKS[k]; forcing it inverts only that tile, state ^ (1 << k).

A table entry is one byte:
    bits 0..4  tile index r*5 + c (0..24)
    bit  5     0 = flip the cross, 1 = force the single tile
    value 25   already solved

The two tables (scripts/curate-levels.mjs reads them to pick the levels and their solutions;
the game itself doesn't need them):
    5x5_moves      fewest moves first, then fewest forces
    5x5_flips      fewest forces first, then fewest moves: for a board that flips alone can
                   solve, its fewest-flips solution (minFlips); for any other board, the
                   solution with the fewest forces

Board s and its color inverse ~s = s ^ (2^25 - 1) always get the same move, so only the first
half (boards 0 .. 2^24 - 1, the top bit, tile 24, green) is written: 16 MiB, about 5 MB gzipped.

How the search works
--------------------
Every move is its own inverse, so the boards one move away from solved are the ones reached by
one move from a solved board. The search sweeps outward from the solved boards, layer by layer;
the first time it reaches a board, the move that led there is stored (making it again goes back
one layer). Ties are broken by keeping the layers in buckets by the forces used, and filling the
next layer bucket by bucket (see each function).
"""

import hashlib
import sys
import zlib
from pathlib import Path

import numpy as np

R, C = 5, 5
N = R * C                 # tiles, and flip moves
SOLVED = 0                # the all-green board
ALL_WHITE = (1 << N) - 1  # the all-yellow board (also solved); ~s == s ^ ALL_WHITE
UNSEEN = -1               # not reached (yet)
DONE = N                  # the value stored for a solved board
FORCE_BIT = 1 << 5

OUT = Path(__file__).resolve().parent / "out"

# The SHA-256 of each file as the game's levels were made with (the tables first shipped in
# public/flip-tiles/ as fewest_moves.bin.gz and fewest_forces.bin.gz, made by the original solver): --check compares with these
KNOWN = {
    "5x5_moves": "dd30cc1b45231566b8a562f9a5edef055b5e2282537cd8a988952c6c32678a8e",
    "5x5_flips": "1bef5f6136b332c7e4800f56f6382a610079afbc6ae4b258352a9778fc718ce6",
}


def _build_masks():
    """MASKS[k]: the cross that flipping tile k inverts (cut off by the edges)."""
    masks = []
    for k in range(N):
        r, c = divmod(k, C)
        mask = 0
        for i, j in [(r - 1, c), (r, c - 1), (r, c), (r, c + 1), (r + 1, c)]:
            if 0 <= i < R and 0 <= j < C:
                mask |= 1 << (i * C + j)
        masks.append(mask)
    return masks


MASKS = _build_masks()
FORCE_MASKS = [1 << k for k in range(N)]


def build_solution_table(force=True, verbose=False) -> np.ndarray:
    """
    The minMoves table: breadth-first outward from both solved boards.

    Inverse trick: a move XORs a fixed pattern, so if move m takes s one step closer to all
    green, the same m takes ~s one step closer to all yellow. Every time a move is stored for a
    board it is stored for its inverse too, and only one board of each {s, ~s} pair is expanded.

    Tie-breaking: among the solutions with the fewest moves, the fewest forces. Each layer is
    kept in buckets by "forces used so far", and the next layer is filled bucket by bucket in
    increasing force count:
        bucket k  <-  flips  from parents that used k forces   (tried first)
                      forces from parents that used k-1 forces
    so a board is always claimed by the cheapest (moves, forces) route.
    """
    solution = np.full(1 << N, UNSEEN, dtype=np.int8)
    solution[SOLVED] = DONE
    solution[ALL_WHITE] = DONE

    tiles = np.arange(N, dtype=np.int8)
    flips = (np.array(MASKS, dtype=np.int32), tiles)
    forces = (np.array(FORCE_MASKS, dtype=np.int32), tiles | np.int8(FORCE_BIT))
    chunk = 200_000                                 # bounds memory per step

    def expand(parents, masks, codes):
        """Claim all unseen children of `parents`; returns the new boards."""
        claimed = []
        for start in range(0, parents.size, chunk):
            p = parents[start:start + chunk]
            # every (parent, move) pair -> child board, vectorised
            children = (p[:, None] ^ masks[None, :]).ravel()
            moves = np.tile(codes, p.size)
            # one representative per {s, ~s} pair (the same move works for both)
            children = np.minimum(children, children ^ ALL_WHITE)
            # only boards never seen before (that is what avoids loops)
            fresh = solution[children] == UNSEEN
            children, moves = children[fresh], moves[fresh]
            children, first = np.unique(children, return_index=True)
            moves = moves[first]
            # making `move` on `child` leads back to `parent`: an optimal move
            solution[children] = moves
            solution[children ^ ALL_WHITE] = moves
            claimed.append(children)
        return np.concatenate(claimed) if claimed else np.empty(0, np.int32)

    # frontier[k] = representatives at the current distance that used k forces
    frontier = {0: np.array([SOLVED], dtype=np.int32)}
    depth = 0
    while frontier:
        if verbose:
            total = 2 * sum(a.size for a in frontier.values())
            print(f"  {depth:2d} moves: {total:>10,} boards")
        nxt = {}
        for k in range(max(frontier) + 2):           # increasing force count
            new = []
            if k in frontier:                        # flips keep the force count
                new.append(expand(frontier[k], *flips))
            if force and k - 1 in frontier:          # a force adds one
                new.append(expand(frontier[k - 1], *forces))
            new = np.concatenate(new) if new else np.empty(0, np.int32)
            if new.size:
                nxt[k] = new
        frontier = nxt
        depth += 1
    return solution


def build_flip_first_table(verbose=False) -> np.ndarray:
    """
    The minFlips table: like build_solution_table, but ranked by (forces, moves): a
    solution with fewer forces always wins, even if it needs more moves. Boards that flips alone
    can solve never get a force.

    The boards are swept level by level, level f = boards needing exactly f forces. Inside a
    level, layer d holds the boards at d moves in all:
        layer d of level f  <-  flips  from layer d-1 of level f
                                forces from layer d-1 of level f-1
    Every level f board is claimed before any level f+1 board.
    """
    solution = np.full(1 << N, UNSEEN, dtype=np.int8)
    solution[SOLVED] = DONE
    solution[ALL_WHITE] = DONE

    tiles = np.arange(N, dtype=np.int8)
    flips = (np.array(MASKS, dtype=np.int32), tiles)
    forces = (np.array(FORCE_MASKS, dtype=np.int32), tiles | np.int8(FORCE_BIT))
    chunk = 200_000
    empty = np.empty(0, np.int32)

    def expand(parents, masks, codes):
        claimed = []
        for start in range(0, parents.size, chunk):
            p = parents[start:start + chunk]
            children = (p[:, None] ^ masks[None, :]).ravel()
            moves = np.tile(codes, p.size)
            children = np.minimum(children, children ^ ALL_WHITE)
            fresh = solution[children] == UNSEEN
            children, moves = children[fresh], moves[fresh]
            children, first = np.unique(children, return_index=True)
            solution[children] = moves[first]
            solution[children ^ ALL_WHITE] = moves[first]
            claimed.append(children)
        return np.concatenate(claimed) if claimed else empty

    prev = []                                      # the layers of level f-1
    cur = [np.array([SOLVED], dtype=np.int32)]     # level 0, depth 0
    level = 0
    while True:
        d = len(cur)
        while True:                                # finish the current level
            new = []
            if cur[d - 1].size:
                new.append(expand(cur[d - 1], *flips))
            if d - 1 < len(prev) and prev[d - 1].size:
                new.append(expand(prev[d - 1], *forces))
            new = np.concatenate(new) if new else empty
            if not new.size and d > len(prev):
                break
            cur.append(new)
            d += 1
        if verbose:
            print(f"  {level} force(s): {2 * sum(a.size for a in cur):>10,} boards")
        if not any(a.size for a in cur):
            break
        prev, cur, level = cur, [empty], level + 1
    return solution


def packed(table: np.ndarray) -> bytes:
    """The file as the game downloads it: the first half, gzipped (level 9, no time stamp or
    file name in the header, so the same table always gives the same bytes)."""
    if (table == UNSEEN).any():
        raise ValueError("a board was never reached: the table is incomplete")
    gz = zlib.compressobj(9, zlib.DEFLATED, 31)
    return gz.compress(table[: 1 << (N - 1)].astype(np.uint8).tobytes()) + gz.flush()


if __name__ == "__main__":
    check = "--check" in sys.argv
    different = []
    for name, build in [("5x5_moves", build_solution_table), ("5x5_flips", build_flip_first_table)]:
        print(f"{name}:")
        data = packed(build(verbose=True))
        path = OUT / f"{name}.bin.gz"
        OUT.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        print(f"  wrote {path} ({len(data):,} bytes)")
        if check:
            same = hashlib.sha256(data).hexdigest() == KNOWN[name]
            print(f"  {'identical to' if same else 'DIFFERENT from'} the table the levels were made with")
            if not same:
                different.append(path.name)
    if different:
        sys.exit(f"Not the known tables: {', '.join(different)}")
