/**
 * Step 2: Claim the withdrawal on Ethereum L1 with Merkle proof.
 *
 * Usage:
 *   L2_TX_HASH=0x... npx tsx src/claim.ts
 *
 * This script:
 * 1. Parses the MessageSent event from the L2 tx
 * 2. Verifies the L2 block is finalized on L1
 * 3. Finds the L1 finalization tx that anchored the L2 block
 * 4. Collects all message hashes from the anchored L2 blocks
 * 5. Builds the sparse Merkle tree and generates the proof
 * 6. Calls claimMessageWithProof() on L1
 */

import "dotenv/config";
import {
  createPublicClient,
  createWalletClient,
  http,
  formatUnits,
  zeroAddress,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  linea,
  l1Chain,
  L1_LINEA_ROLLUP,
  L1_LINEA_ROLLUP_ABI,
} from "./config.js";
import {
  getMessageSentFromTx,
  isL2BlockFinalized,
  isMessageClaimed,
  findFinalizationTx,
  getFinalizationDetails,
  getMessageHashesForBlocks,
} from "./lib/message.js";
import { SparseMerkleTree, verifyProof } from "./lib/merkle.js";

async function main() {
  const txHash = process.env.L2_TX_HASH;
  if (!txHash) throw new Error("L2_TX_HASH is required");

  const privateKey = process.env.PRIVATE_KEY;
  if (!privateKey) throw new Error("PRIVATE_KEY is required");

  const dryRun = process.env.DRY_RUN === "true" || process.env.DRY_RUN === "1";

  const account = privateKeyToAccount(privateKey as `0x${string}`);
  const l2Client = createPublicClient({ chain: linea, transport: http() });
  const l1Public = createPublicClient({ chain: l1Chain, transport: http() });
  const l1Wallet = createWalletClient({ chain: l1Chain, transport: http(), account });

  // Step 1: Parse the L2 tx
  console.log("1. Parsing L2 transaction...");
  const message = await getMessageSentFromTx(l2Client, txHash as `0x${string}`);
  console.log(`   Nonce: ${message.nonce}`);
  console.log(`   Hash: ${message.messageHash}`);
  console.log(`   L2 Block: ${message.blockNumber}`);

  // Step 2: Check finalization
  console.log("\n2. Checking finalization...");
  const finalized = await isL2BlockFinalized(l1Public, message.blockNumber);
  if (!finalized) {
    throw new Error(
      `L2 block ${message.blockNumber} is not yet finalized on L1. Run 'npx tsx src/status.ts' to check progress.`,
    );
  }
  console.log("   L2 block is finalized on L1.");

  // Check if already claimed
  const claimed = await isMessageClaimed(l1Public, message.nonce);
  if (claimed) {
    console.log("   Message is already claimed!");
    return;
  }

  // Step 3: Find the L1 finalization transaction
  console.log("\n3. Finding L1 finalization transaction...");
  const finTx = await findFinalizationTx(l1Public, message.blockNumber);
  if (!finTx) {
    throw new Error(
      `Could not find L2MessagingBlockAnchored event for L2 block ${message.blockNumber}. ` +
        `The block may be finalized but had no messages anchored, or the search range needs to be extended.`,
    );
  }
  console.log(`   L1 finalization tx: ${finTx.txHash}`);
  console.log(`   L1 block: ${finTx.l1BlockNumber}`);

  // Step 4: Get finalization details (Merkle roots and anchored block range)
  console.log("\n4. Extracting finalization details...");
  const details = await getFinalizationDetails(l1Public, finTx.txHash);
  console.log(`   Anchored L2 blocks: ${details.anchoredL2Blocks.length} blocks`);
  console.log(`   Merkle roots: ${details.merkleRoots.length}`);

  if (details.merkleRoots.length === 0) {
    throw new Error("No L2MerkleRootAdded events found in finalization tx");
  }

  // Step 5: Get all message hashes from the anchored blocks only
  const anchoredBlocks = details.anchoredL2Blocks.sort((a, b) => (a < b ? -1 : 1));
  console.log(`\n5. Fetching message hashes from ${anchoredBlocks.length} anchored L2 blocks...`);
  const allHashes = await getMessageHashesForBlocks(l2Client, details.anchoredL2Blocks);
  console.log(`   Total messages: ${allHashes.length}`);

  // Find our message's index
  const ourIndex = allHashes.findIndex(
    (h) => h.toLowerCase() === message.messageHash.toLowerCase(),
  );
  if (ourIndex === -1) {
    throw new Error(
      `Message hash ${message.messageHash} not found in the anchored block range. ` +
        `This may indicate the message was anchored in a different finalization batch.`,
    );
  }
  console.log(`   Our message index: ${ourIndex}`);

  // Step 6: Build Merkle tree and generate proof
  console.log("\n6. Building Merkle tree and generating proof...");

  // Find the correct Merkle root and tree for our message.
  // Messages are split into trees of size 2^treeDepth.
  // We iterate through the Merkle roots to find the one that contains our message.
  let proof: Hex[] | null = null;
  let leafIndex = -1;
  let merkleRoot: Hex | null = null;

  for (const { root, treeDepth } of details.merkleRoots) {
    const treeSize = 2 ** treeDepth;

    // Determine which chunk of messages belongs to this tree.
    // Messages are assigned to trees sequentially.
    const treeStartIdx = Math.floor(ourIndex / treeSize) * treeSize;
    const treeEndIdx = Math.min(allHashes.length, treeStartIdx + treeSize);
    const treeHashes = allHashes.slice(treeStartIdx, treeEndIdx);

    // Build tree and check if root matches
    const tree = new SparseMerkleTree(treeDepth, treeHashes);
    const computedRoot = tree.getRoot();

    if (computedRoot.toLowerCase() === root.toLowerCase()) {
      leafIndex = ourIndex - treeStartIdx;
      proof = tree.getProof(leafIndex);
      merkleRoot = root;

      // Verify locally before submitting
      const valid = verifyProof(message.messageHash, proof, leafIndex, merkleRoot);
      if (!valid) {
        console.log("   WARNING: Local proof verification failed, trying next root...");
        proof = null;
        continue;
      }

      console.log(`   Tree depth: ${treeDepth}`);
      console.log(`   Leaf index: ${leafIndex}`);
      console.log(`   Merkle root: ${merkleRoot}`);
      console.log(`   Proof length: ${proof.length}`);
      console.log("   Local verification: PASSED");
      break;
    }
  }

  if (!proof || !merkleRoot || leafIndex === -1) {
    // If simple sequential assignment didn't work, try each tree with all possible offsets
    console.log("   Simple tree assignment failed. Trying exhaustive search...");

    for (const { root, treeDepth } of details.merkleRoots) {
      const treeSize = 2 ** treeDepth;

      for (let offset = 0; offset < allHashes.length; offset += treeSize) {
        const treeHashes = allHashes.slice(offset, Math.min(allHashes.length, offset + treeSize));
        if (ourIndex < offset || ourIndex >= offset + treeSize) continue;

        const tree = new SparseMerkleTree(treeDepth, treeHashes);
        const computedRoot = tree.getRoot();

        if (computedRoot.toLowerCase() === root.toLowerCase()) {
          leafIndex = ourIndex - offset;
          proof = tree.getProof(leafIndex);
          merkleRoot = root;

          const valid = verifyProof(message.messageHash, proof, leafIndex, merkleRoot);
          if (valid) {
            console.log(`   Found matching tree at offset ${offset}`);
            console.log(`   Tree depth: ${treeDepth}`);
            console.log(`   Leaf index: ${leafIndex}`);
            console.log(`   Merkle root: ${merkleRoot}`);
            console.log("   Local verification: PASSED");
            break;
          }
          proof = null;
        }
      }
      if (proof) break;
    }

    if (!proof || !merkleRoot || leafIndex === -1) {
      throw new Error(
        "Could not find a matching Merkle tree. The proof generation logic may need debugging. " +
          `Message hash: ${message.messageHash}, available roots: ${details.merkleRoots.map((r) => r.root).join(", ")}`,
      );
    }
  }

  // Step 7: Submit claimMessageWithProof on L1
  const claimParams = {
    proof,
    messageNumber: message.nonce,
    leafIndex,
    from: message.from,
    to: message.to,
    fee: message.fee,
    value: message.value,
    feeRecipient: zeroAddress as `0x${string}`,
    merkleRoot,
    data: message.calldata,
  };

  console.log("\n7. Claim parameters:");
  console.log(`   from: ${claimParams.from}`);
  console.log(`   to: ${claimParams.to}`);
  console.log(`   fee: ${formatUnits(claimParams.fee, 18)} ETH`);
  console.log(`   value: ${formatUnits(claimParams.value, 18)} ETH`);
  console.log(`   messageNumber: ${claimParams.messageNumber}`);
  console.log(`   leafIndex: ${claimParams.leafIndex}`);
  console.log(`   merkleRoot: ${claimParams.merkleRoot}`);
  console.log(`   proof: [${claimParams.proof.length} elements]`);

  if (dryRun) {
    console.log("\n   DRY RUN — not submitting transaction.");
    console.log("   Set DRY_RUN=false to submit.");
    return;
  }

  console.log("\n   Submitting claimMessageWithProof on L1...");

  // Estimate gas first
  const gasEstimate = await l1Public.estimateContractGas({
    address: L1_LINEA_ROLLUP,
    abi: L1_LINEA_ROLLUP_ABI,
    functionName: "claimMessageWithProof",
    args: [claimParams],
    account: account.address,
  });
  console.log(`   Estimated gas: ${gasEstimate}`);

  const claimTx = await l1Wallet.writeContract({
    address: L1_LINEA_ROLLUP,
    abi: L1_LINEA_ROLLUP_ABI,
    functionName: "claimMessageWithProof",
    args: [claimParams],
    gas: (gasEstimate * 120n) / 100n, // 20% buffer
  });

  console.log(`   L1 claim tx: ${claimTx}`);
  const receipt = await l1Public.waitForTransactionReceipt({ hash: claimTx });
  console.log(`   Status: ${receipt.status}`);
  console.log(`   Gas used: ${receipt.gasUsed}`);
  console.log("\n   Withdrawal claimed successfully!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
