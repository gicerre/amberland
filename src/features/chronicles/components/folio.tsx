/**
 * Il numero in fondo al foglio, contato fra quelli che il lettore vede. In
 * cifre, come nell'indice: i due numeri si devono ritrovare.
 */
export function Folio({ number, total }: { number: number; total: number }) {
  return (
    <p className="tome-folio">
      <span className="sr-only">
        Pagina {number} di {total}
      </span>
      <span aria-hidden>{number}</span>
    </p>
  );
}
