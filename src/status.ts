/**
 * Check the finalization status of an L2 bridge transaction.
 *
 * Usage:
 *   L2_TX_HASH=0x... npx tsx src/status.ts
 *
 * Reports whether the L2 block has been finalized on L1 and the message is ready to claim.
 */

import "dotenv/config";
import { createPublicClient, http, formatUnits } from "viem";
import {
  linea,
  l1Chain,
} from "./config.js";
import {
  getMessageSentFromTx,
  getCurrentFinalizedL2Block,
  isMessageClaimed,
} from "./lib/message.js";

async function main() {
  const txHash = process.env.L2_TX_HASH;
  if (!txHash) throw new Error("L2_TX_HASH is required");

  const l2Client = createPublicClient({ chain: linea, transport: http() });
  const l1Client = createPublicClient({ chain: l1Chain, transport: http() });

  console.log(`Checking L2 tx: ${txHash}`);
  console.log();

  // Parse the MessageSent event from the L2 tx
  const message = await getMessageSentFromTx(l2Client, txHash as `0x${string}`);
  console.log(`Message nonce: ${message.nonce}`);
  console.log(`Message hash: ${message.messageHash}`);
  console.log(`L2 block: ${message.blockNumber}`);
  console.log(`From: ${message.from}`);
  console.log(`To: ${message.to}`);
  console.log(`Fee: ${formatUnits(message.fee, 18)} ETH`);
  console.log(`Value: ${formatUnits(message.value, 18)} ETH`);
  console.log();

  // Check finalization
  const currentFinalized = await getCurrentFinalizedL2Block(l1Client);
  const finalized = message.blockNumber <= currentFinalized;

  console.log(`Current finalized L2 block on L1: ${currentFinalized}`);
  console.log(`Transaction L2 block: ${message.blockNumber}`);

  if (finalized) {
    // Check if already claimed
    const claimed = await isMessageClaimed(l1Client, message.nonce);
    if (claimed) {
      console.log(`\nStatus: ALREADY CLAIMED`);
    } else {
      console.log(`\nStatus: READY TO CLAIM`);
      console.log(`\nRun: L2_TX_HASH=${txHash} npx tsx src/claim.ts`);
    }
  } else {
    const gap = message.blockNumber - currentFinalized;
    console.log(`\nStatus: NOT YET FINALIZED`);
    console.log(`Blocks remaining: ${gap}`);
    console.log(`Estimated wait: ~${Math.ceil(Number(gap) * 2 / 3600)} hours (rough)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
