import { keccak256, encodePacked, type Hex } from "viem";

const ZERO_HASH = "0x0000000000000000000000000000000000000000000000000000000000000000" as Hex;

/**
 * Sparse Merkle Tree for Linea L2->L1 message proof generation.
 *
 * Mirrors the on-chain SparseMerkleTreeVerifier.sol logic:
 * - Leaves are message hashes inserted at sequential indices
 * - Empty leaves are ZERO_HASH
 * - Internal nodes: keccak256(left || right)
 * - Proof is leaf-to-root sibling array
 */
export class SparseMerkleTree {
  private depth: number;
  private leaves: Hex[];
  private layers: Hex[][];

  constructor(depth: number, leaves: Hex[]) {
    const maxLeaves = 2 ** depth;
    if (leaves.length > maxLeaves) {
      throw new Error(`Too many leaves (${leaves.length}) for depth ${depth} (max ${maxLeaves})`);
    }

    this.depth = depth;
    // Pad leaves to full tree size with zero hashes
    this.leaves = [...leaves];
    while (this.leaves.length < maxLeaves) {
      this.leaves.push(ZERO_HASH);
    }

    this.layers = this.buildTree();
  }

  private buildTree(): Hex[][] {
    const layers: Hex[][] = [this.leaves];

    let currentLayer = this.leaves;
    for (let i = 0; i < this.depth; i++) {
      const nextLayer: Hex[] = [];
      for (let j = 0; j < currentLayer.length; j += 2) {
        const left = currentLayer[j];
        const right = currentLayer[j + 1];
        nextLayer.push(hashPair(left, right));
      }
      layers.push(nextLayer);
      currentLayer = nextLayer;
    }

    return layers;
  }

  getRoot(): Hex {
    return this.layers[this.layers.length - 1][0];
  }

  getProof(leafIndex: number): Hex[] {
    if (leafIndex < 0 || leafIndex >= this.leaves.length) {
      throw new Error(`Leaf index ${leafIndex} out of range`);
    }

    const proof: Hex[] = [];
    let idx = leafIndex;

    for (let i = 0; i < this.depth; i++) {
      const siblingIdx = idx % 2 === 0 ? idx + 1 : idx - 1;
      proof.push(this.layers[i][siblingIdx]);
      idx = Math.floor(idx / 2);
    }

    return proof;
  }
}

function hashPair(left: Hex, right: Hex): Hex {
  return keccak256(encodePacked(["bytes32", "bytes32"], [left, right]));
}

/**
 * Verify a Merkle proof (mirrors on-chain SparseMerkleTreeVerifier.sol).
 */
export function verifyProof(
  leaf: Hex,
  proof: Hex[],
  leafIndex: number,
  root: Hex,
): boolean {
  let node = leaf;
  for (let height = 0; height < proof.length; height++) {
    if ((leafIndex >> height) & 1) {
      node = hashPair(proof[height], node);
    } else {
      node = hashPair(node, proof[height]);
    }
  }
  return node === root;
}
