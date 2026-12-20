import assert from 'node:assert/strict';
import {erc20Abi,keccak256,toBytes,parseEventLogs} from 'viem';
import {withLab} from './lab.mjs';
import {sicTools} from './tools.mjs';

export const agent=tools=>async(name,args={})=>{
  const tool=tools.find(t=>t.name==='sic_'+name);
  if(!tool)throw Error('Role denied');
  return JSON.parse(await tool.invoke(args));
};

export async function flow(lab,log=console.log){
  const {opts,pub,poster,worker,fee}=lab;
  const buyer=agent(await sicTools({...opts,role:'poster',writes:true,testKey:lab.posterKey}));
  const seller=agent(await sicTools({...opts,role:'worker',writes:true,testKey:lab.workerKey}));
  const balances=()=>Promise.all([poster,worker,fee,opts.escrow].map(address=>pub.readContract({
    address:opts.usdc,abi:erc20Abi,functionName:'balanceOf',args:[address]})));
  assert.deepEqual(await balances(),[10000000000n,0n,0n,0n]);
  const spec='Compute stable unique values for [3,1,3,2]';
  const result=JSON.stringify([...new Set([3,1,3,2])]);
  const quote=await buyer('quote',{units:25000000});
  assert.equal(quote.workerNet,'24875000');
  assert.equal(quote.fee,'125000');
  log('QUOTE   25 mock USDC | worker 24.875 | fee 0.125');
  const posted=await buyer('post',{units:25000000,spec});
  const id=Number(posted.taskId);
  assert.equal(id,1);
  const open=await seller('open');
  assert.equal(open.length,1);
  assert.equal(open[0].statusName,'Open');
  assert.equal(open[0].specHash,keccak256(toBytes(spec)));
  assert.deepEqual(await balances(),[9975000000n,0n,0n,25000000n]);
  log('POST    #1 Open | 25 escrowed | worker found one open task');
  await seller('claim',{id});
  const claimed=await buyer('read',{id});
  assert.equal(claimed.statusName,'Assigned');
  assert.equal(claimed.worker.toLowerCase(),worker.toLowerCase());
  assert.equal((await seller('open')).length,0);
  log('CLAIM   #1 Assigned | worker confirmed');
  await seller('submit',{id,result});
  const submitted=await buyer('read',{id});
  assert.equal(submitted.statusName,'Submitted');
  assert.equal(submitted.resultHash,keccak256(toBytes('[3,1,2]')));
  assert.equal((await balances())[1],0n);
  log('SUBMIT  #1 Submitted | result [3,1,2] verified before release');
  const accepted=await buyer('accept',{id});
  const receipt=await pub.getTransactionReceipt({hash:accepted.hash});
  assert.equal(receipt.status,'success');
  const transfers=parseEventLogs({abi:erc20Abi,eventName:'Transfer',logs:receipt.logs.filter(l=>l.address.toLowerCase()===opts.usdc.toLowerCase())});
  assert.equal(transfers.length,2);
  for(const [target,value] of [[worker,24875000n],[fee,125000n]]){
    assert.ok(transfers.some(({args})=>args.from.toLowerCase()===opts.escrow.toLowerCase() &&
      args.to.toLowerCase()===target.toLowerCase() && args.value===value));
  }
  assert.equal((await seller('read',{id})).statusName,'Accepted');
  assert.deepEqual(await balances(),[9975000000n,24875000n,125000n,0n]);
  log('ACCEPT  #1 Accepted | worker +24.875 | treasury +0.125 | escrow 0');
  return {buyer,seller,id,balances};
}

if(import.meta.main){
  if(process.argv.length!==3 || process.argv[2]!=='--local-writes'){
    console.log('Dry run only. To enable ephemeral Anvil: npm run demo -- --local-writes');
  }else{
    try{await withLab(lab=>flow(lab))}
    catch(e){console.error('Demo stopped:',e.name, e.stack?.split('\n').find(x=>x.includes('file:') && !x.includes('node_modules'))?.trim() || 'Check dependencies');process.exitCode=1}
  }
}
