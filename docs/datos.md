# Datos: método, fórmulas y resultados

Se genera con `.venv/bin/python scripts/build_data.py` y se verifica con `scripts/check_data.py`.
Todo corre offline; el sitio solo lee `public/data/*.json`. Semilla: `random_state=42`.

## 1. Fuente

- 201 CSV en `data/raw/` (no se publica). Cada uno es "ancho": 4 columnas de metadatos y una columna por timestamp, con una sola fila de datos.
- Una sola serie agregada, `synthetic_monitoring_visible_stores`, con una lectura cada 10 s, del 2026-02-01 06:11:20 al 2026-02-11 15:00:00, en hora Colombia (GMT-0500).
- La unidad no está documentada (valores de 0 a 6.198.472). La llamamos **"tiendas visibles (métrica sintética)"**. No hay tienda, ciudad, país ni eventos, así que no se atribuyen causas a los incidentes.

## 2. Calidad (P1, P2): se mide ANTES de limpiar

| Dimensión | Puntaje | Fórmula | Hallazgo | Acción |
|---|---|---|---|---|
| Completitud | **99,18** | `100 × lecturas presentes / lecturas esperadas` cada 10 s en la ventana operativa nominal 06:11:20 → 00:06:30 del día siguiente (11 feb solo hasta 15:00) | 0 nulos. 67.141 de 67.693. Apagado nocturno diario (fuera de la ventana). 7 huecos inesperados: 8 feb 19:00-19:59 (59,7 min) y otros cortos que empiezan en hora exacta: 2 feb 23:00 (8,8 min), 3 feb 07:00 (6,7), 6 feb 08:00 (4,0), 9 feb 08:00 (2,3), 9 feb 19:00 (1,3) y 10 feb 08:00 (2,8). La noche del 4 al 5 feb el apagado llegó a las 00:00, no a las 00:06. | No imputar. En la UI son "sin datos", nunca 0, y no se unen con líneas. |
| Unicidad | **97,13** | `100 × instantes únicos / lecturas totales` + hash SHA-256 por archivo | 4 archivos idénticos. 69.128 lecturas → 67.141 instantes (1.987 repetidas por solape). | Deduplicar por timestamp. |
| Consistencia | **100** | `100 × (archivos con esquema y métrica esperados) × (lecturas en GMT-0500) × (timestamps en rejilla de 10 s) × (instantes solapados sin conflicto)`, cada factor como tasa 0-1 | Todo igual en los 201 archivos; 1.963 instantes repetidos y 0 con valores distintos. | Ninguna. |
| Validez | **100** | `100 × lecturas válidas / únicas`; válida = numérica, ≥ 0, fecha entre 1 feb y 11 feb 15:00, y sin saltos > 50 % del nivel mediano (09:00-23:59) en 10 s | Ninguna inválida. Salto máximo 195.324 (~5 % del nivel). **Sospechosos aparte:** 6 ceros, todos al borde de la rampa (06:11:20 en 3, 4, 5 y 6 feb; 00:06:30 en 6 y 10 feb). | Se conservan (son coherentes con la rampa de arranque y apagado) y el análisis empieza a las 09:00. Un atípico no es inválido: puede ser el incidente. |

La lista completa de huecos está en `quality.json → gaps` (10 nocturnos + 7 inesperados). Las horas de inicio y fin son las de la última lectura antes del hueco y la primera después.

**Limpieza:** se deduplica, se pasa a formato largo y se toma la **mediana por minuto**. Los minutos sin lecturas no existen en `series.json` (no se rellenan). Para no unir puntos a través de un hueco, el front debe cortar la línea cuando entre dos puntos hay más de 1 minuto.

## 3. Valor esperado e índice de disponibilidad

Para cada día `d` y cada minuto `m` desde las 09:00:

```
otros(m)     = mediana de v(d', m) para todos los días d' ≠ d
nivel(d)     = mediana sobre m ≥ 09:00 de v(d, m) / otros(m)
esperado(d,m)= otros(m) × nivel(d)
banda        = esperado × (1 + q01), esperado × (1 + q99), con q = cuantiles del residuo relativo v/esperado − 1 (q01 = −15,0 %, q99 = +16,4 %)
índice       = 100 × real / esperado            (definición NUESTRA)
```

- **Por qué los otros días y no un promedio:** un día no debe compararse consigo mismo. La mediana además resiste a que otro día tenga un incidente.
- **Por qué el nivel:** domingos y lunes son más bajos (nivel 0,77-0,90) y de martes a sábado más altos (0,98-1,11). Sin el nivel, un domingo normal parecería un incidente.
- **Por qué desde las 09:00:** antes está la rampa de arranque y un pequeño desfase de minutos cambia mucho el ratio. Antes de las 09:00, `expected`, `lower` y `upper` son `null`.
- En `days.json`, `availabilityIdx = 100 × Σ real / Σ esperado` entre 09:00 y 23:59. `avg`, `max` y `min` usan la misma franja. El mínimo siempre cae a las 09:00 porque la serie sigue subiendo a esa hora (lo pide el contrato; conviene no destacarlo).
- `coveragePct = 100 × lecturas presentes / lecturas de la ventana nominal completa` (06:11:20 → 00:06:30). Por eso el 11 feb da 49,2 %: termina a las 15:00. El 8 feb da 94,5 % por su hueco.

## 4. Incidentes

Regla, decidida antes de ver los resultados:
1. Desde las 09:00, minutos con índice < 85 %.
2. Se unen tramos separados por cortes de hasta 5 min.
3. Se exigen ≥ 3 min (de inicio a fin).
4. `deficitPct = 100 × Σ(esperado − real) / Σ esperado` sobre los minutos del incidente.
5. **Severidad:** `alta` si el índice mínimo < 50 % o dura ≥ 30 min; `media` si el mínimo < 70 % o dura ≥ 10 min; `baja` en otro caso.

| Inicio | Fin | Min | Índice mín. | Déficit | Severidad |
|---|---|---|---|---|---|
| 5 feb 10:02 | 10:05 | 4 | 0,773 | 22,0 % | baja |
| 5 feb 21:09 | 21:14 | 6 | 0,672 | 25,1 % | media |
| 8 feb 18:32 | 18:39 | 8 | 0,549 | 33,4 % | media |
| 10 feb 15:25 | 16:39 | 75 | 0,289 | 60,4 % | alta |

Coinciden exactamente con la exploración previa. Nota: el incidente del 8 feb termina 20 min antes del hueco de datos de 19:00. Son dos cosas distintas y no se debe suponer una causa común.

**Contraste con DBSCAN (P12).** Variables: índice y su cambio minuto a minuto (0 si el minuto anterior no existe), escaladas con `StandardScaler`.
- `minSamples = 4` (regla práctica 2 × dimensiones).
- `eps = 0,181`, tomado del codo de la curva de k-distancias (k = 4): es el punto más alejado de la diagonal con los ejes normalizados.
- El ruido son las anomalías: 2,95 % de los minutos.

Resultado:
- **En qué coincide:** los 4 incidentes tienen minutos marcados como ruido (88 de sus 93 minutos).
- **En qué difiere:** DBSCAN marca además 186 minutos fuera de incidentes, 80 por debajo y 106 por encima de lo esperado. Son cambios bruscos del índice, por ejemplo el 9 feb hacia las 20:40, que tiene los mayores saltos de 10 s del periodo, o picos sobre lo esperado. La regla no los toma porque solo busca caídas sostenidas.

Conclusión: la regla es más específica y DBSCAN es más sensible. Se usa la regla y DBSCAN sirve de validación.

## 5. Pronóstico del 11 feb (15:05 a 23:55, cada 5 min)

**Validación temporal (sin fuga).**
- Para cada día D del 4 al 10 feb se entrena SOLO con los días anteriores a D. Del propio D solo se usa lo ocurrido hasta las 15:00, para estimar su nivel.
- Se evalúan los puntos de 15:05 a 23:55 cada 5 min.
- Nunca se particiona al azar: mezclaría minutos futuros en el entrenamiento.

**Limpieza de los días de entrenamiento.**
- Los minutos de incidente **y sus bordes** se reemplazan por su esperado, para no copiar una caída al futuro.
- El borde son los minutos contiguos con índice < 95 %, hasta recuperar ese nivel o llegar a un hueco. Rangos limpiados: 5 feb 10:01-10:06 y 21:08-21:15, 8 feb 18:29-19:00 y 10 feb 15:24-16:42.
- Por qué hace falta: la regla de incidentes corta en 85 %. El 10 feb a las 16:40 el índice era 0,851, así que ese minuto no se limpiaba y el modelo "ayer" lo copiaba como una caída falsa el 11 feb a las 16:40 (5,10 M en vez de 6,00 M). La definición de incidente no cambió. `check_data.py` ahora falla si aparece un pico aislado.
- El hueco del 8 feb se interpola linealmente. Esto se hace solo aquí y en K-Means; la serie mostrada nunca se interpola.

Candidatos (`nivel` = mediana entre 09:00 y 15:00 de real / referencia):
- **Igual que ayer:** el valor de ayer en ese minuto.
- **Ayer ajustado por nivel:** ayer × nivel de hoy respecto a ayer.
- **Perfil mediano por nivel:** mediana de los días anteriores × nivel de hoy respecto a esa mediana.
- **Ridge polinomial (P5 + P6):** forma del día normalizada por su media de 09:00 a 15:00, con un polinomio de grado 6 de la hora, estandarizado, y Ridge con α = 1. Luego se multiplica por la media de hoy de 09:00 a 15:00.
- **Random Forest de regresión (P10 extendido de clasificación a regresión):** usa la hora, el valor normalizado de ayer y el perfil normalizado; 200 árboles, `min_samples_leaf=5`. Se reescala igual que Ridge.

| Candidato | MAPE | MAPE sin 10 feb | MAE | RMSE |
|---|---|---|---|---|
| Igual que ayer | 11,19 % | 8,17 % | 406.134 | 621.939 |
| **Ayer ajustado por nivel** | **6,97 %** | **3,82 %** | **211.546** | **506.485** |
| Perfil mediano por nivel | 7,33 % | 4,40 % | 227.503 | 547.447 |
| Ridge polinomial | 7,79 % | 4,72 % | 240.244 | 532.998 |
| Random Forest | 7,78 % | 4,73 % | 251.127 | 550.451 |

(MAPE agrupando todos los puntos de los 7 días; el detalle por día está en `models.json → forecast.folds`.)

**Elección:**
- Se compara sin el 10 feb, porque su incidente es un error que ningún modelo puede anticipar.
- Diferencias menores a 0,5 puntos se consideran empate. Entre los empatados se elige el más simple (orden: ayer < ayer por nivel < perfil < Ridge < RF).
- Gana **"Ayer ajustado por nivel"**, sin empate: le saca 0,58 puntos al segundo. Es el mejor en las cuatro métricas agregadas, así que los modelos complejos no aportan. No gana todos los días: el 9 feb el perfil mediano fue mejor (3,80 % frente a 7,00 %).
- **Banda:** cuantiles 5 % y 95 % del error relativo de ese modelo en la validación (de −12,2 % a +7,0 %). Incluye el 10 feb, así que la banda es más ancha hacia abajo.

**Diferencias con la exploración previa** (ayer 8,6 / 4,7 / 4,8 / 7,6 / 4,7 sin el 10 feb):
- Aquí ayer por nivel da 3,82 y perfil 4,40, mejor que antes, porque los días de entrenamiento se limpian de incidentes.
- Ridge da 4,72 en vez de 7,6, porque modela la forma normalizada por el nivel de la mañana y no el valor absoluto.
- RF da 4,73, casi igual que antes (4,7); con estas variables no mejora a los simples.

El orden general se mantiene: "igual que ayer" es claramente peor, y los métodos ajustados por nivel le ganan a RF.

**Limitación:** el "esperado" usado para marcar incidentes se calcula con todos los días, incluidos días posteriores al evaluado. Solo afecta a qué minutos se limpian en el entrenamiento, no a las variables del día evaluado. Aun así es una fuga leve, que declaramos.

## 6. K-Means de días (P11, exploratorio)

- **Datos:** días completos del 1 al 10 feb. Cada día se describe con su nivel medio por hora de 09 a 23 (15 variables). Los incidentes y sus bordes se reemplazan por el esperado y solo se interpola el hueco del 8 feb.
- **Método:** `StandardScaler`, K-Means con `n_init=10` y `random_state=42`, probando k = 2, 3 y 4.

| k | Silueta |
|---|---|
| **2** | **0,616** |
| 3 | 0,465 |
| 4 | 0,385 |

**k = 2:**
- **"Nivel bajo":** 1, 2, 8 y 9 feb, es decir los domingos y los lunes.
- **"Nivel alto":** del 3 al 7 feb y el 10 feb, es decir de martes a sábado.

Coincide con la exploración previa (0,62). Con 10 días es una exploración, no una conclusión estadística. Los clusters se ordenan por nivel medio (0 = bajo) y `profiles` trae la media por hora de cada cluster en unidades originales. El 11 feb queda con `cluster: null` porque está incompleto.

## 7. Técnicas y prácticas del curso ISIS-2611

| Técnica | Práctica | Dónde |
|---|---|---|
| Calidad en 4 dimensiones | P1, P2 | `measure_quality`, `quality.json` |
| Regresión polinomial | P5 | candidato Ridge polinomial (grado 6) |
| Ridge | P6 | mismo candidato (α = 1) |
| Random Forest (visto en clasificación, aquí en regresión) | P10 | candidato RF |
| K-Means + silueta | P11 | `cluster_days` |
| DBSCAN + k-distancias | P12 | `dbscan_check` |

## 8. Supuestos y limitaciones

- La métrica es sintética y su unidad no está documentada. No se afirma que sean tiendas únicas.
- No hay dimensiones de tienda, ciudad ni país, ni eventos. Los incidentes son caídas de la serie agregada, sin causa conocida.
- "Esperado" e "índice de disponibilidad" son definiciones nuestras.
- **El índice no detecta un día completo bajo.** El esperado se multiplica por el nivel del propio día, así que el índice diario tiende a 100 %: el lunes 2 feb tuvo el promedio más bajo (3,10 M) y aun así su índice es 99,3 %. Sirve para caídas dentro del día; para comparar días se usa el promedio.
- Hay 10 días de historia: la validación tiene solo 7 pliegues y K-Means es exploratorio.
- El 11 feb está incompleto (hasta 15:00). Su esperado y su índice usan el nivel estimado de 09:00 a 15:00.
