import { Zap } from "lucide-react";
import styles from "./home.module.css";

/** Static first paint while the map screen loads in the browser. */
export function HomeFallback() {
  return (
    <div className={styles.home} aria-busy="true">
      <div className={styles.fallbackMap} />
      <header className={styles.header}>
        <div className={styles.headerBar}>
          <span className={styles.brand}>
            <span className={styles.brandTile} aria-hidden><Zap size={19} strokeWidth={2.2} /></span>
            <span className={styles.brandName}>buscaPila</span>
          </span>
        </div>
      </header>
    </div>
  );
}
