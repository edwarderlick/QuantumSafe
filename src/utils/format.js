/** Shared display helpers: 4-decimal balances and shortened addresses. */

export function formatBalance(value, symbol = '') {
  let n = 0;
  if (value == null || value === '') n = 0;
  else if (typeof value === 'number') n = Number.isFinite(value) ? value : 0;
  else {
    const parsed = parseFloat(String(value).replace(/,/g, '').split(' ')[0]);
    n = Number.isFinite(parsed) ? parsed : 0;
  }
  const amount = n.toFixed(4);
  const ticker = symbol ? ` ${symbol}` : '';
  return `${amount}${ticker}`;
}

export function parseBalanceNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value == null || value === '') return 0;
  const parsed = parseFloat(String(value).replace(/,/g, '').split(' ')[0]);
  return Number.isFinite(parsed) ? parsed : 0;
}
