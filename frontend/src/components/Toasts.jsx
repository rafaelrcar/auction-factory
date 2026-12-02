import { IconAlert, IconCheck, IconInfo } from "./Icons.jsx";

const ICONS = {
  success: <IconCheck size={16} />,
  error: <IconAlert size={16} />,
  info: <IconInfo size={16} />,
};

/** Notificações temporárias no canto da tela. */
export default function Toasts({ items, onDismiss }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`} onClick={() => onDismiss(t.id)}>
          <span className="toast-icon">{ICONS[t.kind] ?? ICONS.info}</span>
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}
