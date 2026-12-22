# Guía para defender el proyecto

## En 30 segundos

Tomé 201 CSV de una métrica de monitoreo, medí su calidad y los convertí en un dashboard con tres vistas y un chat. El hallazgo principal es una caída de 71,1 % el 10 de febrero, que duró 75 minutos. Los datos muestran cuándo y cuánto, pero no por qué.

## Cada pieza en 3 frases

### Calidad de datos
1. Medí cuatro dimensiones antes de limpiar: completitud 99,18, unicidad 97,13, consistencia 100 y validez 100.
2. Había 4 archivos duplicados y 1.987 lecturas repetidas, todas con el mismo valor, así que borré repetidos sin tener que elegir.
3. Los huecos se muestran como "sin datos", porque no saber no es lo mismo que cero.

**Alternativa:** rellenar los huecos. Se descartó porque inventaría datos justo donde podría haber un problema.

### Valor esperado e índice
1. Para cada minuto tomo la mediana de los otros días a esa hora y la ajusto al nivel del día.
2. El índice es real ÷ esperado × 100, una definición mía y no una métrica oficial.
3. **Su límite:** como lo esperado se ajusta a cada día, el índice diario tiende a 100 % y no detecta un día completo bajo.

**Alternativa:** un promedio fijo por hora. Se descartó porque un domingo normal parecería un incidente.

### Incidentes
1. Hay incidente si el índice baja de 85 % durante 3 minutos o más, desde las 09:00.
2. Salieron 4: uno de severidad alta, dos de media y uno de baja.
3. DBSCAN, que no conoce la regla, marcó minutos raros en los 4.

**Alternativa:** usar solo DBSCAN. Se descartó porque también marca 186 minutos fuera de los incidentes y es más difícil de explicar a operaciones.

### Pronóstico
1. Tomo el día de ayer y lo ajusto al nivel que lleva hoy hasta las 15:00.
2. Lo comparé con otros cuatro modelos en 7 días, entrenando solo con días anteriores, y ganó con un MAPE de 3,82 % sin el 10 de febrero (6,97 % con él).
3. Antes de copiar ayer, reemplazo el incidente y sus bordes por lo esperado, para no pronosticar una caída que ya pasó.

**Alternativa:** Random Forest o Ridge. Dieron 4,73 % y 4,72 %, es decir, más complejidad y más error.

### Grupos de días
1. K-Means agrupa los días según su nivel por hora.
2. Con k = 2 separa domingos y lunes de martes a sábado, con silueta 0,616.
3. Son solo 10 días, así que es una pista y no una conclusión.

**Alternativa:** k = 3 o 4. Se descartaron porque su silueta es menor (0,465 y 0,385).

### Chat
1. El motor local compara la pregunta con frases de ejemplo usando TF-IDF y elige una de 11 funciones.
2. La función calcula la cifra con los mismos datos del dashboard.
3. Si no entiende y hay una key, un LLM elige la función; si tampoco sirve, el chat dice que no entendió.

**Alternativa:** pasarle los datos a un LLM y que responda. Se descartó porque puede inventar cifras, cuesta más y deja de funcionar si se cae el proveedor.

### Web
1. Es Next.js con TypeScript y lee archivos JSON ya calculados.
2. Python solo corre en mi equipo; el sitio no lo necesita.
3. No hay base de datos porque los datos no cambian.

**Alternativa:** una API en Python con base de datos. Se descartó porque añade servidores que mantener sin dar nada nuevo a datos históricos.

## 12 preguntas difíciles

**1. ¿Qué causó la caída del 10 de febrero?**
No lo sé, y los datos no lo dicen. Es una sola serie sin eventos ni regiones. Para averiguarlo cruzaría esa ventana con despliegues, alertas y logs.

**2. ¿Seis millones de tiendas visibles? ¿Eso tiene sentido?**
No como tiendas únicas. La unidad no está documentada y la métrica se llama "synthetic". Podría ser una suma de verificaciones, pero es una hipótesis; por eso la llamo "métrica sintética".

**3. Si todo un día estuviera 30 % abajo, ¿tu índice lo vería?**
No. Lo esperado se ajusta al nivel de ese día, así que el índice quedaría cerca de 100 %. Ya se nota el lunes 2: tuvo el promedio más bajo (3,10 M) y un índice de 99,3 %. Ese caso se ve en la comparación por día; con más semanas compararía cada lunes con otros lunes.

**4. ¿Por qué 85 % y 3 minutos?**
Es un criterio, no una verdad estadística. La variación habitual llega a cerca de −15 % (percentil 1), y 3 minutos evita alertar por un salto suelto. Con incidentes confirmados por el equipo ajustaría ambos valores.

**5. ¿Por qué no usaste un modelo más avanzado?**
Porque lo medí y no mejoró. Con 10 días hay poco que aprender. Con meses de datos volvería a comparar.

**6. ¿No haces trampa al quitar el 10 de febrero del error?**
Muestro los dos números: 6,97 % con ese día y 3,82 % sin él. Ningún modelo que solo ve hasta las 15:00 puede anticipar una caída a las 15:25. El modelo elegido gana en ambos casos.

**7. ¿Hay fuga de información en la validación?**
Los modelos solo entrenan con días anteriores. Hay una fuga leve y declarada: lo esperado, que uso para limpiar incidentes, se calcula con todos los días. Además elegí el modelo y calculé la banda con los mismos 7 días, así que el error real podría ser algo mayor.

**8. ¿Qué error hubo y cómo se arregló?**
Lo detectó Claude al revisar la web. El pronóstico tenía una caída falsa a las 16:40. El 10 de febrero a esa hora el índice era 0,851, apenas sobre el umbral de 0,85, así que ese minuto no se limpiaba y se copiaba a hoy. Se extendió la limpieza hasta recuperar 95 % y se agregó un control que falla si vuelve a pasar.

**9. ¿Qué tan bueno es el chat?**
Con 80 preguntas nuevas acertó 59, un 74 %. Después corregí y ahora pasan todas, pero eso ya no mide preguntas nuevas. En la revisión final aún fallaron dos de cinco, que también corregí.

**10. ¿Se puede engañar al chat para que dé una cifra falsa o la key?**
El chat no redacta cifras: solo ejecuta funciones con argumentos validados. Si se usa el LLM, su texto se descarta. La key vive en el servidor y nunca entra en el prompt. Aun así, puede elegir la función equivocada; por eso cada respuesta muestra cómo se calculó.

**11. ¿Cómo lo llevarías a producción con datos en vivo?**
Ingesta continua a una base de series de tiempo, cálculo de lo esperado cada noche y alertas sobre la regla. También agregaría límite de peticiones y autenticación al chat, que hoy no tiene.

**12. ¿Cuánto hizo la IA y cuánto tú?**
La IA escribió la mayor parte del código. Yo definí el enfoque y las prioridades; Claude redactó el contrato de datos y las reglas, y yo los aprobé. El pico falso del pronóstico y el resumen que minimizaba el incidente los detectó Claude al revisar la web, no yo; yo pedí corregirlos. Usé técnicas de mi curso para poder explicar cada una.
