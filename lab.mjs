import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {createPublicClient,createWalletClient,http,parseEther,toHex} from 'viem';
import {foundry} from 'viem/chains';
import {generatePrivateKey,privateKeyToAccount} from 'viem/accounts';
import {compile} from './compile.mjs';
import {localOnly} from './tools.mjs';

export async function withLab(run){
  if(process.env.SIC_MAINNET || process.env.SIC_PRIVATE_KEY || process.env.SIC_RPC_URL)
    throw Error('Remove external SIC settings before starting the lab');
  const artifacts=compile();
  const platform=process.platform;
  const cpu=process.arch==='x64'?'amd64':process.arch;
  const binary=fileURLToPath(new URL('./node_modules/@foundry-rs/anvil-'+platform+'-'+cpu+'/bin/anvil'+(platform==='win32'?'.exe':''),import.meta.url));
  const probe=createServer();
  probe.listen(0,'127.0.0.1');
  await once(probe,'listening');
  const port=probe.address().port;
  await new Promise(resolve=>probe.close(resolve));
  const rpcUrl='http://127.0.0.1:'+port;
  const child=spawn(binary,['--host','127.0.0.1','--port',String(port),'--chain-id','31337','--accounts','0','--silent','--no-cors'],
    {stdio:'ignore',windowsHide:true,env:{SystemRoot:process.env.SystemRoot||'',NO_COLOR:'1'}});
  let failed=false;
  child.once('error',()=>{failed=true});
  const stop=()=>{if(child.exitCode===null && !child.killed)child.kill()};
  const interrupt=()=>{stop();process.exit(130)};
  process.once('exit',stop);
  process.once('SIGINT',interrupt);
  process.once('SIGTERM',interrupt);
  const timer=setTimeout(()=>{stop();process.exit(124)},90000);
  try{
    const transport=http(rpcUrl,{retryCount:0,timeout:2500});
    const pub=createPublicClient({chain:foundry,transport,pollingInterval:100,cacheTime:0});
    for(let i=0;i<80;i++){
      if(failed || child.exitCode!==null)throw Error('Anvil did not start');
      try{if((await pub.request({method:'web3_clientVersion'})).toLowerCase().includes('anvil'))break}
      catch{}
      if(i===79)throw Error('Anvil timed out');
      await sleep(100);
    }
    localOnly(rpcUrl,await pub.getChainId());
    if((await pub.getBlockNumber())!==0n || child.exitCode!==null)throw Error('Expected fresh Anvil');
    const keys=Array.from({length:5},()=>generatePrivateKey());
    const [deployer,fee,arbiter,poster,worker]=keys.map(k=>privateKeyToAccount(k).address);
    for(const addr of [deployer,poster,worker]){
      await pub.request({method:'anvil_setBalance',params:[addr,toHex(parseEther('20'))]});
    }
    const signer=createWalletClient({account:privateKeyToAccount(keys[0]),chain:foundry,transport});
    async function wait(hash){
      const receipt=await pub.waitForTransactionReceipt({hash,timeout:8000});
      if(receipt.status!=='success')throw Error('Setup reverted');
      return receipt;
    }
    async function deploy(contract,args){
      return (await wait(await signer.deployContract({...contract,args}))).contractAddress;
    }
    const usdc=await deploy(artifacts.MockUSDC,[]);
    const escrow=await deploy(artifacts.SICEscrow,[usdc,fee,arbiter,50,259200n,false]);
    const write=async(address,abi,functionName,args)=>wait(await signer.writeContract({address,abi,functionName,args}));
    await write(escrow,artifacts.SICEscrow.abi,'setMaxTaskAmount',[100_000_000n]);
    await write(escrow,artifacts.SICEscrow.abi,'setMaxTotalEscrowed',[1_000_000_000n]);
    await write(usdc,artifacts.MockUSDC.abi,'mint',[poster,10_000_000_000n]);
    return await run({opts:{rpcUrl,escrow,usdc},pub,poster,worker,fee,posterKey:keys[3],workerKey:keys[4]});
  }finally{
    clearTimeout(timer);
    stop();
    process.off('exit',stop);
    process.off('SIGINT',interrupt);
    process.off('SIGTERM',interrupt);
  }
}

