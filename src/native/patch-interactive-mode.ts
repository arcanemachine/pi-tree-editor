import { probeInteractiveModule, probeRuntimeMode } from "./compatibility.js";
import { reportHookFailure, setActiveMode } from "./patch-state.js";

const PATCHED = "__piTreeEditorInteractivePatched";
const ORIGINALS = Symbol.for(
  "arcanemachine.pi-tree-editor.interactive-originals",
);

type ShowTreeSelector = (this: unknown, ...args: unknown[]) => unknown;

// /reload re-imports the extension, so wrappers are rebuilt from the native
// method rather than left over from the previous module instance.
function interactiveOriginals(
  prototype: Record<string | symbol, any>,
): ShowTreeSelector | undefined {
  const stored = prototype[ORIGINALS];
  if (typeof stored === "function") return stored as ShowTreeSelector;
  const original = prototype.showTreeSelector;
  if (typeof original !== "function") return undefined;
  prototype[ORIGINALS] = original;
  return original as ShowTreeSelector;
}

export function patchInteractiveMode(module: Record<string, unknown>): boolean {
  const constructor = module.InteractiveMode as
    | { prototype?: Record<string | symbol, any> }
    | undefined;
  const prototype = constructor?.prototype;
  const reason = probeInteractiveModule(module);
  if (reason || !prototype) {
    reportHookFailure(reason ?? "InteractiveMode prototype is unavailable");
    return false;
  }
  const original = interactiveOriginals(prototype);
  if (typeof original !== "function") {
    reportHookFailure("InteractiveMode.showTreeSelector is unavailable");
    return false;
  }
  prototype.showTreeSelector = function (
    this: Record<string, unknown>,
    ...args: unknown[]
  ): unknown {
    const mode = this as Record<string, unknown>;
    setActiveMode(mode);
    const runtimeReason = probeRuntimeMode(mode);
    if (runtimeReason) reportHookFailure(runtimeReason);
    return original.apply(this, args);
  };
  prototype[PATCHED] = true;
  return true;
}
