import test from 'node:test';
import assert from 'node:assert/strict';
import {localOnly,sicTools} from './tools.mjs';
import {withLab} from './lab.mjs';
import {flow,agent} from './demo.mjs';

test('accept canonical loopback URLs on chain 31337',()=>{
  for(const port of [1024,8545,18545,49152,65535]){
    assert.doesNotThrow(()=>localOnly('http://127.0.0.1:'+port,31337));
  }
});

test('reject external RPC, credentials, lookalikes and non-local chains',async()=>{
  for(const suffix of ['0','80','1023','65536','08545','8545/','8545#x','8545\n','8545@evil.invalid']){
    assert.throws(()=>localOnly('http://127.0.0.1:'+suffix,31337),/Local Anvil only/);
  }
  for(const url of ['https://mainnet.base.org','http://localhost:8545','http://127.0.0.1:8545@evil.invalid','http://127.0.0.1:8545/x','http://127.0.0.1:8545?x=2']){
    await assert.rejects(sicTools({rpcUrl:url}),/Local Anvil only/);
  }
  for(const chain of [8453,84532,1,'31337'])assert.throws(()=>localOnly('http://127.0.0.1:8545',chain));
  process.env.SIC_MAINNET='true';
  try { await assert.rejects(withLab(()=>{}),/external SIC/); } finally { delete process.env.SIC_MAINNET; }
});

test('isolate roles, settle once, reject early refund and allow expired refund',async()=>{
  await withLab(async lab=>{
    const {opts,pub}=lab;
    await assert.rejects(sicTools({...opts,usdc:lab.fee}),/Unexpected deployment/);
    const names=['sic_quote','sic_read','sic_open'];
    for(const writes of [false,'true',1,undefined]){
      assert.deepEqual((await sicTools({...opts,role:'worker',writes})).map(t=>t.name),names);
    }
    const reader=agent(await sicTools(opts));
    await assert.rejects(reader('post',{}),/Role denied/);
    const {buyer,seller,id,balances}=await flow(lab,()=>{});
    await assert.rejects(buyer('claim',{id}),/Role denied/);
    await assert.rejects(seller('accept',{id}),/Role denied/);
    await assert.rejects(seller('claim',{id}));
    await assert.rejects(buyer('accept',{id}));
    await assert.rejects(seller('submit',{id,result:'duplicate'}));
    for(const units of [0,-1,25_000_001,0.5,'1000'])await assert.rejects(buyer('post',{units,spec:'bad'}));
    assert.deepEqual(await balances(),[9975000000n,24875000n,125000n,0n]);
    const job=await buyer('post',{units:1000000,spec:'Expiry fixture'});
    const second={id:Number(job.taskId)};
    assert.equal(second.id,2);
    await assert.rejects(buyer('refund',second));
    assert.equal((await buyer('read',second)).statusName,'Open');
    await pub.request({method:'evm_increaseTime',params:[4000]});
    await pub.request({method:'evm_mine',params:[]});
    await buyer('refund',second);
    assert.equal((await buyer('read',second)).statusName,'Refunded');
    assert.deepEqual(await balances(),[9975000000n,24875000n,125000n,0n]);
  });
});
