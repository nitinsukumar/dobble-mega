"""Rebuild the v1 launch pack with Python 3.11+ and the shipped word lists."""
from collections import Counter, defaultdict
from functools import lru_cache
from itertools import combinations
import json
from pathlib import Path
import random

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "content"
WORDS = set((DATA / "words.txt").read_text().splitlines())
FAMILIAR = set((DATA / "familiar.txt").read_text().splitlines())
INDEX = defaultdict(list)
for word in sorted(WORDS):
    INDEX["".join(sorted(word))].append(word)
BANDS = {"easy": (9, 99, 250), "medium": (5, 8, 250), "hard": (2, 4, 100)}
ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"


@lru_cache(maxsize=80000)
def answers(signature):
    words = set()
    for length in (3, 4, 5):
        for tiles in combinations(signature, length):
            words.update(INDEX.get("".join(tiles), ()))
    return frozenset(words)


def eligible(board, band, seen_words, used_boards):
    signature = "".join(sorted(board))
    if signature in used_boards or len(set(board)) < 4:
        return None
    words = answers(signature)
    familiar = words & FAMILIAR
    if not band[0] <= len(familiar) <= band[1]:
        return None
    if not any(board[0] in word for word in familiar - seen_words):
        return None
    if not any(len(word) >= 4 for word in words):
        return None
    return words


def has_extension(old, new, incoming):
    return any(incoming in word and any(
        previous in old for previous in INDEX.get(
            "".join(sorted(word.replace(incoming, "", 1))), ()))
        for word in new - old if len(word) >= 4)


def walk(start, band, rng, popularity):
    stream = start
    seen_words, used_boards = set(), set()
    extension_count = 0
    previous = set()
    for beat in range(15):
        if beat:
            letters = list(ALPHABET)
            rng.shuffle(letters)
            choices = [stream[-4:] + c for c in letters if c != stream[-5]]
            # Break ties by seeded shuffle, favour window diversity across the pack.
            choices.sort(key=lambda b: popularity["".join(sorted(b))])
        else:
            choices = [start]
        for board in choices:
            words = eligible(board, band, seen_words, used_boards)
            if words:
                break
        else:
            return None
        if beat:
            stream += board[-1]
            extension_count += has_extension(previous, words, board[-1])
        seen_words.update(words)
        used_boards.add("".join(sorted(board)))
        previous = words
    if extension_count >= 3:
        return stream
    return None


def main():
    rng = random.Random(193022)
    seeds = sorted(w for w in WORDS if len(w) == 5 and len(set(w)) >= 4)
    runs, openings = [], set()
    popularity = Counter()
    for tier, band in BANDS.items():
        successes = 0
        while successes < band[2]:
            if rng.random() < .65:
                start = "".join(rng.sample(rng.choice(seeds), 5))
            else:
                start = "".join(rng.choices("EARIOTNSLDCMPUGHBYFKWVZXQJ", k=5))
            sig = "".join(sorted(start))
            if sig in openings:
                continue
            stream = walk(start, band, rng, popularity)
            if stream is None:
                continue
            successes += 1
            openings.add(sig)
            popularity.update("".join(sorted(stream[b:b+5])) for b in range(15))
            runs.append({"id": f"LC1-{tier[0].upper()}{successes:03}", "tier": tier,
                         "stream": stream})
        print(tier, successes, flush=True)
    pack = {"version": "lc-en-v1", "boardSize": 5, "beats": 15, "beatMs": 4000,
            "runs": runs}
    (DATA / "sequences.json").write_text(json.dumps(pack, indent=2) + "\n")


if __name__ == "__main__":
    main()
