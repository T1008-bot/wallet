import { useEffect, useRef, useState } from "react";
import { Icon } from "./ui";

const THRESHOLD = 80;

/**
 * Tirer la page vers le bas depuis le haut → recharge l'application
 * (et récupère la dernière version publiée). Indispensable une fois l'app
 * installée sur l'écran d'accueil, où le geste natif du navigateur n'existe pas.
 */
export function PullToRefresh() {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const start = useRef<number | null>(null);
  const pullRef = useRef(0);

  useEffect(() => {
    const blocked = () => document.body.style.overflow === "hidden"; // une fenêtre est ouverte

    const onStart = (e: TouchEvent) => {
      if (refreshing || blocked() || window.scrollY > 0) return (start.current = null);
      start.current = e.touches[0].clientY;
    };
    const onMove = (e: TouchEvent) => {
      if (start.current === null) return;
      const dy = e.touches[0].clientY - start.current;
      if (dy <= 0 || window.scrollY > 0) {
        pullRef.current = 0;
        setPull(0);
        return;
      }
      const eased = Math.min(130, dy * 0.5);
      pullRef.current = eased;
      setPull(eased);
      if (e.cancelable) e.preventDefault();
    };
    const onEnd = async () => {
      if (start.current === null) return;
      start.current = null;
      if (pullRef.current >= THRESHOLD) {
        setRefreshing(true);
        setPull(THRESHOLD);
        try {
          const reg = await navigator.serviceWorker?.getRegistration();
          await reg?.update();
        } catch {
          /* hors-ligne : on recharge quand même */
        }
        window.location.reload();
      } else {
        pullRef.current = 0;
        setPull(0);
      }
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [refreshing]);

  if (pull === 0 && !refreshing) return null;
  const ready = pull >= THRESHOLD;
  return (
    <div className="ptr" style={{ transform: `translate(-50%, ${pull - 44}px)`, opacity: Math.min(1, pull / 50) }}>
      <span className={refreshing ? "ptr-icon spin" : "ptr-icon"} style={{ transform: refreshing ? undefined : `rotate(${pull * 3}deg)` }}>
        <Icon name="repeat" size={18} />
      </span>
      <span>{refreshing ? "Actualisation…" : ready ? "Relâche pour actualiser" : "Tire pour actualiser"}</span>
    </div>
  );
}
