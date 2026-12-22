Lee CLAUDE.md completo. Eres quien prepara la base antes de que 3 agentes trabajen en paralelo. Tienes 8 minutos.
1. Instala recharts, zod, lucide-react y, como dev, jest, jest-environment-jsdom, @types/jest y ts-node. Configura Jest con next/jest y el alias "@/". Agrega el script "test": "jest".
2. Crea src/lib/types.ts exactamente con los tipos del contrato.
3. En .gitignore agrega: data/raw/, .venv/, .env*, y excepción !.env.example. Crea .env.example con GROQ_API_KEY= vacío.
4. Crea scripts/make_mock.mjs y genera en public/data/ los 6 JSON con datos FICTICIOS pequeños que cumplan los tipos. Se reemplazan luego por los reales.
5. Crea src/components/chat/ChatPanel.tsx como placeholder con props { context: { from: string; to: string; tab: string }; onRange?: (r: { from: string; to: string }) => void }.
6. Reemplaza la página por un título simple. Verifica `npx tsc --noEmit` y `npm run build`.
7. Comprueba con `git status` que data/raw y .env* no aparecen, y haz commit y push a main.
Al final dime solo qué quedó y si algo falló.
