import type { ReactNode } from 'react';

/** Remounts on every explorer view change, so the new view fades in under the persistent header. */
export default function ExplorerTemplate({ children }: { children: ReactNode }) {
  return <div className="view-enter flex min-w-0 flex-1 flex-col">{children}</div>;
}
