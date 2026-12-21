import test from 'node:test';
import assert from 'node:assert/strict';
import {sicTools,localOnly} from './tools.mjs';
import {withLab} from './lab.mjs';
import {agent} from './demo.mjs';

test('reject Base mainnet regardless of local URL',()=>{
  assert.throws(
    ()=>localOnly('http://127.0.0.1:8545',8453),
    /Local Anvil only/
  );
});

test('reject external RPC before client initialization',async()=>{
  await assert.rejects(
    sicTools({
      rpcUrl:'https://mainnet.base.org',
      role:'poster',
      writes:true
    }),
    /Local Anvil only/
  );
});

test('reject invalid keys without exposing supplied values',async()=>{
  await withLab(async lab=>{
    for(const value of [
      undefined,
      null,
      '',
      'synthetic-secret-marker',
      '0x'+'0'.repeat(64),
      '0x'+'z'.repeat(64)
    ]){
      await assert.rejects(
        sicTools({
          ...lab.opts,
          role:'poster',
          writes:true,
          testKey:value
        }),
        error=>{
          assert.equal(
            error.message,
            'A valid disposable local test key is required'
          );
          return true;
        }
      );
    }
  });
});

test('read-only tools do not expose write operations',async()=>{
  await withLab(async lab=>{
    const tools=await sicTools(lab.opts);
    assert.deepEqual(
      tools.map(t=>t.name),
      ['sic_quote','sic_read','sic_open']
    );
  });
});

test('read-only operations do not advance blockchain state',async()=>{
  await withLab(async lab=>{
    const reader=agent(await sicTools(lab.opts));
    const before=await lab.pub.getBlockNumber();

    await reader('quote',{units:1000000});
    await reader('open');

    const after=await lab.pub.getBlockNumber();
    assert.equal(after,before);
  });
});

test('reader role cannot enable writes',async()=>{
  await withLab(async lab=>{
    const tools=await sicTools({
      ...lab.opts,
      role:'reader',
      writes:true,
      testKey:lab.posterKey
    });

    assert.deepEqual(
      tools.map(t=>t.name),
      ['sic_quote','sic_read','sic_open']
    );
  });
});

test('disposable keys absent from tool metadata and quote output',async()=>{
  await withLab(async lab=>{
    const tools=await sicTools({
      ...lab.opts,
      role:'poster',
      writes:true,
      testKey:lab.posterKey
    });

    const metadata=JSON.stringify(tools.map(t=>({
      name:t.name,
      description:t.description,
      schema:t.schema
    })));

    const output=await agent(tools)('quote',{units:1000000});

    for(const text of [metadata,JSON.stringify(output)]){
      assert.ok(
        !text.toLowerCase().includes(lab.posterKey.toLowerCase()),
        'Disposable key appeared in exposed data'
      );
      assert.ok(
        !text.toLowerCase().includes(
          lab.posterKey.slice(2).toLowerCase()
        ),
        'Disposable key material appeared in exposed data'
      );
    }
  });
});

test('oversized payment rejected without changing block height',async()=>{
  await withLab(async lab=>{
    const buyer=agent(await sicTools({
      ...lab.opts,
      role:'poster',
      writes:true,
      testKey:lab.posterKey
    }));

    const before=await lab.pub.getBlockNumber();

    await assert.rejects(
      buyer('post',{units:25000001,spec:'Synthetic limit test'})
    );

    const after=await lab.pub.getBlockNumber();
    assert.equal(after,before);
  });
});