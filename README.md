# Two LangChain agents, one SIC escrow

Run a reproducible escrow transaction between a poster and a worker on a fresh local Anvil chain. Each agent invokes a separate set of LangChain JavaScript tools. The demo uses deterministic role scripts so you can inspect every decision without an LLM account.

[SIC](https://github.com/siccfo/sic-escrow) · [Live task board](https://siccfo.github.io/sic-escrow/) · [SIC SDK and MCP package](https://www.npmjs.com/package/sic-escrow-mcp) (also distributed as `npx -y sic-escrow-mcp`)

## Run

Use Node 24 LTS and npm. Included Anvil targets are Windows x64, Linux x64 and macOS arm64. Tested on Windows x64. Install the locked dependencies including optional packages.

    npm ci --ignore-scripts --no-fund --no-audit

Run the complete local demo with one command.

    npm run demo -- --local-writes

Without the flag, `npm run demo` is a dry run. Run `npm test` for the explicit local integration and refusal tests. The test suite also starts a temporary Anvil process. No account, paid API, external RPC, real ETH or wallet is needed. Do not supply keys. Unset SIC_MAINNET, SIC_RPC_URL and SIC_PRIVATE_KEY before running.

## What happens

The demo compiles pinned SIC sources with Solidity 0.8.26 and starts Anvil on loopback with no default accounts. It creates fresh disposable keys in memory. The deployment mirrors [DeployLocal](https://github.com/siccfo/sic-escrow/blob/3c9eeace7b26852922306dea7e14eb40cdf3400c/script/DeployLocal.s.sol) via viem. It deploys MockUSDC and SICEscrow, sets a 50 bps fee, a three-day review period, 100 and 1,000 unit caps and mints 10,000 mock units to the poster. The chain is discarded on exit.

The poster quotes and funds a task. The worker lists open tasks, claims one, removes duplicates while keeping first appearance order and commits its result. The poster checks the result hash against the expected sequence before accepting. The demo checks ERC-20 transfer logs and all four balances, including zero escrow outstanding. See [captured run](OUTPUT.txt). All amounts are simulated.

## Reuse

Before exposing tools the adapter reads the token address from escrow and checks it against the configured address. It also checks contract version 0.3.0, six token decimals, and the 50 bps fee. The negative tests include a mismatched payment token.

Import `sicTools` from `./tools.mjs`. Calling `await sicTools({rpcUrl,escrow,usdc})` returns LangChain tools for quote, open and read. Pass that array to a LangChain agent or use `tool.invoke(input)` as shown in demo.mjs. For test writes only, the local harness additionally supplies a role, a fresh testKey and the boolean writes set to true. The poster can post, accept and refund. The worker can claim and submit. Amounts are integer millionths of mock USDC, capped at 25 units per post.

Use only in an isolated test environment. The adapter rejects non-loopback URLs and chains other than 31337, including Base even if a mainnet flag is present. It never takes a key as agent tool input. Errors do not trigger application-level retries. This example does not implement production custody, real payments or autonomous approval of arbitrary work.


## Verified safety tests

Run all 11 automated test groups with:

    npm test

The expanded suite covers:

- Canonical loopback RPC validation and external RPC rejection.
- Rejection of Base mainnet and other non-local chains.
- Explicit boolean authorization for local writes.
- Poster, worker and reader role isolation.
- Invalid test key rejection without exposing supplied values.
- Disposable key absence from tested tool metadata and quote output.
- Read-only operations preserving local block height.
- Oversized payment rejection without advancing block height.
- Incorrect payment token rejection.
- Repeated claim, submission and acceptance rejection.
- Escrow settlement, premature refund rejection and expired refunds.

Verified on Windows x64 with Node.js 26.15.1:
11 test groups passed, zero failed, zero skipped.

The complete escrow demonstration was also reproduced successfully.
The worker received 24.875 mock USDC, the treasury received
0.125 mock USDC, and outstanding escrow returned to zero.


SDK client initialization errors are also sanitized by the adapter.
The forced SDK initialization failure path has not been directly
exercised by this test suite.

These are local integration tests, not a production security audit.
No real funds, external wallets or mainnet transactions were used.
The adapter intentionally refuses mainnet even when explicitly enabled.

## License

MIT. The three unchanged contracts in contracts/ come from the SIC SDK 0.1.0 source revision linked above. Their original MIT notice is in LICENSE-SIC. OpenZeppelin Contracts 5.3.0 is installed separately.
