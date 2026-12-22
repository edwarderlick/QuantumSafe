import React from 'react';
import { Icon } from './ui';
import { SwapTokenLogo } from './SwapTokenPicker';

export default function TransactionTokenFlow({ tokens = [], direction = false }) {
  const assets = tokens.filter((token) => token?.address && token?.symbol);
  if (!assets.length) return null;
  return <div className="transaction-token-flow" role="group" aria-label={direction ? assets.map((token) => token.symbol).join(' to ') : `Assets: ${assets.map((token) => token.symbol).join(', ')}`}>
    {assets.map((token, index) => <React.Fragment key={`${token.address}:${index}`}>
      {index > 0 && <span className="transaction-token-separator" aria-hidden="true"><Icon name={direction ? 'arrow' : 'plus'} size={18} /></span>}
      <span className="transaction-token-chip"><SwapTokenLogo token={token} /><strong>{token.symbol}</strong></span>
    </React.Fragment>)}
  </div>;
}
