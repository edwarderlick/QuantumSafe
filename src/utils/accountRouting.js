/** Account EntryPoints are immutable: retired accounts must use their rescue route. */
export function accountUsesEntryPoint(actual, expected) {
  const valid = (value) => /^0x[0-9a-f]{40}$/i.test(value || '') && !/^0x0{40}$/i.test(value);
  return valid(actual) && valid(expected) && actual.toLowerCase() === expected.toLowerCase();
}

export async function assertAccountRoute(readEntryPoint, expected) {
  const actual = await readEntryPoint();
  if (!actual) {
    const error = new Error('Could not verify this account’s EntryPoint. Refresh and try again before signing.');
    error.code = 'ACCOUNT_ROUTE_UNAVAILABLE';
    throw error;
  }
  if (!accountUsesEntryPoint(actual, expected)) {
    const error = new Error('This account belongs to a previous wallet deployment. Use Move all funds to move its balance to your new account before sending.');
    error.code = 'ACCOUNT_ENTRYPOINT_MISMATCH';
    throw error;
  }
}
