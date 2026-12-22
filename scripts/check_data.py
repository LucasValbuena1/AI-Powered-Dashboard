"""Verifica public/data/*.json contra el contrato de CLAUDE.md y los hechos conocidos.

Uso: .venv/bin/python scripts/check_data.py   (sale con error si algo no cuadra)
"""

import json
import math
import re
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "public" / "data"
TS = re.compile(r"^2026-02-(0[1-9]|1[01])T([01]\d|2[0-3]):[0-5]\d$")
DATE = re.compile(r"^2026-02-(0[1-9]|1[01])$")
MAX_V = 6_198_472


def load(name):
    text = (DATA / name).read_text(encoding="utf-8")
    assert "NaN" not in text and "Infinity" not in text, f"{name}: NaN/Infinity"
    return json.loads(text)


def keys(obj, expected, where):
    assert set(obj) == set(expected), f"{where}: claves {sorted(obj)} != {sorted(expected)}"


def is_num(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def check_series():
    s = load("series.json")
    ts = [p["t"] for p in s]
    assert ts == sorted(ts), "series: desordenada"
    assert len(ts) == len(set(ts)), "series: minutos duplicados"
    assert ts[0] == "2026-02-01T06:11" and ts[-1] == "2026-02-11T15:00", (ts[0], ts[-1])
    for p in s:
        keys(p, ["t", "v", "expected", "lower", "upper"], "series")
        assert TS.match(p["t"]), p["t"]
        assert is_num(p["v"]) and 0 <= p["v"] <= MAX_V, p
        band = [p["expected"], p["lower"], p["upper"]]
        assert all(x is None for x in band) or all(is_num(x) for x in band), p
        if p["expected"] is not None:
            assert p["lower"] <= p["expected"] <= p["upper"], p
            assert p["t"][11:] >= "09:00", f"esperado antes de las 09:00: {p}"
    # El hueco del 8 feb no se rellena: no hay minutos entre 19:01 y 19:58.
    assert not [t for t in ts if "2026-02-08T19:01" <= t <= "2026-02-08T19:58"], "hueco 8 feb relleno"
    # Ni el hueco nocturno.
    assert not [t for t in ts if "01:00" <= t[11:] < "06:00"], "datos en el hueco nocturno"
    return s


def check_incidents():
    inc = load("incidents.json")
    assert inc == sorted(inc, key=lambda i: i["start"])
    assert len({i["id"] for i in inc}) == len(inc)
    for i in inc:
        keys(i, ["id", "start", "end", "durationMin", "minRatio", "deficitPct", "severity"], "incident")
        assert TS.match(i["start"]) and TS.match(i["end"]) and i["start"] <= i["end"], i
        assert i["start"][11:] >= "09:00", i
        assert i["durationMin"] >= 3 and 0 <= i["minRatio"] < 0.85 and 0 < i["deficitPct"] <= 100, i
        assert i["severity"] in ("alta", "media", "baja"), i
    return inc


def check_days():
    days = load("days.json")
    assert [d["date"] for d in days] == [f"2026-02-{d:02d}" for d in range(1, 12)]
    names = {"01": "domingo", "02": "lunes", "08": "domingo", "09": "lunes"}
    for d in days:
        keys(d, ["date", "weekday", "complete", "avg", "max", "maxAt", "min", "minAt",
                 "availabilityIdx", "coveragePct", "cluster"], "day")
        assert DATE.match(d["date"])
        if d["date"][-2:] in names:
            assert d["weekday"] == names[d["date"][-2:]], d
        assert d["complete"] == (d["date"] != "2026-02-11"), d
        assert d["min"] <= d["avg"] <= d["max"] <= MAX_V, d
        for k in ("maxAt", "minAt"):
            assert d[k].startswith(d["date"]) and d[k][11:] >= "09:00", d
        assert 0 < d["coveragePct"] <= 100 and 0 < d["availabilityIdx"] < 200, d
        assert (d["cluster"] is None) == (d["date"] == "2026-02-11"), d
    return days


def check_forecast():
    fc = load("forecast.json")
    ts = [p["t"] for p in fc]
    assert ts == sorted(ts) and len(ts) == len(set(ts))
    assert all("2026-02-11T15:01" <= t <= "2026-02-11T23:59" for t in ts)
    for p in fc:
        keys(p, ["t", "yhat", "lower", "upper"], "forecast")
        assert 0 < p["lower"] <= p["yhat"] <= p["upper"], p
    # Sin picos falsos: ningún punto se aparta más de 5 % del promedio de sus vecinos antes
    # de las 22:00 (después empieza el descenso nocturno). Atrapa residuos de un incidente.
    for a, b, c in zip(fc, fc[1:], fc[2:]):
        if b["t"][11:] < "22:00":
            assert abs(b["yhat"] / ((a["yhat"] + c["yhat"]) / 2) - 1) < 0.05, f"pico aislado: {b}"


def check_quality():
    q = load("quality.json")
    keys(q, ["dimensions", "files", "duplicateFiles", "rawReadings", "uniqueReadings", "conflicts", "gaps"], "quality")
    assert (q["files"], q["duplicateFiles"], q["rawReadings"], q["uniqueReadings"], q["conflicts"]) == (201, 4, 69128, 67141, 0), q
    assert [d["dimension"] for d in q["dimensions"]] == ["completitud", "unicidad", "consistencia", "validez"]
    for d in q["dimensions"]:
        keys(d, ["dimension", "score", "check", "finding", "action"], "dimension")
        assert 0 <= d["score"] <= 100 and d["finding"] and d["action"], d
    nightly = [g for g in q["gaps"] if g["kind"] == "nocturno"]
    assert len(nightly) == 10, len(nightly)  # una noche entre cada par de días
    assert any(g["kind"] == "inesperado" and g["start"] == "2026-02-08T19:00" for g in q["gaps"])


def check_models():
    m = load("models.json")
    keys(m, ["anomaly", "forecast", "anomalyCheck", "clusters"], "models")
    f = m["forecast"]
    names = {c["name"] for c in f["candidates"]}
    assert f["chosen"] in names and len(names) == 5
    assert m["anomalyCheck"]["method"] == "DBSCAN" and m["anomalyCheck"]["eps"] > 0
    c = m["clusters"]
    assert 2 <= c["k"] <= 4 and -1 <= c["silhouette"] <= 1 and len(c["labels"]) == c["k"]
    assert [p["hour"] for p in c["profiles"]] == list(range(9, 24))
    assert all(len(p["values"]) == c["k"] for p in c["profiles"])


if __name__ == "__main__":
    check_series()
    check_incidents()
    check_days()
    check_forecast()
    check_quality()
    check_models()
    print("OK: los 6 JSON cumplen el contrato")
