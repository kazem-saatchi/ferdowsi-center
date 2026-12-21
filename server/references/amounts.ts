// How a reference's total is worked out from the generate forms. Shared by
// the rebuilds and by reading the current form values back out of the
// references, so the two cannot drift apart.

/** A store's or office's monthly total: area × per-metre amount + constant,
 *  plus the saving percent, rounded to 100,000 rials. */
export function monthlyTotal(
  area: number,
  metricAmount: number,
  constantAmount: number,
  savingPercent: number
): number {
  return (
    Math.round(
      ((area * metricAmount + constantAmount) * (1 + savingPercent / 100)) /
        100000
    ) * 100000
  );
}

/** A store's or office's مالکانه total: area × per-metre amount, rounded
 *  down to 100,000 rials. */
export function annualTotal(area: number, metricAmount: number): number {
  return Math.floor((area * metricAmount) / 100000) * 100000;
}
