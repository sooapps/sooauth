import { useEffect, useState } from "react";
import { useApp, useI18n } from "./context";
import { Button, Card, DOCS_URL } from "./ui";

// Bump RELEASE when there is a new announcement. Owners who dismissed an
// older one see the new card and "New" badges again.
const RELEASE = "2026-12-access";
const STORAGE_KEY = "sooauth.whatsNew";
const EVENT = "sooauth:whats-new";

// Sidebar sections that get a "New" badge until the card is dismissed.
export const whatsNewSections = new Set(["sign-in", "users"]);

function readSeen() {
  try {
    return localStorage.getItem(STORAGE_KEY) === RELEASE;
  } catch {
    return false;
  }
}

export function useWhatsNewSeen(): [boolean, () => void] {
  const [seen, setSeen] = useState(readSeen);
  useEffect(() => {
    const sync = () => setSeen(readSeen());
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const dismiss = () => {
    try {
      localStorage.setItem(STORAGE_KEY, RELEASE);
    } catch {
      // Private mode: the card just comes back next visit.
    }
    window.dispatchEvent(new Event(EVENT));
  };
  return [seen, dismiss];
}

export function WhatsNewCard() {
  const { tr } = useI18n();
  const { go } = useApp();
  const [seen, dismiss] = useWhatsNewSeen();
  if (seen) return null;
  return (
    <Card
      className="whats-new"
      title={tr("whatsNew.title")}
      description={tr("whatsNew.desc")}
      actions={<Button small onClick={dismiss}>{tr("whatsNew.dismiss")}</Button>}
    >
      <ul className="whats-new-list">
        <li>
          <strong>{tr("whatsNew.signUpTitle")}</strong>
          <span>{tr("whatsNew.signUpBody")}</span>
          <div className="whats-new-actions">
            <Button small onClick={() => go("sign-in")}>{tr("whatsNew.openSignIn")}</Button>
            <Button small onClick={() => go("users")}>{tr("whatsNew.openUsers")}</Button>
          </div>
        </li>
        <li>
          <strong>{tr("whatsNew.signInTitle")}</strong>
          <span>{tr("whatsNew.signInBody")}</span>
        </li>
        <li>
          <strong>{tr("whatsNew.passkeyTitle")}</strong>
          <span>{tr("whatsNew.passkeyBody")}</span>
        </li>
      </ul>
      <a className="whats-new-link" href={`${DOCS_URL}/whats-new`} target="_blank" rel="noreferrer">{tr("whatsNew.docs")} ↗</a>
    </Card>
  );
}
