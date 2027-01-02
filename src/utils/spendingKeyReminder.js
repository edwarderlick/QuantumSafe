import {parseAbiItem} from 'viem';
const added=parseAbiItem('event SessionKeyAdded(address indexed key,uint48 validAfter,uint48 validUntil,uint256 maxPerTx,uint256 maxTotal,address allowedTarget)');
// Discover keys created in other browsers too. Never turn incomplete reads into
// an empty list. A bounded scan fails closed when the RPC cannot supply history.
export async function readSpendingKeyReminder({client,accountAddress,localKeys=[],readKey}) {
  const last=await client.getBlockNumber();
  const addresses=new Set(localKeys.map(key=>key.keyAddress.toLowerCase()));
  let from=0n,step=50000n,requests=0;
  while(from<=last){
    if(++requests>512)throw Error('Spending-key history could not be fully checked. Retry with a working RPC.');
    const to=from+step-1n>last?last:from+step-1n;
    let logs;
    try{logs=await client.getLogs({address:accountAddress,event:added,fromBlock:from,toBlock:to,strict:true});}
    catch(error){if(step<=128n)throw error;step=step/2n<128n?128n:step/2n;continue;}
    for(const log of logs)if(log.args?.key)addresses.add(log.args.key.toLowerCase());
    from=to+1n;
  }
  const keys=await Promise.all([...addresses].map(key=>readKey(key)));
  return {supported:true,keys};
}
