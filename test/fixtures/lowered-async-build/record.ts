// What the scenario's global `Promise` saw: the unhandled rejections it
// reported, and each call of its `then` on a value that isn't one of its
// instances (the library must make none).
export const unhandled: string[] = [];
export const counts = { nonInstanceThenCalls: 0 };

// Called once the scenario has installed its global `Promise`. zone.js
// reports an unhandled rejection of its own Promises only to the
// 'unhandledRejection' listeners added after it loaded, so the listener is
// added here. Without RECORD_UNHANDLED there is no listener, so an
// unhandled rejection ends the process under --unhandled-rejections=throw.
export function globalPromiseInstalled(): void {
  if (process.env.RECORD_UNHANDLED === '1') {
    process.on('unhandledRejection', (reason: any) => {
      unhandled.push(String(reason?.message ?? reason));
    });
  }
  const GlobalPromise = globalThis.Promise;
  const then = GlobalPromise.prototype.then;
  GlobalPromise.prototype.then = function (this: unknown, ...args: any[]) {
    if (!(this instanceof GlobalPromise)) {
      counts.nonInstanceThenCalls++;
    }
    return then.apply(this, args as Parameters<typeof then>);
  } as typeof then;
}
