import solc from 'solc';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

export function compile(){
  const sources={};
  for(const [name,sha] of Object.entries({
    MockUSDC:'c9cc67f513f584c1c207b80a0290352f54ec77441497a41c964ea924b9163b98',
    SICEscrow:'cb07e21811deb7ea67fb412a96af3c7e072d3c07dc24fa635aa8e0ce7d7e93a6',
    SicSupportedChain:'472b23c53580c999b74afd791d8c2d373e5863daf5b63fb855133c268af6cfca'
  })){
    const content=readFileSync(new URL('./contracts/'+name+'.sol',import.meta.url),'utf8').replaceAll('\r\n','\n');
    if(createHash('sha256').update(content).digest('hex')!==sha) throw Error('Source hash mismatch: '+name);
    sources[name+'.sol']={content};
  }
  const input={language:'Solidity',sources,settings:{viaIR:true,optimizer:{enabled:true,runs:200},
    evmVersion:'cancun',outputSelection:{'*':{'*':['abi','evm.bytecode.object']}}}};
  const compiled=JSON.parse(solc.compile(JSON.stringify(input),{import:name=>{
    if(!/^@openzeppelin\/contracts\/[a-zA-Z0-9_/-]+\.sol$/.test(name))return {error:'Invalid import'};
    return {contents:readFileSync(new URL('./node_modules/'+name,import.meta.url),'utf8')};
  }}));
  if(compiled.errors?.some(e=>e.severity==='error')) throw Error(compiled.errors.find(e=>e.severity==='error').message);
  return Object.fromEntries(['MockUSDC','SICEscrow'].map(name=>{
    const {abi,evm}=compiled.contracts[name+'.sol'][name];
    return [name,{abi,bytecode:'0x'+evm.bytecode.object}];
  }));
}


