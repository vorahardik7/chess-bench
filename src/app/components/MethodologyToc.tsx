'use client';

import { useEffect, useState } from 'react';

export type TocItem = { id: string; index: string; title: string };

/** Sticky section index for the methodology page; highlights the section being read. */
export default function MethodologyToc({ items }: { items: TocItem[] }) {
  const [active, setActive] = useState(items[0]?.id ?? '');

  useEffect(() => {
    const sections = items
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => el !== null);
    if (sections.length === 0) return;

    // A section is "current" once its top passes the upper third of the viewport.
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: '-15% 0px -70% 0px' }
    );
    sections.forEach((section) => observer.observe(section));

    // The last section is too short to ever reach the trigger band; claim it at the page bottom.
    const onScroll = () => {
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      if (atBottom) setActive(items[items.length - 1].id);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
    };
  }, [items]);

  return (
    <nav aria-label="On this page" className="sticky top-8 py-2 lg:py-0">
      <select
        aria-label="Jump to section"
        value={active}
        onChange={event => {
          setActive(event.target.value);
          window.location.hash = event.target.value;
        }}
        className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm lg:hidden"
      >
        {items.map(item => <option key={item.id} value={item.id}>{item.index} · {item.title}</option>)}
      </select>
      <p className="mb-3 hidden px-3 text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-tertiary)] lg:block">On this page</p>
      <ol className="hidden space-y-1 lg:block">
        {items.map((item) => {
          const current = item.id === active;
          return (
            <li key={item.id}>
              <a
                href={`#${item.id}`}
                onClick={() => setActive(item.id)}
                aria-current={current ? 'location' : undefined}
                className={`flex items-baseline gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  current
                    ? 'bg-[var(--accent-light)] text-[var(--accent-strong)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span
                  className={`font-mono text-xs tabular-nums ${current ? 'text-[var(--accent)]' : 'text-[var(--text-tertiary)]'}`}
                >
                  {item.index}
                </span>
                {item.title}
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
