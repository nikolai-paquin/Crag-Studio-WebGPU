// A worker of the build worker: it is handed shares of a bake (core's bakeShare()) and hands back each one's
// answer, its arrays handed over and not copied. The build worker starts several, so a full build uses the
// machine's cores.
import { bakeShare, type BakeTask } from '@crag/core';

const scope = self as unknown as { postMessage(message: unknown, transfer: Transferable[]): void; onmessage: ((e: MessageEvent<{ id: number; task: BakeTask }>) => void) | null };
scope.onmessage = (e) => {
  try {
    const part = bakeShare(e.data.task);
    scope.postMessage({ id: e.data.id, part }, [part.colour.buffer, part.normal.buffer, part.orm.buffer, part.foot.buffer, part.lift.buffer] as ArrayBuffer[]);
  } catch (err) { scope.postMessage({ id: e.data.id, error: err instanceof Error ? err.message : String(err) }, []); }
};
