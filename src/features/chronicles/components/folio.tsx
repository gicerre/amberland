const ROMAN: [number, string][] = [
  [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"],
  [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
];

function toRoman(value: number): string {
  let rest = value;
  let roman = "";
  for (const [amount, sign] of ROMAN) {
    while (rest >= amount) {
      roman += sign;
      rest -= amount;
    }
  }
  return roman;
}

/** Il numero in fondo al foglio, contato fra quelli che il lettore vede. */
export function Folio({ number, total }: { number: number; total: number }) {
  return (
    <p className="tome-folio">
      <span className="sr-only">
        Pagina {number} di {total}
      </span>
      <span aria-hidden>{toRoman(number)}</span>
    </p>
  );
}
