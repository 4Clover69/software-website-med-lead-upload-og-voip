/** Normaliserer et telefonnummer til E.164. Numre på 8 cifre antages at være danske (+45). */
export function normalizePhone(raw: unknown): string | null {
  if (raw == null) return null;
  let s = String(raw).trim().replace(/[\s\-().\/]/g, '');
  if (!s) return null;
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (s.startsWith('+')) {
    const d = s.slice(1);
    return /^\d{8,15}$/.test(d) ? '+' + d : null;
  }
  if (!/^\d+$/.test(s)) return null;
  if (s.length === 8) return '+45' + s;
  if (s.length === 10 && s.startsWith('45')) return '+' + s;
  return null;
}

export function formatPhone(e164: string): string {
  if (e164.startsWith('+45') && e164.length === 11) {
    const d = e164.slice(3);
    return `+45 ${d.slice(0, 2)} ${d.slice(2, 4)} ${d.slice(4, 6)} ${d.slice(6, 8)}`;
  }
  return e164;
}
