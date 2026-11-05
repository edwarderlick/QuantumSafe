/**
 * QuantumSafe Deployed Contract Addresses on QMS Testnet (Chain ID: 19480)
 */

export const QMS_CHAIN_ID = 19480;
export const QMS_RPC_URL = 'https://rpc.testnet.qms.finance';
export const QMS_EXPLORER_URL = 'https://testnet.qmsscan.io';

export const CONTRACT_ADDRESSES = {
  entryPoint: '0x238fcCE01e9dC3279C0b0868fCfb2cA3e1Ed2152',
  ecdsaValidator: '0x932Dc77d98010cef34eAA1d3C2A222047E6A1E65',
  hashBasedValidator: '0x454ad7dc725C645A6F1b78059B5335b6Fe5c42Ba',
  basicPaymaster: '0xE97408a04D91cc9502D79577b6113c384f9AE606',
  accountFactory: '0x95c9666200751695fDa00db6D41e22565464244C',
  sampleAccount: '0xa6193974f191899c5a8b8996129d868b953a518e',
};

export function getExplorerTxUrl(txHash) {
  if (!txHash) return QMS_EXPLORER_URL;
  return `${QMS_EXPLORER_URL}/tx/${txHash}`;
}

export function getExplorerAddressUrl(address) {
  if (!address) return QMS_EXPLORER_URL;
  return `${QMS_EXPLORER_URL}/address/${address}`;
}

