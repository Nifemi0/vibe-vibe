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
  return (
    <button
      ref={ref}
      type="button"
      className={`card card-${card.type} ${disabled ? "card-off" : ""} ${selected ? "card-sel" : ""} rarity-${card.rarity} ${className ?? ""}`}
      style={{ ...style, ["--type" as string]: TYPE_COLORS[card.type] }}
      onClick={onClick}
    >
      <div className="card-cost">{card.unplayable ? "–" : card.cost}</div>
      <div className="card-name">{card.name}</div>
      <div className="card-type">{card.type}</div>
      <div className="card-text">{card.text}</div>
      {footer && <div className="card-foot">{footer}</div>}
      {hotkey !== undefined && <div className="card-key">{hotkey}</div>}
    </button>
  );
});
