import test from 'node:test';
import assert from 'node:assert/strict';
import {readSpendingKeyReminder} from './spendingKeyReminder.js';
const a='0x1111111111111111111111111111111111111111',b='0x2222222222222222222222222222222222222222';
test('switch reminder discovers remote keys and merges local keys without duplicates',async()=>{
 const calls=[];const result=await readSpendingKeyReminder({accountAddress:a,localKeys:[{keyAddress:a}],client:{getBlockNumber:async()=>50001n,getLogs:async args=>{calls.push(args);return [{args:{key:b}},{args:{key:a}}];}},readKey:async key=>({keyAddress:key,active:true})});
 assert.equal(result.keys.length,2);assert.equal(calls[0].fromBlock,0n);assert.equal(calls[1].fromBlock,50000n);assert.equal(calls[1].toBlock,50001n);assert.ok(calls.every(call=>call.address===a));
});
test('RPC range restrictions split scans and never skip failed ranges',async()=>{
 const ranges=[];await readSpendingKeyReminder({accountAddress:a,client:{getBlockNumber:async()=>1000n,getLogs:async args=>{if(args.toBlock-args.fromBlock>200n)throw Error('range');ranges.push([args.fromBlock,args.toBlock]);return [];}},readKey:async()=>{}});
 assert.equal(ranges[0][0],0n);assert.equal(ranges.at(-1)[1],1000n);for(let i=1;i<ranges.length;i++)assert.equal(ranges[i][0],ranges[i-1][1]+1n);
});
test('incomplete history and individual key read failures reject rather than claim no active keys',async()=>{
 await assert.rejects(readSpendingKeyReminder({accountAddress:a,client:{getBlockNumber:async()=>1n,getLogs:async()=>{throw Error('RPC down');}},readKey:async()=>{}}),/RPC down/);
 await assert.rejects(readSpendingKeyReminder({accountAddress:a,client:{getBlockNumber:async()=>1n,getLogs:async()=>[{args:{key:b}}]},readKey:async()=>{throw Error('Key unreadable');}}),/Key unreadable/);
});
