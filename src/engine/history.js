// Undo/redo. Pixel steps swap render targets (no copies). Memory budget in bytes.
export class History {
  constructor(onChange) { this.undoStack = []; this.redoStack = []; this.onChange = onChange; this.budget = 1.2e9; }

  push(entry) {
    for (const e of this.redoStack) e.dispose?.();
    this.redoStack = [];
    this.undoStack.push(entry);
    let mem = this.undoStack.reduce((s, e) => s + (e.mem || 0), 0);
    while ((mem > this.budget || this.undoStack.length > 200) && this.undoStack.length > 1) {
      const e = this.undoStack.shift(); mem -= e.mem || 0; e.dispose?.();
    }
    this.onChange?.();
  }

  undo() { const e = this.undoStack.pop(); if (!e) return; e.undo(); this.redoStack.push(e); this.onChange?.(); return e; }
  redo() { const e = this.redoStack.pop(); if (!e) return; e.redo(); this.undoStack.push(e); this.onChange?.(); return e; }
  clear() { for (const e of [...this.undoStack, ...this.redoStack]) e.dispose?.(); this.undoStack = []; this.redoStack = []; this.onChange?.(); }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
}

// Swap-based pixel entry: `rt` holds the other version of layer[key].
export function pixelEntry(label, layer, key, rt, after) {
  const e = {
    label, layer, key, rt, mem: rt.width * rt.height * 4,
    swap() { const cur = layer[key]; layer[key] = e.rt; e.rt = cur; layer.rev++; after(); },
    undo() { e.swap(); }, redo() { e.swap(); },
    dispose() { e.rt?.dispose(); e.rt = null; },
  };
  return e;
}
