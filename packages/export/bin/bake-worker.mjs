// A worker thread of the `crag` command: it is handed shares of a bake (core's bakeShare()) and hands back each
// one's answer. Started by crag.mjs, several at once, so that an export uses the machine's cores.
import { parentPort } from 'node:worker_threads';
import { bakeShare } from '@crag/core';

parentPort.on('message', ({ id, task }) => {
  try {
    const part = bakeShare(task);
    parentPort.postMessage({ id, part }, [part.colour.buffer, part.normal.buffer, part.orm.buffer, part.foot.buffer, part.lift.buffer]);
  } catch (e) { parentPort.postMessage({ id, error: e instanceof Error ? e.message : String(e) }); }
});
