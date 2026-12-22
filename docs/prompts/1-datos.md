Lee CLAUDE.md. Eres el agente DATOS. Solo tocas tus rutas. Límite: 35 minutos. Entrega primero 1-3 (series, incidents, days, quality), porque los otros agentes los necesitan.
Usa un venv en .venv con pandas, numpy y scikit-learn. Script principal: scripts/build_data.py, legible, funciones cortas y comentarios del porqué, random_state=42.

1. CALIDAD Y LIMPIEZA (4 dimensiones de P1/P2). Mide ANTES de limpiar y registra hallazgo, acción y puntaje con fórmula explícita:
   - Completitud: nulos y lecturas presentes / esperadas cada 10 s en la ventana operativa de cada día. Separa hueco nocturno (sistemático) de inesperado (8 feb 19:00). Acción: no imputar.
   - Unicidad: archivos idénticos (hash) y timestamps repetidos por solape entre archivos. Acción: deduplicar.
   - Consistencia: mismo esquema, métrica, zona horaria y paso de 10 s; mismo timestamp con igual valor entre archivos.
   - Validez: numérico, no negativo, fecha en rango, saltos imposibles. Los 0 en el arranque (~06:11) y el corte (~00:06) son sospechosos: repórtalos aparte, no los borres en silencio. Un valor atípico NO es inválido: puede ser el incidente.
   Luego une, pasa a formato largo y remuestrea a mediana por minuto sin rellenar huecos.
2. VALOR ESPERADO: para cada día y minuto, mediana de los OTROS días en ese minuto por el nivel del día (mediana de real/mediana de los otros). Banda con cuantiles robustos del residuo relativo.
3. INCIDENTES: desde las 09:00 (antes, la rampa hace inestable el ratio), ratio < 0.85 por al menos 3 minutos, uniendo cortes de hasta 5. deficitPct = suma(esperado-real)/suma(esperado). Severidad con regla simple y documentada.
   Contraste con DBSCAN (P12) sobre ratio y cambio del ratio, escalados, con k-distancias para eps: el ruido son las anomalías. Reporta en qué coincide con la regla y en qué no.
4. PRONÓSTICO del 11 feb 15:01-23:59 cada 5 min. Validación temporal por días (4-10 feb): entrena SOLO con días anteriores y usa las horas del día evaluado hasta las 15:00. Nunca particiones al azar: sería fuga de datos. Candidatos: "igual que ayer", "ayer ajustado por nivel", "perfil mediano por nivel", Ridge polinomial (P5+P6) y Random Forest de regresión (P10 extendido). MAPE, MAE y RMSE, con y sin el 10 feb. Si el simple empata con el complejo, elige el SIMPLE y explícalo. Banda con errores de la validación.
5. K-MEANS (P11) sobre días completos (1-10 feb), con el nivel por hora de 09 a 23, minutos de incidente reemplazados por el esperado e interpolando solo el hueco del 8 feb. Compara k=2..4 con silueta. Exploratorio: 10 días.
6. Escribe los 6 JSON del contrato (compactos, sin NaN) y scripts/check_data.py con asserts: conteos de CLAUDE.md, esquema, orden, sin duplicados, rangos.
7. docs/datos.md: método, fórmulas, supuestos, limitaciones, resultados y a qué práctica corresponde cada técnica.

REFERENCIA de una exploración previa. Si difieres, explica por qué; NO ajustes para que cuadre:
- Incidentes (min ratio): 5 feb 10:02-10:05 (0.77), 5 feb 21:09-21:14 (0.67), 8 feb 18:32-18:39 (0.55), 10 feb 15:25-16:39 (0.29).
- MAPE sin el 10 feb: ayer 8.6 %, ayer por nivel 4.7 %, perfil por nivel 4.8 %, Ridge polinomial 7.6 %, Random Forest 4.7 %. Con el 10 feb: 11.5, 7.6, 7.7, 10.2 y 7.5.
- K-Means k=2: silueta 0.62; domingos y lunes (nivel bajo) frente a martes-sábado (nivel alto).
Al terminar dame: tabla de calidad, incidentes, MAPE por candidato, silueta y lo que contradiga CLAUDE.md.
