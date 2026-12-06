// Explicit import: this file is outside *.spec.ts, so the app build (no vitest globals) checks it too.
import { afterAll, beforeAll } from 'vitest';

/**
 * jsdom lacks showModal and close on <dialog>. These stand-ins only toggle `open` (close also fires
 * `close`, as the browser does). Playwright exercises the native focus and inert behavior.
 */
export function provideTestDialog(): void {
  const prototype = HTMLDialogElement.prototype;
  const stubs: Record<'showModal' | 'close', (this: HTMLDialogElement) => void> = {
    showModal() {
      this.open = true;
    },
    close() {
      if (this.open) {
        this.open = false;
        this.dispatchEvent(new Event('close'));
      }
    },
  };
  const missing = (Object.keys(stubs) as (keyof typeof stubs)[]).filter(
    (name) => !Object.getOwnPropertyDescriptor(prototype, name),
  );
  beforeAll(() => {
    for (const name of missing) {
      Object.defineProperty(prototype, name, { configurable: true, value: stubs[name] });
    }
  });
  afterAll(() => {
    for (const name of missing) {
      Reflect.deleteProperty(prototype, name);
    }
  });
}
