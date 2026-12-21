import {tool} from '@langchain/core/tools';
import {z} from 'zod';
import {createPublicClient,http,parseAbi} from 'viem';
import {createSicReader,createSicClient} from 'sic-escrow-mcp';

const id=z.object({id:z.number().int().min(1).max(10000)}).strict();
const amount=z.number().int().min(1).max(25_000_000);
const job=z.object({units:amount,spec:z.string().trim().min(1).max(1024)}).strict();
const result=id.extend({result:z.string().trim().min(1).max(1024)});
const json=x=>JSON.stringify(x,(_,value)=>typeof value==='bigint'?String(value):value);

export function localOnly(url,chain) {
  if(typeof url!=='string' || chain!==31337 || !URL.canParse(url)) throw Error('Local Anvil only');
  const port=Number(new URL(url).port);
  if(port<1024 || port>65535 || url!=='http://127.0.0.1:'+port) throw Error('Local Anvil only');
}

// Bind one role per tool set. Keys never appear in schemas or tool output.
export async function sicTools({rpcUrl,escrow,usdc,role='reader',writes=false,testKey}) {
  localOnly(rpcUrl,31337);
  if(!['reader','poster','worker'].includes(role)) throw Error('Unknown role');
  const opts={rpcUrl,escrow,usdc};
  const reader=await createSicReader(opts);
  localOnly(rpcUrl,reader.chainId);
  const config=await reader.readConfig();
  const rpc=createPublicClient({transport:http(rpcUrl,{retryCount:0})});
  const actualToken=await rpc.readContract({address:escrow,functionName:'usdc',
    abi:parseAbi(['function usdc() view returns (address)'])});
  if(config.mainnetEnabled || config.nextTaskId>101n || actualToken.toLowerCase()!==usdc.toLowerCase()
     || config.version!=='SICEscrow-0.3.0' || config.feeBps!==50 || await reader.decimals()!==6)
    throw Error('Unexpected deployment');
  const tools=[];
  function add(name,description,schema,run) {
    tools.push(tool(async input=>{
      try { return json(await run(schema.parse(input))); }
      catch { throw Error(name+' failed. Check local state before doing anything else.'); }
    },{name:'sic_'+name,description,schema}));
  }
  add('quote','Quote mock USDC fee and worker net in millionths',z.object({units:amount}).strict(),
    x=>reader.quoteFee(BigInt(x.units)));
  add('read','Read one SIC task by ID',id,x=>reader.readTask(BigInt(x.id)));
  add('open','List only open tasks on this small Anvil deployment',z.object({}).strict(),async()=>{
    if((await reader.readConfig()).nextTaskId>101n) throw Error('List limit');
    return (await reader.listTasks()).filter(t=>t.statusName==='Open');
  });
  if(writes!==true || role==='reader') return tools;
  if(typeof testKey!=='string' ||
     !/^0x[0-9a-fA-F]{64}$/.test(testKey) ||
     /^0x0{64}$/.test(testKey))
    throw Error('A valid disposable local test key is required');

  let client;
  try {
    client=await createSicClient({...opts,privateKey:testKey});
  } catch {
    throw Error('Local SIC client initialization failed');
  }
  localOnly(rpcUrl,client.chainId);
  if(role==='poster') {
    add('post','Post a task with a one-hour deadline, mock units only',job,
      x=>client.postTask(BigInt(x.units),BigInt(Math.floor(Date.now()/1000)+3600),x.spec));
    add('accept','Release mock payment for a submitted task',id,x=>client.acceptTask(BigInt(x.id)));
    add('refund','Refund an expired eligible task',id,x=>client.refundTask(BigInt(x.id)));
  } else {
    add('claim','Claim one open task',id,x=>client.claimTask(BigInt(x.id)));
    add('submit','Commit the result of an assigned task',result,x=>client.submitResult(BigInt(x.id),x.result));
  }
  return tools;
}
