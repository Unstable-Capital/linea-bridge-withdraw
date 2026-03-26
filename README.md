# Linea Bridge Withdraw

Standalone CLI tool for withdrawing ERC-20 tokens from Linea L2 to Ethereum L1 via the canonical bridge. Useful for tokens (like COMP) not supported by the Linea Bridge UI.

## Setup

```bash
npm install
cp .env.example .env
# Edit .env with your private key, token address, amount, and RPC URLs
```

## Usage

### Step 1: Initiate withdrawal on L2

```bash
npx tsx src/withdraw.ts
```

| Env var | Required | Description |
|---------|----------|-------------|
| `PRIVATE_KEY` | Yes | Wallet private key (0x-prefixed) |
| `L2_TOKEN_ADDRESS` | Yes | Token address on Linea (e.g. `0x0ECE76334Fb560f2b1a49A60e38Cf726B02203f0` for COMP) |
| `AMOUNT` | Yes | Human-readable amount (e.g. `100`) |
| `RECIPIENT` | No | L1 recipient address (defaults to signer) |
| `DRY_RUN` | No | Set to `true` to preview without sending |

This approves the L2 Token Bridge, calls `bridgeToken()`, and prints the `L2_TX_HASH` needed for subsequent steps.

### Step 2: Check finalization status

```bash
npx tsx src/status.ts
```

| Env var | Required | Description |
|---------|----------|-------------|
| `L2_TX_HASH` | Yes | Transaction hash from step 1 |

Reports one of: `NOT YET FINALIZED`, `READY TO CLAIM`, or `ALREADY CLAIMED`. Re-run periodically until ready (~8-32 hours).

### Step 3: Claim on L1

```bash
npx tsx src/claim.ts
```

| Env var | Required | Description |
|---------|----------|-------------|
| `L2_TX_HASH` | Yes | Transaction hash from step 1 |
| `PRIVATE_KEY` | Yes | Wallet private key for signing the L1 tx |
| `DRY_RUN` | No | Set to `true` to compute proof without sending |

Finds the L1 finalization batch, builds a sparse Merkle proof from on-chain events, verifies it locally, then submits `claimMessageWithProof()` on Ethereum.

## Configuration

All scripts read from `.env` via dotenv.

| Env var | Default | Description |
|---------|---------|-------------|
| `L1_RPC_URL` | `https://1rpc.io/eth` | Ethereum L1 RPC endpoint |
| `L2_RPC_URL` | `https://rpc.linea.build` | Linea L2 RPC endpoint |

## Known tokens

| Token | Linea (L2) | Ethereum (L1) |
|-------|------------|---------------|
| COMP | `0x0ECE76334Fb560f2b1a49A60e38Cf726B02203f0` | `0xc00e94Cb662C3520282E6f5717214004A7f26888` |
| wstETH | `0xB5beDd42000b71FddE22D3eE8a79Bd49A568fC8F` | `0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0` |
