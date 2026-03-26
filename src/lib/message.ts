import {
  decodeEventLog,
  keccak256,
  type Address,
  type Hex,
  type PublicClient,
  parseAbiItem,
} from "viem";
import {
  L2_MESSAGE_SERVICE,
  L2_MESSAGE_SERVICE_ABI,
  L1_LINEA_ROLLUP,
  L1_LINEA_ROLLUP_ABI,
} from "../config.js";

// ----- Types -----

export interface MessageSentEvent {
  from: Address;
  to: Address;
  fee: bigint;
  value: bigint;
  nonce: bigint;
  calldata: Hex;
  messageHash: Hex;
  blockNumber: bigint;
  transactionHash: Hex;
}

// ----- Extract MessageSent from L2 tx receipt -----

export async function getMessageSentFromTx(
  l2Client: PublicClient,
  txHash: Hex,
): Promise<MessageSentEvent> {
  const receipt = await l2Client.getTransactionReceipt({ hash: txHash });
  if (receipt.status !== "success") {
    throw new Error(`L2 transaction ${txHash} failed`);
  }

  // Filter logs from L2 Message Service, decode as MessageSent, take the last one
  const decoded = receipt.logs
    .filter((l) => l.address.toLowerCase() === L2_MESSAGE_SERVICE.toLowerCase())
    .reverse()
    .map((l) => {
      try {
        return {
          ...decodeEventLog({ abi: L2_MESSAGE_SERVICE_ABI, data: l.data, topics: l.topics }),
          messageHash: l.topics[3]! as Hex, // _messageHash is the 3rd indexed param
        };
      } catch {
        return null;
      }
    })
    .find((l) => l?.eventName === "MessageSent");

  if (!decoded) {
    throw new Error("No MessageSent event found in transaction");
  }

  return {
    from: decoded.args._from as Address,
    to: decoded.args._to as Address,
    fee: decoded.args._fee as bigint,
    value: decoded.args._value as bigint,
    nonce: decoded.args._nonce as bigint,
    calldata: decoded.args._calldata as Hex,
    messageHash: decoded.messageHash,
    blockNumber: receipt.blockNumber,
    transactionHash: txHash,
  };
}

// ----- Check if L2 block is finalized on L1 -----

export async function isL2BlockFinalized(
  l1Client: PublicClient,
  l2BlockNumber: bigint,
): Promise<boolean> {
  const currentFinalized = await l1Client.readContract({
    address: L1_LINEA_ROLLUP,
    abi: L1_LINEA_ROLLUP_ABI,
    functionName: "currentL2BlockNumber",
  });
  return l2BlockNumber <= currentFinalized;
}

export async function getCurrentFinalizedL2Block(l1Client: PublicClient): Promise<bigint> {
  return l1Client.readContract({
    address: L1_LINEA_ROLLUP,
    abi: L1_LINEA_ROLLUP_ABI,
    functionName: "currentL2BlockNumber",
  });
}

// ----- Check if message already claimed -----

export async function isMessageClaimed(
  l1Client: PublicClient,
  messageNumber: bigint,
): Promise<boolean> {
  return l1Client.readContract({
    address: L1_LINEA_ROLLUP,
    abi: L1_LINEA_ROLLUP_ABI,
    functionName: "isMessageClaimed",
    args: [messageNumber],
  });
}

// ----- Find the L1 finalization tx that anchored a given L2 block -----

export async function findFinalizationTx(
  l1Client: PublicClient,
  l2BlockNumber: bigint,
): Promise<{ txHash: Hex; l1BlockNumber: bigint } | null> {
  const l1Head = await l1Client.getBlockNumber();

  const MAX_SEARCH_RANGE = 100_000n;
  const CHUNK_SIZE = 10_000n;

  let toBlock = l1Head;
  let fromBlock = l1Head > CHUNK_SIZE ? l1Head - CHUNK_SIZE : 0n;
  const minBlock = l1Head > MAX_SEARCH_RANGE ? l1Head - MAX_SEARCH_RANGE : 0n;

  while (toBlock >= minBlock) {
    if (fromBlock < minBlock) fromBlock = minBlock;

    const logs = await l1Client.getLogs({
      address: L1_LINEA_ROLLUP,
      event: parseAbiItem("event L2MessagingBlockAnchored(uint256 indexed l2Block)"),
      args: { l2Block: l2BlockNumber },
      fromBlock,
      toBlock,
    });

    if (logs.length > 0) {
      const log = logs[0];
      return {
        txHash: log.transactionHash!,
        l1BlockNumber: log.blockNumber!,
      };
    }

    if (fromBlock === minBlock) break;
    toBlock = fromBlock - 1n;
    fromBlock = toBlock > CHUNK_SIZE ? toBlock - CHUNK_SIZE : 0n;
  }

  return null;
}

// ----- Get all MessageSent hashes in a block range on L2 -----

export async function getMessageHashesForBlocks(
  l2Client: PublicClient,
  blocks: bigint[],
): Promise<Hex[]> {
  // Fetch messages only from the specific anchored blocks to avoid
  // including messages from non-anchored blocks in the range.
  const sorted = [...blocks].sort((a, b) => (a < b ? -1 : 1));
  const fromBlock = sorted[0];
  const toBlock = sorted[sorted.length - 1];

  const logs = await l2Client.getLogs({
    address: L2_MESSAGE_SERVICE,
    event: parseAbiItem(
      "event MessageSent(address indexed _from, address indexed _to, uint256 _fee, uint256 _value, uint256 _nonce, bytes _calldata, bytes32 indexed _messageHash)",
    ),
    fromBlock,
    toBlock,
  });

  // Filter to only messages from anchored blocks
  const blockSet = new Set(blocks.map((b) => b.toString()));
  const filtered = logs.filter((log) => blockSet.has(log.blockNumber.toString()));

  return filtered.map((log) => {
    const hash = log.topics[3];
    if (!hash) throw new Error(`MessageSent log missing messageHash topic at block ${log.blockNumber}`);
    return hash as Hex;
  });
}

// ----- Get finalization details from L1 tx receipt -----

export interface FinalizationDetails {
  merkleRoots: { root: Hex; treeDepth: number }[];
  anchoredL2Blocks: bigint[];
}

export async function getFinalizationDetails(
  l1Client: PublicClient,
  l1TxHash: Hex,
): Promise<FinalizationDetails> {
  const receipt = await l1Client.getTransactionReceipt({ hash: l1TxHash });

  const merkleRootTopic = keccak256(
    new TextEncoder().encode("L2MerkleRootAdded(bytes32,uint256)"),
  ) as Hex;
  const anchoredBlockTopic = keccak256(
    new TextEncoder().encode("L2MessagingBlockAnchored(uint256)"),
  ) as Hex;

  const merkleRoots: { root: Hex; treeDepth: number }[] = [];
  const anchoredL2Blocks: bigint[] = [];

  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== L1_LINEA_ROLLUP.toLowerCase()) continue;

    if (log.topics[0] === merkleRootTopic) {
      merkleRoots.push({
        root: log.topics[1] as Hex,
        treeDepth: Number(BigInt(log.topics[2] as Hex)),
      });
    }

    if (log.topics[0] === anchoredBlockTopic) {
      anchoredL2Blocks.push(BigInt(log.topics[1] as Hex));
    }
  }

  return { merkleRoots, anchoredL2Blocks };
}
