// Where keel-link keeps its state and what it moved aside. No imports, so the bins' launcher can
// name them in a message while nothing else has loaded.

export const LINK_STATE_FILE = ".keel/link-state.json";

/** Where a moved-aside package directory waits, inside the node_modules it came from. */
export const STASH_DIR = ".keel-link";
