import { useMemo, useState } from "react";
import { post, request, type Data } from "../../api";
import { useApp, useI18n } from "../../context";
import { Button, Card, ConfirmDialog, CopyField, Empty, Field, Loading, Modal, OptionCards, useLoad } from "../../ui";

type CreateMethod = "code" | "password";

// CreateUserDialog adds an end user from the dashboard: either email-only
// (signs in with a 6-digit email code) or with a generated password that is
// shown exactly once.
function CreateUserDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { tr } = useI18n();
  const [email, setEmail] = useState("");
  const [method, setMethod] = useState<CreateMethod>("code");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<Data | null>(null);

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await post("/users", { email: email.trim(), method });
      setCreated(res);
      onCreated();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return (
      <Modal title={tr("users.createdTitle")} onClose={onClose} footer={<Button primary onClick={onClose}>{tr("common.done")}</Button>}>
        <div className="stack">
          <p>{tr(created.method === "password" ? "users.createdPassword" : "users.createdCode", { email: created.email })}</p>
          {created.password && <CopyField label={tr("users.generatedPassword")} value={created.password} />}
          {created.password && <p className="subtle">{tr("users.passwordOnce")}</p>}
          {created.warning && <div className="notice">{tr(`users.warn.${created.warning}`)}</div>}
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title={tr("users.createTitle")}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{tr("common.cancel")}</Button>
          <Button primary onClick={submit} disabled={busy || !email.includes("@")}>{busy ? tr("common.saving") : tr("users.createConfirm")}</Button>
        </>
      }
    >
      <div className="stack">
        <Field label={tr("users.email")} type="email" value={email} onChange={setEmail} placeholder="name@example.com" />
        <OptionCards<CreateMethod>
          name="create_method"
          value={method}
          onChange={setMethod}
          options={[
            { value: "code", title: tr("users.methodCode"), desc: tr("users.methodCodeDesc") },
            { value: "password", title: tr("users.methodPassword"), desc: tr("users.methodPasswordDesc") },
          ]}
        />
        {error && <div className="notice">{error}</div>}
      </div>
    </Modal>
  );
}

function displayName(u: Data) {
  return u.email || u.username || u.phone || "—";
}

export default function Users() {
  const { tr } = useI18n();
  const { notify, go } = useApp();
  const [data, setData, reload] = useLoad<Data>(() => request("/users"));
  const [query, setQuery] = useState("");
  const [deleting, setDeleting] = useState<Data | null>(null);
  const [resetting, setResetting] = useState<Data | null>(null);
  const [creating, setCreating] = useState(false);
  const users: Data[] = data?.users || [];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => [u.email, u.username, u.phone].some((v) => String(v || "").toLowerCase().includes(q)));
  }, [users, query]);
  if (!data) return <Loading />;

  const toggleDisabled = async (u: Data) => {
    try {
      await post(`/users/${u.id}/${u.disabled ? "enable" : "disable"}`);
      notify(u.disabled ? tr("users.enabled") : tr("users.disabledMsg"));
      setData({ ...data, users: users.map((item) => (item.id === u.id ? { ...item, disabled: !item.disabled } : item)) });
    } catch (e) {
      notify((e as Error).message);
    }
  };

  return (
    <Card
      title={tr("users.title", { n: users.length })}
      description={tr("users.desc")}
      actions={
        <div className="toolbar-actions">
          {users.length > 0 && <input className="search" type="search" value={query} placeholder={tr("users.search")} onChange={(e) => setQuery(e.target.value)} />}
          <Button primary small onClick={() => setCreating(true)}>{tr("users.add")}</Button>
        </div>
      }
    >
      {users.length === 0 ? (
        <Empty text={tr("users.empty")}>
          <Button primary onClick={() => go("test")}>{tr("users.emptyCta")}</Button>
        </Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>{[tr("users.col.user"), tr("users.col.method"), tr("users.col.verified"), tr("users.col.mfa"), tr("users.col.status"), tr("users.col.joined"), ""].map((h, i) => <th key={h || `h${i}`}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {filtered.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{displayName(u)}</strong>
                    {u.email && (u.username || u.phone) && (
                      <div className="subtle">{u.username && <span>@{u.username} </span>}{u.phone && <span>{u.phone}</span>}</div>
                    )}
                  </td>
                  <td>{u.signup_method || "—"}</td>
                  <td>{u.email_verified || u.phone_verified ? tr("common.yes") : tr("common.no")}</td>
                  <td>{u.mfa_enabled ? <span className="status on">{tr("users.mfaOn")}</span> : <span className="status off">{tr("users.mfaOff")}</span>}</td>
                  <td>{u.disabled ? <span className="status off">{tr("common.disabled")}</span> : <span className="status on">{tr("common.active")}</span>}</td>
                  <td>{new Date(u.created_at).toLocaleDateString()}</td>
                  <td>
                    <div className="row-actions">
                      <Button small onClick={() => toggleDisabled(u)}>{u.disabled ? tr("common.enable") : tr("common.disable")}</Button>
                      {u.mfa_enabled && <Button small onClick={() => setResetting(u)}>{tr("users.resetMfa")}</Button>}
                      <Button small danger onClick={() => setDeleting(u)}>{tr("common.delete")}</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && <CreateUserDialog onClose={() => setCreating(false)} onCreated={reload} />}
      {deleting && (
        <ConfirmDialog
          title={tr("users.deleteTitle")}
          body={<><p>{tr("users.deleteBody", { user: displayName(deleting) })}</p><p className="subtle">{tr("users.deleteVsDisable")}</p></>}
          confirmLabel={tr("users.deleteConfirm")}
          confirmText={displayName(deleting)}
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            try {
              await request(`/users/${deleting.id}`, { method: "DELETE" });
              notify(tr("users.deleted"));
              reload();
            } catch (e) {
              notify((e as Error).message);
            }
          }}
        />
      )}
      {resetting && (
        <ConfirmDialog
          title={tr("users.resetMfaTitle")}
          body={tr("users.resetMfaBody", { user: displayName(resetting) })}
          confirmLabel={tr("users.resetMfa")}
          onClose={() => setResetting(null)}
          onConfirm={async () => {
            try {
              await post(`/users/${resetting.id}/mfa/reset`);
              notify(tr("users.mfaResetDone"));
              reload();
            } catch (e) {
              notify((e as Error).message);
            }
          }}
        />
      )}
    </Card>
  );
}
