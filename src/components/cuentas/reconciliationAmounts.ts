export const toCents = (value: number) => Math.round(value * 100);
export const decimal = (value: number) => (value / 100).toFixed(2);

export function parseAmount(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (!/^-?\d{1,12}(?:\.\d{1,2})?$/.test(normalized)) return null;
  return toCents(Number(normalized));
}

export function money(cents: number, currency: string) {
  return (
    currency +
    ' ' +
    (cents / 100).toLocaleString('es-PE', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}
