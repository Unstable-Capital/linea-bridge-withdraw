/**
 * Step 1: Initiate token withdrawal from Linea L2 to Ethereum L1.
 *
 * Usage:
 *   L2_TOKEN_ADDRESS=0x... AMOUNT=100 npx tsx src/withdraw.ts
 *
 * This script:
 * 1. Checks your L2 token balance
 * 2. Approves the L2 Token Bridge to spend your tokens (if needed)
 * 3. Calls bridgeToken() on the L2 Token Bridge
 * 4. Prints the L2 tx hash and message nonce for use in the claim step
 */

import "dotenv/config";
import { createPublicClient, createWalletClient, http, parseUnits, formatUnits } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  linea,
  L2_TOKEN_BRIDGE,
  L2_TOKEN_BRIDGE_ABI,
  L2_MESSAGE_SERVICE,
  L2_MESSAGE_SERVICE_ABI,
  ERC20_ABI,
} from "./config.js";
import { getMessageSentFromTx } from "./lib/message.js";

async function main() {
  const privateKey = process.env.PRIVATE_KEY;
  if (!privateKey) throw new Error("PRIVATE_KEY is required");

  const tokenAddress = process.env.L2_TOKEN_ADDRESS;
  if (!tokenAddress?.startsWith("0x")) throw new Error("L2_TOKEN_ADDRESS is required and must start with 0x");
  const token = tokenAddress as `0x${string}`;

  const amountStr = process.env.AMOUNT;
  if (!amountStr) throw new Error("AMOUNT is required (human-readable, e.g. '100')");

  const dryRun = process.env.DRY_RUN === "true" || process.env.DRY_RUN === "1";

  const account = privateKeyToAccount(privateKey as `0x${string}`);

  const l2Public = createPublicClient({ chain: linea, transport: http() });
  const l2Wallet = createWalletClient({ chain: linea, transport: http(), account });

  // Get token info
  const [symbol, decimals] = await Promise.all([
    l2Public.readContract({ address: token, abi: ERC20_ABI, functionName: "symbol" }),
    l2Public.readContract({ address: token, abi: ERC20_ABI, functionName: "decimals" }),
  ]);

  const amount = parseUnits(amountStr, decimals);
  const recipient = (process.env.RECIPIENT || account.address) as `0x${string}`;

  // Read the on-chain minimum fee
  const minFee = await l2Public.readContract({
    address: L2_MESSAGE_SERVICE,
    abi: L2_MESSAGE_SERVICE_ABI,
    functionName: "minimumFeeInWei",
  });

  // Check balance
  const balance = await l2Public.readContract({
    address: token,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: [account.address],
  });

  console.log(`Token: ${symbol} (${token})`);
  console.log(`Balance: ${formatUnits(balance, decimals)} ${symbol}`);
  console.log(`Amount to bridge: ${formatUnits(amount, decimals)} ${symbol}`);
  console.log(`Recipient on L1: ${recipient}`);
  console.log(`Anti-DDoS fee: ${formatUnits(minFee, 18)} ETH`);
  console.log();

  if (balance < amount) {
    throw new Error(`Insufficient balance: have ${formatUnits(balance, decimals)}, need ${amountStr}`);
  }

  if (dryRun) {
    console.log("DRY RUN — not submitting any transactions.");
    return;
  }

  // Check and set approval
  const allowance = await l2Public.readContract({
    address: token,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: [account.address, L2_TOKEN_BRIDGE],
  });

  if (allowance < amount) {
    console.log("Approving L2 Token Bridge...");
    const approveTx = await l2Wallet.writeContract({
      address: token,
      abi: ERC20_ABI,
      functionName: "approve",
      args: [L2_TOKEN_BRIDGE, amount],
    });
    console.log(`Approve tx: ${approveTx}`);
    await l2Public.waitForTransactionReceipt({ hash: approveTx });
    console.log("Approved.");
    console.log();
  }

  // Call bridgeToken
  console.log("Calling bridgeToken()...");
  const bridgeTx = await l2Wallet.writeContract({
    address: L2_TOKEN_BRIDGE,
    abi: L2_TOKEN_BRIDGE_ABI,
    functionName: "bridgeToken",
    args: [token, amount, recipient],
    value: minFee,
  });

  console.log(`Bridge tx: ${bridgeTx}`);
  const receipt = await l2Public.waitForTransactionReceipt({ hash: bridgeTx });
  console.log(`Status: ${receipt.status}`);
  console.log(`Block: ${receipt.blockNumber}`);
  console.log();

  // Extract MessageSent event
  const message = await getMessageSentFromTx(l2Public, bridgeTx);
  console.log("=== Save these for the claim step ===");
  console.log(`L2_TX_HASH=${bridgeTx}`);
  console.log(`Message nonce: ${message.nonce}`);
  console.log(`Message hash: ${message.messageHash}`);
  console.log(`L2 block: ${message.blockNumber}`);
  console.log();
  console.log("Next: wait for finalization, then run:");
  console.log(`  L2_TX_HASH=${bridgeTx} npx tsx src/claim.ts`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
