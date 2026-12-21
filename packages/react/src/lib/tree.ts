import type { Observation } from "@barnacle/core/client";

type Node = Pick<Observation, "id" | "parentObservationId" | "startTime">;

export type TreeNode<O extends Node = Observation> = {
	observation: O;
	children: TreeNode<O>[];
	depth: number;
};

/**
 * Builds the observation tree. An observation whose parent did not arrive is
 * a root. Siblings sort by start time.
 */
export function buildTree<O extends Node>(observations: O[]): TreeNode<O>[] {
	const nodes = new Map<string, TreeNode<O>>();
	for (const observation of observations)
		nodes.set(observation.id, { observation, children: [], depth: 0 });
	const roots: TreeNode<O>[] = [];
	for (const node of nodes.values()) {
		const parentId = node.observation.parentObservationId;
		const parent = parentId ? nodes.get(parentId) : undefined;
		if (parent && parent !== node) parent.children.push(node);
		else roots.push(node);
	}
	const byStart = (a: TreeNode<O>, b: TreeNode<O>) =>
		a.observation.startTime.localeCompare(b.observation.startTime) ||
		a.observation.id.localeCompare(b.observation.id);
	const visit = (list: TreeNode<O>[], depth: number, seen: Set<string>) => {
		list.sort(byStart);
		for (const node of list) {
			if (seen.has(node.observation.id)) continue;
			seen.add(node.observation.id);
			node.depth = depth;
			visit(node.children, depth + 1, seen);
		}
	};
	visit(roots, 0, new Set());
	return roots;
}

/** Flattens the tree in display order and skips the children of collapsed nodes. */
export function flattenTree(
	roots: TreeNode[],
	collapsed: Set<string>,
): TreeNode[] {
	const out: TreeNode[] = [];
	const walk = (list: TreeNode[]) => {
		for (const node of list) {
			out.push(node);
			if (!collapsed.has(node.observation.id)) walk(node.children);
		}
	};
	walk(roots);
	return out;
}
