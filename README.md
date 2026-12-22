# Tiendas visibles: dashboard con chat sobre los datos

Dashboard histórico y chatbot sobre una métrica sintética de monitoreo de Rappi (`synthetic_monitoring_visible_stores`), del 1 al 11 de febrero de 2026. Prueba técnica.

**Sitio:** https://ai-powered-dashboard-eight.vercel.app

- **Operaciones:** serie real frente a esperada, incidentes y acercamiento a cada uno.
- **Gerencia:** resumen en frases, comparación por día y pronóstico del resto del 11 feb.
- **Ingeniería:** calidad de datos, huecos, comparación de modelos, DBSCAN y K-Means.
- **Chat:** preguntas en español. Las cifras siempre salen de funciones sobre los datos, nunca de un modelo de lenguaje.

## Arquitectura

```mermaid
flowchart LR
  CSV["201 CSV<br/>data/raw (no se publica)"] --> PY["scripts/build_data.py<br/>calidad, incidentes, modelos"]
  PY --> JSON["public/data/*.json"]
  JSON --> UI["Dashboard<br/>Next.js + Recharts"]
  JSON --> TOOLS["11 funciones de cálculo"]
  UI -- pregunta + filtro --> API["POST /api/chat"]
  API --> TFIDF["Motor local<br/>reglas + TF-IDF"]
  TFIDF -- confianza suficiente --> TOOLS
  TFIDF -. "confianza baja y hay key" .-> LLM["LLM en Groq<br/>solo elige la función"]
  LLM -.-> TOOLS
  TOOLS -- respuesta con cifras --> UI
```

No hay base de datos: los datos son históricos y caben en 6 archivos JSON.

## Cómo correrlo

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # pruebas del chat
npm run build
```

`GROQ_API_KEY` es opcional (ver `.env.example`). Sin ella el chat funciona con el motor local y, si no entiende, lo dice.

Regenerar los datos requiere los CSV originales en `data/raw/`, que no están en el repo:

```bash
python3 -m venv .venv
.venv/bin/pip install numpy pandas scikit-learn
.venv/bin/python scripts/build_data.py
.venv/bin/python scripts/check_data.py
```

## Resultados

| Tema | Resultado |
|---|---|
| Calidad (0 a 100) | completitud 99,18; unicidad 97,13; consistencia 100; validez 100 |
| Incidentes | 4. El mayor: 10 feb, 15:25 a 16:39 (75 min), con caída máxima de 71,1 % |
| Pronóstico | "Ayer ajustado por nivel": MAPE 6,97 %, y 3,82 % sin el 10 feb |
| Grupos de días | k = 2, silueta 0,616: domingos y lunes frente a martes a sábado |

## Decisiones

- **Índice de disponibilidad = real ÷ esperado × 100.** Es una definición nuestra. Lo esperado es la mediana de los otros días en ese minuto, ajustada al nivel del día.
- **Los huecos son "sin datos", no cero.** No se rellenan ni se unen con líneas.
- **Regla simple para incidentes:** índice menor que 85 % durante 3 minutos o más, contrastada con DBSCAN.
- **El modelo de pronóstico más simple ganó.** Se comparó con otros cuatro, siempre entrenando solo con días anteriores.
- **El LLM es un respaldo opcional.** Solo elige qué función ejecutar, así que no puede inventar una cifra.

Fórmulas y detalles en [docs/datos.md](docs/datos.md).

## Limitaciones

- Es una sola serie agregada: no hay tienda, ciudad, país ni causa de los incidentes. La unidad no está documentada.
- El índice diario tiende a 100 %, porque lo esperado se ajusta al nivel de cada día. Detecta caídas dentro del día, no un día completo bajo.
- Son 10 días completos: el pronóstico se validó con 7 días y los grupos son exploratorios.
- Con 80 preguntas nuevas, el chat acertó 59 (74 %) en la primera pasada. Tras corregir, esas preguntas pasan como regresión, lo que no mide preguntas nuevas.

## Cómo se usó la IA

- Se construyó con Claude Code: tres agentes en paralelo (datos, dashboard y chat) con un contrato común en `CLAUDE.md`, y una integración final. Los prompts están en `docs/prompts/`.
- La revisión humana de la web encontró errores que las pruebas no vieron, como un pico falso en el pronóstico y un resumen que minimizaba el incidente grave. Se corrigieron en su origen.
- En el producto, la IA generativa solo interviene si el motor local no entiende la pregunta y hay una key configurada.
