import "dotenv/config";
import { defineChain } from "viem";
import { mainnet } from "viem/chains";

// ----- Chain definitions -----

export const linea = defineChain({
  id: 59144,
  name: "Linea",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: [process.env.L2_RPC_URL || "https://rpc.linea.build"] },
  },
  blockExplorers: {
    default: { name: "LineaScan", url: "https://lineascan.build" },
  },
});

export const l1Chain = {
  ...mainnet,
  rpcUrls: {
    ...mainnet.rpcUrls,
    default: {
      http: [process.env.L1_RPC_URL || "https://1rpc.io/eth"],
    },
  },
};

// ----- Contract addresses -----

export const L2_TOKEN_BRIDGE = "0x353012dc4a9A6cF55c941bADC267f82004A8ceB9" as const;
export const L2_MESSAGE_SERVICE = "0x508Ca82Df566dCD1B0DE8296e70a96332cD644ec" as const;
export const L1_LINEA_ROLLUP = "0xd19d4B5d358258f05D7B411E21A1460D11B0876F" as const;
export const L1_TOKEN_BRIDGE = "0x051F1D88f0aF5763fB888eC4378b4D8B29ea3319" as const;

// ----- Known tokens -----

export const TOKENS = {
  COMP: {
    l2: "0x0ECE76334Fb560f2b1a49A60e38Cf726B02203f0" as const,
    l1: "0xc00e94Cb662C3520282E6f5717214004A7f26888" as const,
    decimals: 18,
  },
  WSTETH: {
    l2: "0xB5beDd42000b71FddE22D3eE8a79Bd49A568fC8F" as const,
    l1: "0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0" as const,
    decimals: 18,
  },
} as const;

// ----- ABIs -----

export const ERC20_ABI = [
  {
    type: "function",
    name: "approve",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ type: "bool" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "allowance",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "balanceOf",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "decimals",
    inputs: [],
    outputs: [{ type: "uint8" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "symbol",
    inputs: [],
    outputs: [{ type: "string" }],
    stateMutability: "view",
  },
] as const;

export const L2_TOKEN_BRIDGE_ABI = [
  {
    type: "function",
    name: "bridgeToken",
    inputs: [
      { name: "_token", type: "address" },
      { name: "_amount", type: "uint256" },
      { name: "_recipient", type: "address" },
    ],
    outputs: [],
    stateMutability: "payable",
  },
] as const;

export const L2_MESSAGE_SERVICE_ABI = [
  {
    type: "event",
    name: "MessageSent",
    inputs: [
      { name: "_from", type: "address", indexed: true },
      { name: "_to", type: "address", indexed: true },
      { name: "_fee", type: "uint256", indexed: false },
      { name: "_value", type: "uint256", indexed: false },
      { name: "_nonce", type: "uint256", indexed: false },
      { name: "_calldata", type: "bytes", indexed: false },
      { name: "_messageHash", type: "bytes32", indexed: true },
    ],
  },
  {
    type: "function",
    name: "minimumFeeInWei",
    inputs: [],
    outputs: [{ type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "nextMessageNumber",
    inputs: [],
    outputs: [{ type: "uint256" }],
    stateMutability: "view",
  },
] as const;

export const L1_LINEA_ROLLUP_ABI = [
  {
    type: "function",
    name: "claimMessageWithProof",
    inputs: [
      {
        name: "_params",
        type: "tuple",
        components: [
          { name: "proof", type: "bytes32[]" },
          { name: "messageNumber", type: "uint256" },
          { name: "leafIndex", type: "uint32" },
          { name: "from", type: "address" },
          { name: "to", type: "address" },
          { name: "fee", type: "uint256" },
          { name: "value", type: "uint256" },
          { name: "feeRecipient", type: "address" },
          { name: "merkleRoot", type: "bytes32" },
          { name: "data", type: "bytes" },
        ],
      },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "currentL2BlockNumber",
    inputs: [],
    outputs: [{ type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "stateRootHashes",
    inputs: [{ name: "blockNumber", type: "uint256" }],
    outputs: [{ type: "bytes32" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "isMessageClaimed",
    inputs: [{ name: "_messageNumber", type: "uint256" }],
    outputs: [{ type: "bool" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "l2MerkleRootsDepths",
    inputs: [{ name: "merkleRoot", type: "bytes32" }],
    outputs: [{ type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "event",
    name: "L2MessagingBlockAnchored",
    inputs: [
      { name: "l2Block", type: "uint256", indexed: true },
    ],
  },
  {
    type: "event",
    name: "L2MerkleRootAdded",
    inputs: [
      { name: "l2MerkleRoot", type: "bytes32", indexed: true },
      { name: "treeDepth", type: "uint256", indexed: true },
    ],
  },
  {
    type: "event",
    name: "MessageClaimed",
    inputs: [
      { name: "_messageHash", type: "bytes32", indexed: true },
    ],
  },
] as const;
