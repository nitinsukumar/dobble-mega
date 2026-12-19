"""Independently solve every beat and verify the shipped data. Python 3.11+, no packages."""
import argparse
from collections import Counter
from functools import lru_cache
from itertools import permutations
import json
from pathlib import Path
import re
from statistics import mean

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "content"
TIERS = {"easy": (9, 99, 250), "medium": (5, 8, 250), "hard": (2, 4, 100)}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def load_words(name):
    lines = (DATA / name).read_text().splitlines()
    require(lines == sorted(set(lines)), f"{name}: duplicates or incorrect order")
    require(all(re.fullmatch("[A-Z]{3,5}", w) for w in lines), f"{name}: bad word")
    return set(lines)


WORDS = load_words("words.txt")
FAMILIAR = load_words("familiar.txt")


def score(board, raw, seen):
    word = raw.strip(" \t\r\n")
    if word and not re.fullmatch("[a-zA-Z]+", word):
        return {"error": "characters"}
    word = word.upper()
    if not 3 <= len(word) <= 5:
        return {"error": "length"}
    if Counter(word) - Counter(board):
        return {"error": "tiles"}
    if word not in WORDS:
        return {"error": "dictionary"}
    if word in seen:
        return {"error": "used"}
    return {"score": len(word) + 2 * (board[0] in word)}


@lru_cache(maxsize=30000)
def solve(signature):
    return frozenset(word for k in (3, 4, 5) for p in permutations(signature, k)
                     if (word := "".join(p)) in WORDS)


def extends(old_words, new_words, incoming):
    signatures = {tuple(sorted(w)) for w in old_words}
    for w in new_words - old_words:
        if len(w) >= 4 and incoming in w:
            leftover = list(w)
            leftover.remove(incoming)
            if tuple(sorted(leftover)) in signatures:
                return True
    return False


def inspect_run(run):
    rid, stream, tier = run["id"], run["stream"], run["tier"]
    require(tier in TIERS, f"{rid}: tier")
    low, high, _ = TIERS[tier]
    require(re.fullmatch("[A-Z]{19}", stream), f"{rid}: stream length or alphabet")
    seen_boards, seen_words, previous = set(), set(), set()
    stats = []
    for i in range(15):
        board = stream[i:i + 5]
        signature = "".join(sorted(board))
        prefix = f"{rid} beat {i + 1} [{board}]"
        require(signature not in seen_boards, prefix + ": repeated hand")
        require(len(set(board)) >= 4, prefix + ": too many duplicate letters")
        legal = solve(signature)
        familiar = legal & FAMILIAR
        require(low <= len(familiar) <= high, prefix + ": difficulty band")
        require(any(len(w) >= 4 for w in legal), prefix + ": no long word")
        rescue = sorted(w for w in familiar - seen_words if board[0] in w)
        require(rescue, prefix + ": no previously unavailable familiar rescue")
        preview = bool(i and extends(previous, legal, board[-1]))
        stats.append((len(legal), len(familiar), len(rescue), preview))
        previous = legal
        seen_words.update(legal)
        seen_boards.add(signature)
    require(sum(s[-1] for s in stats) >= 3, rid + ": insufficient preview extensions")
    return stats


def audit(pack):
    require(FAMILIAR <= WORDS, "familiar list must be accepted")
    require((pack["version"], pack["boardSize"], pack["beats"], pack["beatMs"]) ==
            ("lc-en-v1", 5, 15, 4000), "pack header")
    runs = pack["runs"]
    require(len(runs) == 600, "run count")
    require(Counter(r["tier"] for r in runs) == {t:v[2] for t,v in TIERS.items()}, "tier counts")
    expected_ids = {f"LC1-{tier[0].upper()}{n:03}" for tier, vals in TIERS.items()
                    for n in range(1, vals[2] + 1)}
    require({r["id"] for r in runs} == expected_ids, "run IDs")
    require(len({r["stream"] for r in runs}) == len(runs), "duplicate streams")
    require(len({"".join(sorted(r["stream"][:5])) for r in runs}) == len(runs), "opening reuse")
    report = {"version": pack["version"], "runs": len(runs), "beatsChecked": 15*len(runs),
              "acceptedWords": len(WORDS), "familiarWords": len(FAMILIAR), "tiers": {}}
    unique_hands = set()
    for tier in TIERS:
        rows, preview_counts = [], []
        for r in runs:
            if r["tier"] != tier:
                continue
            require(r["id"].startswith(f"LC1-{tier[0].upper()}"), "ID/tier mismatch")
            stats = inspect_run(r)
            rows.extend(stats)
            preview_counts.append(sum(row[3] for row in stats))
            unique_hands.update("".join(sorted(r["stream"][i:i+5])) for i in range(15))
        report["tiers"][tier] = {
            "runs": len(preview_counts), "beats": len(rows),
            "legalWordsMinMax": [min(s[0] for s in rows), max(s[0] for s in rows)],
            "familiarWordsMinMax": [min(s[1] for s in rows), max(s[1] for s in rows)],
            "familiarWordsMean": round(mean(s[1] for s in rows), 2),
            "freshFamiliarRescuesMin": min(s[2] for s in rows),
            "previewExtensionsPerRunMinMax": [min(preview_counts), max(preview_counts)]}
    report["distinctUnorderedHands"] = len(unique_hands)
    return report


def negative_checks(pack):
    first = pack["runs"][0]
    def changed(**values):
        return [dict(first, **values)] + pack["runs"][1:]
    cases = [
        ("truncated", lambda: inspect_run(dict(first, stream=first["stream"][:-1]))),
        ("lowercase", lambda: inspect_run(dict(first, stream=first["stream"].lower()))),
        ("dead board", lambda: inspect_run(dict(first, stream="Q" * 19))),
        ("repeated hand", lambda: inspect_run(dict(first, stream=(first["stream"][:5]*4)[:19]))),
        ("duplicate run", lambda: audit(dict(pack, runs=[pack["runs"][1]] + pack["runs"][1:]))),
        ("missing run", lambda: audit(dict(pack, runs=pack["runs"][1:]))),
        ("wrong timing", lambda: audit(dict(pack, beatMs=3000))),
        ("wrong tier", lambda: audit(dict(pack, runs=changed(tier="hard")))),
    ]
    for name, run_case in cases:
        try:
            run_case()
        except ValueError:
            continue
        raise ValueError("Invalid mutation accepted: " + name)
    return len(cases)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    cases = json.loads((ROOT / "qa/scoring_cases.json").read_text())["cases"]
    for c in cases:
        actual = score(c["board"], c["input"], c["seen"])
        expected = {k: c[k] for k in ("error", "score") if k in c}
        require(actual == expected, f"Scoring case {c}: got {actual}")
    pack = json.loads((DATA / "sequences.json").read_text())
    report = audit(pack)
    report.update(scoringCasesPassed=len(cases), invalidPacksRejected=negative_checks(pack))
    result = json.dumps(report, indent=2) + "\n"
    print(result, end="")
    if args.report:
        args.report.write_text(result)


if __name__ == "__main__":
    main()
