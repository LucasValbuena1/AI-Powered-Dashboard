"use client";

export type ChatPanelProps = {
  context: { from: string; to: string; tab: string };
  onRange?: (r: { from: string; to: string }) => void;
};

// Placeholder: el agente CHAT lo reemplaza.
export default function ChatPanel({ context }: ChatPanelProps) {
  return (
    <aside className="rounded border p-4 text-sm text-zinc-500">
      Chat (próximamente) · {context.tab} · {context.from} → {context.to}
    </aside>
  );
}
