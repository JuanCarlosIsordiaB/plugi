import Image from "next/image";
import { MexicoStatisticsLink } from "./AppHeader";
import styles from "./home.module.css";

/** Static first paint while the map screen loads in the browser. */
export function HomeFallback() {
  return (
    <div className={styles.home} aria-busy="true">
      <div className={styles.fallbackMap} />
      <header className={styles.header}>
        <div className={styles.headerBar}>
          <span className={styles.brand}>
            <Image className={styles.brandMark} src="/mascot/mascot.png" alt="" width={34} height={34} unoptimized />
            <span className={styles.brandName}>Plugi</span>
          </span>
          <MexicoStatisticsLink />
        </div>
      </header>
    </div>
  );
}
