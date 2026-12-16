import type { EntityType } from "@/types/entities";

import { CATEGORY_STYLE, FAMILY_STYLE, strokeDash } from "../model/style";
import type { EdgeFamily } from "../model/types";
import { shapePath } from "../render/export";

/* Glifi della legenda: stessa forma e colore dei nodi sulla mappa,
 * così categoria e tipo di legame si riconoscono anche senza colore. */

export function CategoryGlyph({
  type,
  size = 14,
  color,
  className,
}: {
  type: EntityType;
  size?: number;
  color?: string;
  className?: string;
}) {
  const style = CATEGORY_STYLE[type];
  const stroke = color ?? style.color;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden
      className={className}
      style={{ flexShrink: 0 }}
    >
      {style.shape === "orbit" ? (
        <>
          <circle cx="8" cy="8" r="4.2" fill={stroke} fillOpacity={0.25} stroke={stroke} strokeWidth="1.4" />
          <ellipse
            cx="8"
            cy="8"
            rx="7.2"
            ry="2.6"
            fill="none"
            stroke={stroke}
            strokeWidth="1"
            transform="rotate(-20 8 8)"
          />
        </>
      ) : (
        <path
          d={shapePath(style.shape, 8, 8, 5.2)}
          fill={stroke}
          fillOpacity={0.22}
          stroke={stroke}
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

export function FamilyStroke({
  family,
  width = 26,
  className,
}: {
  family: EdgeFamily;
  width?: number;
  className?: string;
}) {
  const style = FAMILY_STYLE[family];
  const dash = strokeDash(style.stroke, 1.6);
  return (
    <svg
      width={width}
      height="10"
      viewBox={`0 0 ${width} 10`}
      aria-hidden
      className={className}
      style={{ flexShrink: 0 }}
    >
      <line
        x1="1"
        y1="5"
        x2={width - 1}
        y2="5"
        stroke={style.color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeDasharray={dash.length ? dash.join(" ") : undefined}
      />
    </svg>
  );
}
