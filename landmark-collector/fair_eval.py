"""Fair accuracy of the seal model: train on the first recordings, test on the later ones.

A random split puts near-identical webcam frames on both sides and only measures memory.
Here the test set is every sample recorded after the first dataset was saved. Settings are the
trainer's own (100 epochs, batch 16, 3 jittered copies). Tiger and Ram count as one seal: the
network cannot separate them, and the app decides by hand height (sign-refinement.js).

usage: python landmark-collector/fair_eval.py [extra.json]   (needs numpy and torch; 5 parallel runs, about 8 minutes)
extra.json: more training samples in the same {class: [126 numbers, ...]} form, never used for testing
"""
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

MODELS = Path(__file__).resolve().parent.parent / "models"
NAMES = "Rat Ox Tiger/Ram Hare Dragon Serpent Horse Ram Monkey Bird Dog Boar Clone None".split()
TIGER, RAM = 2, 7
INDEX_RAISED = 0.6   # config.js REFINE.INDEX_RAISED, chosen on the training part


def load():
    latest = json.loads((MODELS / "naruto-samples-1776328415903.json").read_text())
    first = json.loads((MODELS / "naruto-samples_v1-1776150221214.json").read_text())
    rows = [(x, int(k), i < len(first.get(k, []))) for k in sorted(latest, key=int) for i, x in enumerate(latest[k])]
    X, y, early = (np.array(c) for c in zip(*rows))
    return X[early].astype("f"), y[early], X[~early].astype("f"), y[~early]


def run(seed, extra=None):
    import torch
    import torch.nn as nn
    torch.set_num_threads(1)
    torch.manual_seed(seed)
    rng = np.random.RandomState(seed)
    X, y, X_test, _ = load()
    if extra:
        more = json.loads(Path(extra).read_text())
        X = np.vstack([X] + [np.array(v, "f") for v in more.values() if v])
        y = np.concatenate([y] + [np.full(len(v), int(k)) for k, v in more.items() if v])
    X = torch.tensor(np.vstack([X] + [X + rng.uniform(-0.02, 0.02, X.shape).astype("f") for _ in range(3)]))
    y = torch.tensor(np.tile(y, 4))
    norm = dict(eps=1e-3, momentum=0.01)
    model = nn.Sequential(nn.Linear(126, 128), nn.ReLU(), nn.BatchNorm1d(128, **norm), nn.Dropout(0.3),
                          nn.Linear(128, 64), nn.ReLU(), nn.BatchNorm1d(64, **norm), nn.Dropout(0.2),
                          nn.Linear(64, 32), nn.ReLU(), nn.Linear(32, 14))
    for layer in model:   # TF.js defaults
        if isinstance(layer, nn.Linear):
            nn.init.xavier_uniform_(layer.weight)
            nn.init.zeros_(layer.bias)
    opt = torch.optim.Adam(model.parameters(), eps=1e-7)
    for _ in range(100):
        order = torch.randperm(len(X))
        for i in range(0, len(X) - 1, 16):
            batch = order[i:i + 16]
            if len(batch) < 2:
                continue
            opt.zero_grad()
            nn.functional.cross_entropy(model(X[batch]), y[batch]).backward()
            opt.step()
    model.eval()
    with torch.no_grad():
        return torch.softmax(model(torch.tensor(X_test)), 1).numpy()


def main():
    X_train, _, X, y = load()
    hands = X.reshape(-1, 2, 21, 3)
    both = (np.abs(X[:, :63]).sum(1) > 0) & (np.abs(X[:, 63:]).sum(1) > 0)
    folded = both & ((hands[:, :, 5, 1] - hands[:, :, 8, 1]) < INDEX_RAISED).all(1)
    merge = lambda c: np.where(c == RAM, TIGER, c)
    raw, ruled, recall = [], [], []
    with ProcessPoolExecutor(5) as pool:
        for probs in pool.map(run, range(5), [sys.argv[1] if len(sys.argv) > 1 else None] * 5):
            best = probs.argmax(1)
            fixed = probs.copy()
            fixed[np.ix_(folded & np.isin(best, [TIGER, RAM]), [TIGER, RAM])] = 0
            hit = merge(fixed.argmax(1)) == merge(y)
            raw.append((merge(best) == merge(y)).mean())
            ruled.append(hit.mean())
            recall.append([(hit[merge(y) == c].mean(), (merge(best) == merge(y))[merge(y) == c].mean()) for c in range(14) if c != RAM])
    print(f"{len(X_train)} first recordings to train on, {len(X)} later test samples, 5 runs")
    print(f"network alone {np.mean(raw):.1%}   with the raised-finger rule {np.mean(ruled):.1%}   runs {np.round(ruled, 3)}")
    for name, (with_rule, alone) in zip([n for i, n in enumerate(NAMES) if i != RAM], np.mean(recall, 0)):
        print(f"  {name:10} {with_rule:4.0%}   (network alone {alone:4.0%})")


if __name__ == "__main__":
    main()
