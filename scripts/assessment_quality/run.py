"""Isolated grading benchmark. Without --live the service cannot call any provider."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import statistics
import time
from urllib.parse import urlencode
from cases import CASES, short, task
from isolated import ROOT, isolated


def request_from_room(c, case):
    start = c.call("admin/tasks")
    assert not start["tasks"]
    tid = c.call("admin/tasks", dict(tasks=[task(case)], revision=start["revision"]))[
        "tasks"
    ][0]["id"]
    c.call("admin/hw", dict(open=True))
    bank = dict(choice=[], judge=[], blank=[], short=[short(case)])
    rev = c.call("admin/quizbank")["revision"]
    rev = c.call("admin/quizbank", dict(action="replace", bank=bank, revision=rev))[
        "revision"
    ]
    c.call(
        "admin/quiz",
        dict(
            action="publish",
            mode="seq",
            counts={"short": 1},
            scores={"short": 20},
            revision=rev,
        ),
    )
    people = []
    for i, (label, answer, expected) in enumerate(case["answers"]):
        me = dict(name="模拟同学" + str(i + 1), tail="%04d" % (6000 + i))
        key = me["name"] + "|" + me["tail"]
        people.append((me, key, label, answer, expected))
        c.call("join", me, False)
        state = c.call("state?" + urlencode(me), staff=False)
        assert not any("reference" in x for x in state["tasks"])
        c.call(
            "homework",
            {
                **me,
                "task": tid,
                "revision": "",
                "text": answer,
                "taskRevision": state["tasksVersion"],
            },
            False,
        )
        q = state["quiz"]["questions"][0]
        assert not any(
            k in q for k in ("answer", "ref", "explanation", "quote", "source")
        )
        detail = c.call(
            "quiz/submit",
            dict(**me, answers={q["id"]: answer}, paperId=state["quiz"]["id"]),
            False,
        )
        assert detail["pending"] and detail["score"] is None
    c.call("admin/quiz", dict(action="close"))
    items = {
        x["key"]: x for x in c.call("admin/state?view=grading&scope=all")["submissions"]
    }
    calls = []
    for me, key, label, answer, expected in people:
        job = items[key + "||" + tid]
        assert job["score"] is None and job["text"] == answer
        hp = dict(
            kind="homework-grade",
            key=job["key"],
            revision=job["revision"],
            includeReference=True,
            style="strict",
            excerpt=answer,
        )
        detail = c.call("admin/quiz/student", dict(key=key))
        q = detail["items"][0]
        assert q["score"] is None and q["userAnswer"] == answer
        qp = dict(
            kind="quiz-grade",
            key=key,
            revision=detail["revision"],
            style="strict",
            excerpts=[
                dict(
                    no=q["no"],
                    question=q["question"],
                    reference=q["reference"],
                    criteria=q["explanation"],
                    answer=q["userAnswer"],
                )
            ],
        )
        for k, b in (("hw", hp), ("exam", qp)):
            calls.append((k + "_" + label, b, answer, expected))
    return calls, people, tid


def check_marks(c, people, tid):
    # This is a separate teacher decision using the pre-written key. No reply
    # from a model is accepted, substituted as a reference or published here.
    submissions = {
        s["key"]: s for s in c.call("admin/state?view=grading&scope=all")["submissions"]
    }
    assert all(x["score"] is None for x in submissions.values())
    assert c.call("admin/state")["quiz"]["pending"] == len(people)
    for me, key, label, _, expected in people:
        hw = submissions[key + "||" + tid]
        quiz = c.call("admin/quiz/student", dict(key=key))
        assert quiz["pending"] and quiz["score"] is None
        total = sum(expected)
        feedback = f"合成演练核对 · {label}"
        c.call(
            "admin/score",
            dict(
                key=hw["key"],
                revision=hw["revision"],
                score=dict(
                    total=total,
                    feedback=feedback,
                    items=[dict(score=p, reason="预设得分点") for p in expected],
                ),
            ),
        )
        c.call(
            "admin/quiz/review",
            dict(
                key=key,
                revision=quiz["revision"],
                items=[dict(id=quiz["items"][0]["id"], score=total, feedback=feedback)],
            ),
        )
        own = c.call("state?" + urlencode(me), staff=False)
        assert (
            own["quiz"]["myScore"] == total
            and own["quiz"]["feedback"][0]["feedback"] == feedback
        )
        assert own["submissions"][0]["feedback"] == feedback


def evaluate(c, item, folder):
    label, payload, answer, expected = item
    started = time.monotonic()
    status, out = c.request("/api/admin/assist", payload)
    draft = out.get("draft", {})
    rows = draft.get("items", [])
    record = dict(
        label=label,
        status=status,
        seconds=round(time.monotonic() - started, 2),
        gold=sum(expected),
        pred=draft.get("total"),
        parts=expected,
        got=[r["score"] for r in rows],
        reported=round(sum(r.get("reported", r["score"]) for r in rows), 1)
        if rows
        else None,
        flagged=sum(bool(r.get("needsReview")) for r in rows),
        items=len(rows),
        quotes=sum(bool(r.get("evidence")) for r in rows),
    )
    assert all(not r.get("evidence") or r["evidence"] in answer for r in rows)
    save(folder / (label + ".json"), out)
    print(folder.name, label, status, record["gold"], record["pred"], flush=True)
    return record


def save(path, data):
    path.write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf8"
    )


def metrics(records):
    valid = [r for r in records if r["pred"] is not None]
    errors = [abs(r["pred"] - r["gold"]) for r in valid]
    return dict(
        n=len(records),
        valid=len(valid),
        exact=errors.count(0),
        within2=sum(e <= 2 for e in errors),
        mae=round(statistics.mean(errors), 3) if valid else None,
        maximum=max(errors, default=None),
        checked=sum(r["flagged"] for r in valid),
        items=sum(r["items"] for r in valid),
        recomputed=sum(r["reported"] != r["pred"] for r in valid),
        false_credit=sum(r["gold"] == 0 and r["pred"] > 0 for r in valid),
    )


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument(
        "--live",
        action="store_true",
        help="Paid requests to DeepSeek Flash, synthetic cases only",
    )
    p.add_argument(
        "--repeat",
        action="store_true",
        help="Repeat four intermediate answers per case",
    )
    p.add_argument("--cases", nargs="+", choices=CASES, default=list(CASES))
    p.add_argument(
        "--out",
        type=Path,
        required=True,
        help="A new output folder outside the checkout",
    )
    args = p.parse_args()
    if not __debug__:
        raise SystemExit("Run Python with assertions enabled")
    if args.out.resolve().is_relative_to(ROOT):
        raise SystemExit("Choose a new folder outside this checkout")
    args.out.mkdir(parents=True)
    cases = list(dict.fromkeys(args.cases))
    paid = len(cases) * (24 if args.repeat else 16) if args.live else 0
    print(f"Maximum {paid} live requests. No automatic retries.", flush=True)
    results = []
    with isolated(args.live) as (c, usage):
        for name in cases:
            case = CASES[name]
            c.create(case["code"])
            folder = args.out / name
            folder.mkdir()
            calls, people, tid = request_from_room(c, case)
            records = []
            if args.live:
                if args.repeat:
                    calls += [
                        (k + "_again", p, a, e)
                        for k, p, a, e in calls
                        if k.endswith(("compact", "plausible", "partial", "swap"))
                    ]
                with ThreadPoolExecutor(2) as pool:
                    records = list(
                        pool.map(lambda item: evaluate(c, item, folder), calls)
                    )
                save(folder / "comparison.json", records)
                results.extend(records)
            check_marks(c, people, tid)
            print(
                "PASS isolated submissions, pending, teacher decisions, learner receipts",
                case["code"],
                flush=True,
            )
        receipts = (
            [json.loads(line) for line in usage.read_text(encoding="utf8").splitlines()]
            if usage.exists()
            else []
        )
        save(args.out / "usage.json", receipts)
    summary = dict(
        cases=cases,
        requested=paid,
        receipts=len(receipts),
        first=metrics([r for r in results if not r["label"].endswith("_again")]),
        repeat=metrics([r for r in results if r["label"].endswith("_again")]),
    )
    save(args.out / "summary.json", summary)
    print(json.dumps(summary))
    if len(receipts) != paid or any(
        r["status"] != 200 or r.get("model") != "deepseek-flash" for r in receipts
    ):
        raise SystemExit("Provider receipts incomplete")
    # Report all failures; a missing grade never becomes zero.
    for row in [summary["first"], summary["repeat"]]:
        if row["n"] and (
            row["valid"] != row["n"]
            or row["mae"] > 1
            or row["within2"] < 0.9 * row["n"]
            or row["false_credit"]
        ):
            raise SystemExit("Quality check failed; inspect the recorded disagreements")


if __name__ == "__main__":
    main()
