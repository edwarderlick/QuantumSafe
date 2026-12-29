/**
 * Short token-amount display. Truncates the decimal string; never rounds.
 * Non-zero values that collapse to 0 at the display cap render as "<0.000001"
 * (or the cap's first unit). Transaction and Max amounts stay exact elsewhere.
 */
export function formatCompactTokenAmount(value, dec) {
  const cap = Math.min(6, Number(dec) > 0 && Number.isFinite(Number(dec)) ? Number(dec) : 6);
  const input = String(value ?? '').trim();
  if (!input) return '0';
  const parsed = parseDecimalString(input);
  if (!parsed) return input;
  const { neg, intPart, frac } = parsed;
  if (intPart === '0' && !/[1-9]/.test(frac)) return '0';
  const kept = frac.slice(0, cap);
  if (intPart === '0' && !/[1-9]/.test(kept)) {
    return `${neg ? '-' : ''}<0.${'0'.repeat(Math.max(0, cap - 1))}1`;
  }
  const trimmed = kept.replace(/0+$/, '');
  return `${neg ? '-' : ''}${trimmed ? `${intPart}.${trimmed}` : intPart}`;
}

function parseDecimalString(raw) {
  let s = String(raw).trim();
  let neg = false;
  if (s.startsWith('-')) {
    neg = true;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  if (/^\d+(\.\d+)?$/.test(s)) {
    const [i, f = ''] = s.split('.');
    return { neg, intPart: i.replace(/^0+(?=\d)/, '') || '0', frac: f };
  }
  const sci = /^(\d+)(?:\.(\d+))?e([+-]?\d+)$/i.exec(s);
  if (sci) return digitsToDecimal(neg, sci[1], sci[2] || '', Number(sci[3]));
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  if (n === 0) return { neg: false, intPart: '0', frac: '' };
  const exp = n.toExponential();
  const m = /^([+-])?(\d+)(?:\.(\d+))?e([+-]?\d+)$/i.exec(exp);
  if (!m) return null;
  return digitsToDecimal(m[1] === '-', m[2], m[3] || '', Number(m[4]));
}

function digitsToDecimal(neg, whole, frac, exp) {
  if (!Number.isFinite(exp)) return null;
  const digits = whole + frac;
  const point = whole.length + exp;
  if (point <= 0) return { neg, intPart: '0', frac: `${'0'.repeat(-point)}${digits}` };
  if (point >= digits.length) {
    return { neg, intPart: `${digits}${'0'.repeat(point - digits.length)}`.replace(/^0+(?=\d)/, '') || '0', frac: '' };
  }
  return {
    neg,
    intPart: digits.slice(0, point).replace(/^0+(?=\d)/, '') || '0',
    frac: digits.slice(point),
  };
}
