/** Estimate CREATE2 deployment instead of capping larger v2 accounts at v1 gas. */
export async function preflightAccountDeployment(client, request) {
  const estimate = await client.estimateContractGas(request);
  if (typeof estimate !== 'bigint' || estimate <= 0n) {
    throw new Error('Could not estimate account creation gas. Nothing was submitted; please try again.');
  }
  // Round up a 25% margin; unused gas is not charged.
  const gas = estimate + (estimate + 3n) / 4n;
  await client.simulateContract({ ...request, gas });
  return gas;
}
