import { forwardRef, type CSSProperties } from "react";
import { TYPE_COLORS, type CardView } from "@/game/describe";

export const Card = forwardRef<
  HTMLButtonElement,
  {
    card: CardView;
    disabled?: boolean;
    selected?: boolean;
    onClick?: () => void;
    footer?: React.ReactNode;
    style?: CSSProperties;
    hotkey?: number;
    className?: string;
  }
>(function Card({ card, disabled, selected, onClick, footer, style, hotkey, className }, ref) {
  // longest word in the name: lets CSS shrink the title so no word ever has to break
  const longest = Math.max(...card.name.split(/\s+/).map((w) => w.replace("+", "").length + (w.endsWith("+") ? 0.5 : 0)));
  return (
    <button
      ref={ref}
      type="button"
      className={`card card-${card.type} ${disabled ? "card-off" : ""} ${selected ? "card-sel" : ""} ${card.ready && !disabled ? "card-ready" : ""} rarity-${card.rarity} ${className ?? ""}`}
      style={{ ...style, ["--type" as string]: TYPE_COLORS[card.type], ["--L" as string]: longest }}
      onClick={onClick}
    >
      <div className="card-cost">{card.unplayable ? "–" : card.cost}</div>
      <div className="card-name">{card.name}</div>
      <div className="card-type">{card.typeLabel}</div>
      <div className={`card-text ${card.boosted ? "boosted" : ""}`}>{card.text}</div>
      {card.lethal && !disabled && <div className="card-lethal">LETHAL</div>}
      {card.keywords.length > 0 && (
        <div className="card-tips" role="tooltip">
          {card.keywords.map((k) => (
            <div key={k.term}>
              <b>{k.term}</b> {k.text}
            </div>
          ))}
        </div>
      )}
      {footer && <div className="card-foot">{footer}</div>}
      {hotkey !== undefined && <div className="card-key">{hotkey}</div>}
    </button>
  );
});
