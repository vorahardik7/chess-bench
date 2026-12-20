import type { ReactNode } from 'react';
import styles from './PageHero.module.css';

/** Large page opening shared by the model pages: eyebrow, title, intro, optional actions and aside. */
export default function PageHero({
  eyebrow,
  title,
  children,
  actions,
  aside,
}: {
  eyebrow: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section className={styles.hero}>
      <div className="min-w-0">
        <div className={styles.eyebrow}>{eyebrow}</div>
        <h1 className={styles.title}>{title}</h1>
        {children && <div className={styles.intro}>{children}</div>}
        {actions && <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm font-medium">{actions}</div>}
      </div>
      {aside}
    </section>
  );
}
