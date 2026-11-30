/** Run commands in order, while returning each command's own failure to its caller. */
export function createSerialQueue() {
  let tail: Promise<unknown> = Promise.resolve();

  return {
    enqueue<T>(command: () => Promise<T>): Promise<T> {
      const task = tail.then(command);
      // A failed command must not prevent the next command from running.
      tail = task.catch(() => {});
      return task;
    },
  };
}
