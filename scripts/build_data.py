"""Construye public/data/*.json a partir de data/raw/*.csv.

Uso: .venv/bin/python scripts/build_data.py

Todo es offline: el sitio solo lee los JSON generados. Las fechas se guardan
como texto local "YYYY-MM-DDTHH:mm" (hora Colombia, sin zona) porque así vienen
los datos y así no dependemos de la zona horaria del servidor.
"""

from __future__ import annotations

import csv
import glob
import hashlib
import json
import re
from collections import Counter
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.cluster import DBSCAN, KMeans
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import Ridge
from sklearn.metrics import silhouette_score
from sklearn.neighbors import NearestNeighbors
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import PolynomialFeatures, StandardScaler

ROOT = Path(__file__).resolve().parent.parent
RAW_GLOB = str(ROOT / "data" / "raw" / "*.csv")
OUT = ROOT / "public" / "data"
SEED = 42

EXPECTED_SCHEMA = ["Plot name", "metric (sf_metric)", "Value Prefix", "Value Suffix"]
EXPECTED_METRIC = "synthetic_monitoring_visible_stores"
STEP_S = 10
# Ventana operativa nominal: el sistema arranca ~06:11:20 y se apaga ~00:06:30 del día siguiente.
WINDOW_START = pd.Timedelta(hours=6, minutes=11, seconds=20)
WINDOW_END = pd.Timedelta(days=1, minutes=6, seconds=30)
DATA_START = pd.Timestamp("2026-02-01 00:00:00")
DATA_END = pd.Timestamp("2026-02-11 15:00:00")  # corte de la extracción
STABLE_FROM = "09:00"  # antes, la rampa de arranque hace inestable el ratio real/esperado
RATIO_THRESHOLD = 0.85
MIN_INCIDENT_MIN = 3
MERGE_GAP_MIN = 5
RECOVERED_RATIO = 0.95  # al limpiar para entrenar, un incidente se extiende hasta recuperar este índice
WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]
HEADER_RE = re.compile(r"^\w{3} (\w{3} \d{2} \d{4} \d{2}:\d{2}:\d{2}) GMT([+-]\d{4}) \((.*)\)$")


def num(x: float) -> str:
    """Número con separador de miles en formato colombiano (punto)."""
    return f"{x:,.0f}".replace(",", ".")


def dec(x: float, digits: int = 1) -> str:
    """Número con coma decimal, para los textos que se muestran."""
    return f"{x:.{digits}f}".replace(".", ",")


def fmt(ts: pd.Timestamp) -> str:
    return ts.strftime("%Y-%m-%dT%H:%M")


# ---------------------------------------------------------------- 1. carga y calidad


def load_raw() -> tuple[pd.DataFrame, list[dict]]:
    """Lee cada CSV ancho tal cual, sin corregir nada: la calidad se mide antes de limpiar."""
    rows, files = [], []
    for path in sorted(glob.glob(RAW_GLOB)):
        raw = Path(path).read_bytes()
        table = list(csv.reader(raw.decode("utf-8").splitlines()))
        header, data = table[0], table[1]
        files.append({
            "name": Path(path).name,
            "sha": hashlib.sha256(raw).hexdigest(),
            "schema_ok": header[:4] == EXPECTED_SCHEMA and len(table) == 2,
            "metric_ok": data[1] == EXPECTED_METRIC,
        })
        for col, value in zip(header[4:], data[4:]):
            m = HEADER_RE.match(col)
            rows.append({
                "file": Path(path).name,
                "t": pd.to_datetime(m.group(1), format="%b %d %Y %H:%M:%S") if m else pd.NaT,
                "tz": m.group(2) if m else None,
                "raw": value,
            })
    df = pd.DataFrame(rows)
    df["v"] = pd.to_numeric(df["raw"], errors="coerce")
    return df, files


def operational_windows() -> list[tuple[pd.Timestamp, pd.Timestamp]]:
    """Ventanas nominales 06:11:20 -> 00:06:30, recortadas al rango extraído."""
    days = pd.date_range("2026-02-01", "2026-02-11", freq="D")
    return [(d + WINDOW_START, min(d + WINDOW_END, DATA_END)) for d in days]


def find_gaps(ts: pd.Series) -> list[dict]:
    """Huecos entre lecturas consecutivas de más de un paso. Nocturno = el apagado diario."""
    ts = ts.sort_values().reset_index(drop=True)
    delta = ts.diff().dt.total_seconds()
    gaps = []
    for i in np.where(delta > STEP_S)[0]:
        start, end = ts[i - 1], ts[i]
        nightly = start.hour == 0 and start.minute <= 10 and end.hour == 6
        gaps.append({
            "start": fmt(start), "end": fmt(end),
            "minutes": round((end - start).total_seconds() / 60, 1),
            "kind": "nocturno" if nightly else "inesperado",
        })
    return gaps


def measure_quality(df: pd.DataFrame, files: list[dict]) -> tuple[dict, dict]:
    """Las 4 dimensiones (P1/P2). Cada score es un porcentaje con fórmula en docs/datos.md."""
    n_raw = len(df)
    unique = df.dropna(subset=["t"]).drop_duplicates("t")
    n_unique = len(unique)

    # Completitud: lecturas presentes / esperadas cada 10 s dentro de las ventanas operativas.
    nulls = int(df["v"].isna().sum())
    expected = present = 0
    for start, end in operational_windows():
        expected += int((end - start).total_seconds() // STEP_S) + 1
        present += int(unique["t"].between(start, end).sum() - unique.loc[unique["t"].between(start, end), "v"].isna().sum())
    gaps = find_gaps(unique["t"])
    unexpected = [g for g in gaps if g["kind"] == "inesperado"]
    completeness = 100 * present / expected

    # Unicidad: archivos idénticos por hash y timestamps repetidos por solape.
    sha_counts = Counter(f["sha"] for f in files)
    dup_files = sum(c - 1 for c in sha_counts.values())
    uniqueness = 100 * n_unique / n_raw

    # Consistencia: esquema, métrica, zona horaria, rejilla de 10 s y valores iguales en solapes.
    values_per_t = df.groupby("t")["v"].nunique()
    repeated = df.groupby("t").size()
    overlapped = repeated[repeated > 1].index
    conflicts = int((values_per_t.loc[overlapped] > 1).sum())
    rates = {
        "schema": np.mean([f["schema_ok"] and f["metric_ok"] for f in files]),
        "tz": float((df["tz"] == "-0500").mean()),
        "grid": float((unique["t"].dt.second % STEP_S == 0).mean()),
        "overlap": 1 - conflicts / max(len(overlapped), 1),
    }
    consistency = 100 * float(np.prod(list(rates.values())))

    # Validez: numérico, >= 0, fecha en rango y sin saltos imposibles en 10 s.
    s = unique.set_index("t")["v"].sort_index()
    level = s.between_time(STABLE_FROM, "23:59:59").median()
    step = s.index.to_series().diff().dt.total_seconds()
    impossible = (s.diff().abs() > 0.5 * level) & (step == STEP_S)
    in_range = (s.index >= DATA_START) & (s.index <= DATA_END)
    invalid = s.isna() | (s < 0) | ~in_range | impossible
    validity = 100 * (1 - invalid.mean())
    zeros = s[s == 0]
    zero_times = [t.strftime("%d feb %H:%M:%S") for t in zeros.index]
    max_jump = float(s.diff()[step == STEP_S].abs().max())

    dims = [
        {"dimension": "completitud", "score": round(completeness, 2),
         "check": "Lecturas presentes / esperadas cada 10 s en la ventana operativa diaria (06:11:20 a 00:06:30; el 11 feb hasta las 15:00). También nulos.",
         "finding": f"{nulls} nulos. {num(present)} de {num(expected)} lecturas esperadas. Apagado nocturno diario (~00:06 a ~06:11, fuera de la ventana). "
                    f"{len(unexpected)} huecos inesperados dentro de la ventana, el mayor el 8 feb 19:00-19:59 (59,7 min); "
                    "otros cortos a las 07:00/08:00/19:00/23:00 y la noche del 4 al 5 feb el corte llegó a las 00:00 y no a las 00:06.",
         "action": "No imputar: los huecos se muestran como 'sin datos' (nunca como 0) y no se unen con líneas. Solo K-Means interpola el hueco del 8 feb."},
        {"dimension": "unicidad", "score": round(uniqueness, 2),
         "check": "Instantes únicos / lecturas totales; archivos idénticos por hash SHA-256.",
         "finding": f"{len(files)} archivos, {dup_files} duplicados exactos. {num(n_raw)} lecturas, {num(n_unique)} instantes únicos ({num(n_raw - n_unique)} repetidos por solape entre archivos).",
         "action": "Deduplicar por timestamp (los valores repetidos son idénticos, así que no hay que elegir)."},
        {"dimension": "consistencia", "score": round(consistency, 2),
         "check": "Producto de 4 tasas: archivos con esquema y métrica esperados, lecturas en GMT-0500, timestamps en la rejilla de 10 s y solapes sin conflicto.",
         "finding": f"Mismo esquema y métrica en {len(files)} archivos; todas las lecturas en GMT-0500 (hora Colombia); todas alineadas a 10 s; "
                    f"{num(len(overlapped))} instantes repetidos y {conflicts} con valores distintos.",
         "action": "Ninguna corrección necesaria. Se conserva la hora local sin zona."},
        {"dimension": "validez", "score": round(validity, 2),
         "check": "Lecturas numéricas, no negativas, con fecha entre 1 feb y 11 feb 15:00 y sin saltos > 50 % del nivel mediano en 10 s.",
         "finding": f"0 no numéricos, 0 negativos, 0 fuera de rango; salto máximo en 10 s = {num(max_jump)} (~{100 * max_jump / level:.0f} % del nivel mediano). "
                    + f"Sospechosos aparte: {len(zeros)} ceros, todos en el arranque o el apagado ({', '.join(zero_times)}). Son el borde de la rampa, no caídas.",
         "action": "Se conservan los ceros (son coherentes con la rampa) y se excluye la rampa del análisis (todo desde las 09:00). Los valores atípicos no se borran: pueden ser el incidente."},
    ]
    quality = {"dimensions": dims, "files": len(files), "duplicateFiles": dup_files,
               "rawReadings": n_raw, "uniqueReadings": n_unique, "conflicts": conflicts, "gaps": gaps}
    extra = {"zeros": len(zeros), "rates": rates, "level": level}
    return quality, extra


def clean_series(df: pd.DataFrame) -> pd.Series:
    """Deduplica y pasa a mediana por minuto. Minutos sin lecturas no existen (no se rellenan)."""
    s = df.dropna(subset=["t", "v"]).drop_duplicates("t").set_index("t")["v"].sort_index()
    return s.resample("1min").median().dropna()


# ---------------------------------------------------------------- 2. valor esperado


def to_matrix(minute: pd.Series) -> pd.DataFrame:
    """Filas = día, columnas = minuto del día (0..1439)."""
    frame = pd.DataFrame({"v": minute.values}, index=minute.index)
    frame["day"] = frame.index.normalize()
    frame["m"] = frame.index.hour * 60 + frame.index.minute
    return frame.pivot(index="day", columns="m", values="v")


def expected_matrix(mat: pd.DataFrame) -> tuple[pd.DataFrame, pd.Series]:
    """Para cada día: mediana de los OTROS días en ese minuto x nivel del día.

    El nivel es la mediana de real / mediana-de-otros desde las 09:00: así un domingo
    (más bajo) se compara con la forma típica pero a su propia escala, y la mediana
    hace que un incidente no infle ni hunda el nivel.
    """
    stable = mat.columns >= 9 * 60
    exp = pd.DataFrame(index=mat.index, columns=mat.columns, dtype=float)
    levels = {}
    for day in mat.index:
        others = mat.drop(index=day).median(axis=0)
        level = (mat.loc[day, stable] / others[stable]).median()
        levels[day] = level
        exp.loc[day] = others * level
    exp.loc[:, ~stable] = np.nan  # rampa de arranque: sin esperado
    return exp, pd.Series(levels)


def band_quantiles(mat: pd.DataFrame, exp: pd.DataFrame) -> tuple[float, float]:
    """Banda robusta: cuantiles 1 % y 99 % del residuo relativo real/esperado - 1."""
    resid = (mat / exp - 1).stack().dropna()
    return float(resid.quantile(0.01)), float(resid.quantile(0.99))


def build_points(mat: pd.DataFrame, exp: pd.DataFrame, q: tuple[float, float]) -> list[dict]:
    points = []
    for day in mat.index:
        for m, v in mat.loc[day].dropna().items():
            t = day + pd.Timedelta(minutes=int(m))
            e = exp.loc[day, m]
            ok = pd.notna(e)
            points.append({"t": fmt(t), "v": int(round(v)),
                           "expected": int(round(e)) if ok else None,
                           "lower": int(round(e * (1 + q[0]))) if ok else None,
                           "upper": int(round(e * (1 + q[1]))) if ok else None})
    return points


# ---------------------------------------------------------------- 3. incidentes


def severity(min_ratio: float, minutes: int) -> str:
    """Regla simple: profundidad o duración, lo que sea peor."""
    if min_ratio < 0.5 or minutes >= 30:
        return "alta"
    if min_ratio < 0.7 or minutes >= 10:
        return "media"
    return "baja"


def detect_incidents(ratio: pd.Series, real: pd.Series, exp: pd.Series) -> list[dict]:
    """ratio < 0.85 desde las 09:00; une tramos separados por <= 5 min; exige >= 3 min."""
    below = ratio[ratio < RATIO_THRESHOLD].index
    groups: list[list[pd.Timestamp]] = []
    for t in below:
        if groups and (t - groups[-1][-1]) <= pd.Timedelta(minutes=MERGE_GAP_MIN + 1):
            groups[-1].append(t)
        else:
            groups.append([t])
    incidents = []
    for g in groups:
        start, end = g[0], g[-1]
        minutes = int((end - start).total_seconds() // 60) + 1
        if minutes < MIN_INCIDENT_MIN:
            continue
        r, e = real[start:end], exp[start:end]
        min_ratio = float(ratio[start:end].min())
        incidents.append({
            "id": f"inc-{start.strftime('%m%d-%H%M')}", "start": fmt(start), "end": fmt(end),
            "durationMin": minutes, "minRatio": round(min_ratio, 3),
            "deficitPct": round(float(100 * (e - r).sum() / e.sum()), 1),
            "severity": severity(min_ratio, minutes),
        })
    return incidents


def knee_eps(dist: np.ndarray) -> float:
    """Codo de la curva de k-distancias: punto más lejano a la recta entre sus extremos."""
    y = np.sort(dist)
    x = np.arange(len(y))
    p1, p2 = np.array([0, y[0]]), np.array([len(y) - 1, y[-1]])
    # normalizamos ambos ejes para que la distancia no dependa de la escala
    xn, yn = x / x[-1], (y - y[0]) / (y[-1] - y[0])
    d = np.abs(yn - xn)  # distancia (proporcional) a la diagonal y = x
    return float(y[int(np.argmax(d))])


def dbscan_check(ratio: pd.Series, incidents: list[dict]) -> dict:
    """DBSCAN (P12) sobre ratio y su cambio minuto a minuto, escalados. Ruido = anomalía."""
    step = ratio.index.to_series().diff() == pd.Timedelta(minutes=1)
    change = ratio.diff().where(step, 0.0)
    X = StandardScaler().fit_transform(np.column_stack([ratio.values, change.values]))
    min_samples = 2 * X.shape[1]  # regla práctica: 2 x dimensiones
    dist, _ = NearestNeighbors(n_neighbors=min_samples).fit(X).kneighbors(X)
    eps = knee_eps(dist[:, -1])
    labels = DBSCAN(eps=eps, min_samples=min_samples).fit_predict(X)
    noise = pd.Series(labels == -1, index=ratio.index)

    inc_mask = pd.Series(False, index=ratio.index)
    hits = []
    for inc in incidents:
        span = (ratio.index >= pd.Timestamp(inc["start"])) & (ratio.index <= pd.Timestamp(inc["end"]))
        inc_mask |= span
        hits.append(int(noise[span].sum()))
    outside = noise & ~inc_mask
    low_out = int((outside & (ratio < 1)).sum())
    agreement = (
        f"{sum(h > 0 for h in hits)} de {len(incidents)} incidentes de la regla tienen minutos marcados como ruido por DBSCAN "
        f"({int((noise & inc_mask).sum())} de {int(inc_mask.sum())} minutos de incidente). "
        f"DBSCAN marca además {int(outside.sum())} minutos fuera de incidentes ({low_out} por debajo y {int(outside.sum()) - low_out} por encima de lo esperado): "
        "son cambios bruscos del ratio o picos sobre lo esperado, que la regla ignora porque solo busca caídas sostenidas."
    )
    return {"method": "DBSCAN", "eps": round(eps, 3), "minSamples": min_samples,
            "noisePct": round(float(100 * noise.mean()), 2), "agreement": agreement,
            "_hits": hits}


# ---------------------------------------------------------------- 4. pronóstico

FORECAST_MINUTES = list(range(15 * 60 + 5, 24 * 60, 5))  # 15:05 ... 23:55
MORNING = list(range(9 * 60, 15 * 60 + 1))  # 09:00 ... 15:00, lo conocido del día evaluado


def morning_level(row: pd.Series, ref: pd.Series) -> float:
    """Nivel del día = mediana de real/referencia entre 09:00 y 15:00."""
    return float((row[MORNING] / ref[MORNING]).median())


def norm_by_morning(row: pd.Series) -> pd.Series:
    return row / row[MORNING].mean()


def candidate_predictions(train: pd.DataFrame, today: pd.Series, weekday: int) -> dict[str, np.ndarray]:
    """train = días anteriores completos; today = día evaluado (solo se usa hasta 15:00)."""
    mins = FORECAST_MINUTES
    yesterday = train.iloc[-1]
    profile = train.median(axis=0)
    preds = {
        "Igual que ayer": yesterday[mins].values,
        "Ayer ajustado por nivel": yesterday[mins].values * morning_level(today, yesterday),
        "Perfil mediano por nivel": profile[mins].values * morning_level(today, profile),
    }
    scale = today[MORNING].mean()
    hours = np.array(mins) / 60

    # Ridge polinomial (P5 + P6): forma del día normalizada como polinomio de la hora.
    stable = [m for m in train.columns if m >= 9 * 60]
    Xh, y = [], []
    for _, row in train.iterrows():
        r = norm_by_morning(row)[stable].dropna()
        Xh.extend(np.array(r.index) / 60)
        y.extend(r.values)
    ridge = make_pipeline(PolynomialFeatures(degree=6), StandardScaler(), Ridge(alpha=1.0))
    ridge.fit(np.array(Xh).reshape(-1, 1), y)
    preds["Ridge polinomial"] = ridge.predict(hours.reshape(-1, 1)) * scale

    # Random Forest de regresión (P10 extendido): combina hora, ayer y perfil normalizados.
    rows = []
    for i in range(1, len(train)):
        day, prev = norm_by_morning(train.iloc[i]), norm_by_morning(train.iloc[i - 1])
        prof = train.iloc[:i].apply(norm_by_morning, axis=1).median(axis=0)
        for m in stable:
            if pd.notna(day[m]) and pd.notna(prev[m]) and pd.notna(prof[m]):
                rows.append((m / 60, prev[m], prof[m], day[m]))
    data = np.array(rows)
    rf = RandomForestRegressor(n_estimators=200, min_samples_leaf=5, random_state=SEED, n_jobs=-1)
    rf.fit(data[:, :3], data[:, 3])
    y_norm, p_norm = norm_by_morning(yesterday), train.apply(norm_by_morning, axis=1).median(axis=0)
    Xf = np.column_stack([hours, y_norm[mins].values, p_norm[mins].values])
    preds["Random Forest"] = rf.predict(Xf) * scale
    return preds


def with_edges(ratio: pd.Series, inc: dict) -> tuple[pd.Timestamp, pd.Timestamp]:
    """Extiende un incidente a su caída y recuperación: minutos contiguos con índice < 0.95.

    La regla corta en 0.85, así que el borde (p. ej. 10 feb 16:40, índice 0.851) no es
    "incidente", pero sigue siendo parte de la caída y no debe copiarse al pronóstico.
    Se detiene al recuperar el nivel o al llegar a un hueco de datos.
    """
    minute = pd.Timedelta(minutes=1)
    start, end = pd.Timestamp(inc["start"]), pd.Timestamp(inc["end"])
    while ratio.get(start - minute, 1.0) < RECOVERED_RATIO:
        start -= minute
    while ratio.get(end + minute, 1.0) < RECOVERED_RATIO:
        end += minute
    return start, end


def fill_incidents(mat: pd.DataFrame, exp: pd.DataFrame, incidents: list[dict], ratio: pd.Series) -> pd.DataFrame:
    """Copia con cada incidente y sus bordes reemplazados por el esperado (para entrenar)."""
    out = mat.copy()
    for inc in incidents:
        s, e = with_edges(ratio, inc)
        day = s.normalize()
        cols = [m for m in out.columns if s.hour * 60 + s.minute <= m <= e.hour * 60 + e.minute]
        out.loc[day, cols] = exp.loc[day, cols]
    # El hueco del 8 feb (19:00-19:59) se interpola SOLO aquí, para que "ayer" y K-Means
    # no tengan una hora vacía. La serie que se muestra nunca se interpola.
    feb8 = pd.Timestamp("2026-02-08")
    stable = out.columns >= 9 * 60
    out.loc[feb8, stable] = out.loc[feb8, stable].astype(float).interpolate(limit_area="inside").values
    return out


def metrics(actual: np.ndarray, pred: np.ndarray) -> dict:
    ok = ~np.isnan(actual) & ~np.isnan(pred)
    a, p = actual[ok], pred[ok]
    return {"mape": float(100 * np.mean(np.abs(a - p) / a)), "mae": float(np.mean(np.abs(a - p))),
            "rmse": float(np.sqrt(np.mean((a - p) ** 2)))}


SIMPLICITY = ["Igual que ayer", "Ayer ajustado por nivel", "Perfil mediano por nivel", "Ridge polinomial", "Random Forest"]
TIE_PP = 0.5  # diferencias de MAPE menores a medio punto se consideran empate


def forecast(mat: pd.DataFrame, train_mat: pd.DataFrame) -> tuple[list[dict], dict]:
    """Validación temporal día a día (4 a 10 feb) y pronóstico del 11 feb."""
    days = list(mat.index)
    errors: dict[str, dict[str, list]] = {n: {"a": [], "p": [], "day": []} for n in SIMPLICITY}
    folds = []
    for day in [d for d in days if pd.Timestamp("2026-02-04") <= d <= pd.Timestamp("2026-02-10")]:
        train = train_mat.loc[train_mat.index < day]  # SOLO días anteriores: sin fuga
        today = mat.loc[day]
        preds = candidate_predictions(train, today, day.weekday())
        actual = today[FORECAST_MINUTES].values
        for name, p in preds.items():
            errors[name]["a"].extend(actual)
            errors[name]["p"].extend(p)
            errors[name]["day"].extend([day] * len(p))
            folds.append({"date": day.strftime("%Y-%m-%d"), "candidate": name,
                          "mape": round(metrics(actual, p)["mape"], 2)})

    inc_day = pd.Timestamp("2026-02-10")
    candidates = []
    for name in SIMPLICITY:
        a, p, d = (np.array(errors[name][k]) for k in ("a", "p", "day"))
        all_m, clean_m = metrics(a, p), metrics(a[d != inc_day], p[d != inc_day])
        candidates.append({"name": name, "mape": round(all_m["mape"], 2), "mapeNoIncident": round(clean_m["mape"], 2),
                           "mae": round(all_m["mae"]), "rmse": round(all_m["rmse"])})

    best = min(c["mapeNoIncident"] for c in candidates)
    tied = [c["name"] for c in candidates if c["mapeNoIncident"] - best < TIE_PP]
    chosen = min(tied, key=SIMPLICITY.index)
    why = (
        f"Empatan (a menos de {dec(TIE_PP)} puntos): {', '.join(tied)}. Se elige '{chosen}' por ser el más simple del empate. "
        if len(tied) > 1 else
        f"'{chosen}' gana por más de {dec(TIE_PP)} puntos a los demás y además es de los más simples: un modelo más complejo no mejora el error. "
    )
    reason = (
        f"Menor MAPE sin el 10 feb: {dec(best, 2)} %. {why}"
        "Se compara sin el 10 feb porque su incidente es un error que ningún modelo puede anticipar."
    )

    # Banda: cuantiles 5 % y 95 % del error relativo del modelo elegido en la validación.
    a, p = np.array(errors[chosen]["a"]), np.array(errors[chosen]["p"])
    ok = ~np.isnan(a) & ~np.isnan(p)
    rel = a[ok] / p[ok] - 1
    lo, hi = float(np.quantile(rel, 0.05)), float(np.quantile(rel, 0.95))

    target = pd.Timestamp("2026-02-11")
    preds = candidate_predictions(train_mat.loc[train_mat.index < target], mat.loc[target], target.weekday())
    yhat = preds[chosen]
    points = [{"t": fmt(target + pd.Timedelta(minutes=m)), "yhat": int(round(y)),
               "lower": int(round(y * (1 + lo))), "upper": int(round(y * (1 + hi)))}
              for m, y in zip(FORECAST_MINUTES, yhat)]
    info = {"chosen": chosen, "reason": reason, "candidates": candidates, "folds": folds,
            "_band": (lo, hi)}
    return points, info


# ---------------------------------------------------------------- 5. K-Means


def hourly_features(filled: pd.DataFrame) -> pd.DataFrame:
    """Nivel medio por hora de 09 a 23 por día completo. Solo se interpola el hueco del 8 feb."""
    cols = list(range(9 * 60, 24 * 60))
    sub = filled.loc[filled.index <= pd.Timestamp("2026-02-10"), cols]
    feb8 = pd.Timestamp("2026-02-08")
    sub.loc[feb8] = sub.loc[feb8].interpolate(limit_area="inside")
    hours = np.array(cols) // 60
    return sub.T.groupby(hours).mean().T


def cluster_days(feat: pd.DataFrame) -> tuple[pd.Series, dict, list[dict]]:
    X = StandardScaler().fit_transform(feat.values)
    trials = []
    for k in range(2, 5):
        labels = KMeans(n_clusters=k, n_init=10, random_state=SEED).fit_predict(X)
        trials.append({"k": k, "silhouette": float(silhouette_score(X, labels)), "labels": labels})
    best = max(trials, key=lambda r: r["silhouette"])
    # Reordenamos los clusters por nivel medio para que 0 sea siempre el más bajo.
    raw = pd.Series(best["labels"], index=feat.index)
    order = feat.mean(axis=1).groupby(raw).mean().sort_values().index
    remap = {old: new for new, old in enumerate(order)}
    labels = raw.map(remap)
    names = {2: ["Nivel bajo", "Nivel alto"], 3: ["Nivel bajo", "Nivel medio", "Nivel alto"],
             4: ["Nivel bajo", "Nivel medio-bajo", "Nivel medio-alto", "Nivel alto"]}[best["k"]]
    profiles = [{"hour": int(h), "values": [int(round(feat.loc[labels == c, h].mean())) for c in range(best["k"])]}
                for h in feat.columns]
    info = {"k": best["k"], "silhouette": round(best["silhouette"], 3), "labels": names, "profiles": profiles}
    sil = [{"k": r["k"], "silhouette": round(r["silhouette"], 3)} for r in trials]
    return labels, info, sil


# ---------------------------------------------------------------- 6. días


def build_days(mat: pd.DataFrame, exp: pd.DataFrame, readings: pd.Series, clusters: pd.Series) -> list[dict]:
    out = []
    windows = dict(zip(pd.date_range("2026-02-01", "2026-02-11", freq="D"), operational_windows()))
    for day in mat.index:
        stable = mat.loc[day, mat.columns >= 9 * 60].dropna()
        e = exp.loc[day, stable.index]
        start = day + WINDOW_START
        end = day + WINDOW_END  # ventana nominal completa: el 11 feb queda con cobertura baja
        nominal = int((end - start).total_seconds() // STEP_S) + 1
        present = int(readings.index.to_series().between(start, end).sum())
        out.append({
            "date": day.strftime("%Y-%m-%d"), "weekday": WEEKDAYS[day.weekday()],
            "complete": bool(windows[day][1] == end),
            "avg": int(round(stable.mean())),
            "max": int(round(stable.max())), "maxAt": fmt(day + pd.Timedelta(minutes=int(stable.idxmax()))),
            "min": int(round(stable.min())), "minAt": fmt(day + pd.Timedelta(minutes=int(stable.idxmin()))),
            "availabilityIdx": round(float(100 * stable.sum() / e.sum()), 1),
            "coveragePct": round(100 * present / nominal, 1),
            "cluster": int(clusters[day]) if day in clusters.index else None,
        })
    return out


# ---------------------------------------------------------------- main


def write_json(name: str, data) -> None:
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    (OUT / name).write_text(text + "\n", encoding="utf-8")


def strip_private(d: dict) -> dict:
    return {k: v for k, v in d.items() if not k.startswith("_")}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    df, files = load_raw()
    quality, qextra = measure_quality(df, files)
    readings = df.dropna(subset=["t", "v"]).drop_duplicates("t").set_index("t")["v"].sort_index()
    minute = clean_series(df)

    mat = to_matrix(minute)
    exp, levels = expected_matrix(mat)
    q = band_quantiles(mat, exp)
    points = build_points(mat, exp, q)

    real_s = minute
    exp_s = exp.stack().rename("e")
    exp_s.index = [d + pd.Timedelta(minutes=int(m)) for d, m in exp_s.index]
    exp_s = exp_s.reindex(real_s.index)
    ratio = (real_s / exp_s).dropna()
    incidents = detect_incidents(ratio, real_s, exp_s)
    check = dbscan_check(ratio, incidents)

    filled = fill_incidents(mat, exp, incidents, ratio)
    fpoints, finfo = forecast(mat, filled)
    labels, cinfo, sil = cluster_days(hourly_features(filled))
    days = build_days(mat, exp, readings, labels)

    models = {
        "anomaly": {"description": "Índice = real / esperado. Esperado = mediana de los otros días en ese minuto x nivel del día. "
                                   f"Incidente: desde las 09:00, índice < {dec(RATIO_THRESHOLD, 2)} al menos {MIN_INCIDENT_MIN} min, uniendo cortes de hasta {MERGE_GAP_MIN} min.",
                    "threshold": RATIO_THRESHOLD, "minMinutes": MIN_INCIDENT_MIN},
        "forecast": strip_private(finfo),
        "anomalyCheck": strip_private(check),
        "clusters": cinfo,
    }
    write_json("series.json", points)
    write_json("incidents.json", incidents)
    write_json("days.json", days)
    write_json("forecast.json", fpoints)
    write_json("quality.json", quality)
    write_json("models.json", models)

    # Resumen para docs/datos.md
    print("Banda residuo (q01, q99):", [round(x, 3) for x in q])
    print("Niveles por día:", {d.strftime("%m-%d"): round(v, 3) for d, v in levels.items()})
    print("Ceros:", qextra["zeros"], "Tasas consistencia:", qextra["rates"])
    for d in quality["dimensions"]:
        print(f"  {d['dimension']}: {d['score']}")
    for i in incidents:
        print("  inc", i, "limpieza:", *(t.strftime("%H:%M") for t in with_edges(ratio, i)))
    print("DBSCAN:", check)
    for c in finfo["candidates"]:
        print("  fc", c)
    print("Elegido:", finfo["chosen"], "banda:", finfo["_band"])
    print("Silueta:", sil, "labels:", labels.to_dict())


if __name__ == "__main__":
    main()
