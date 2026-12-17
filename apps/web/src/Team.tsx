import { useEffect, useState } from "react";
import { getBackend } from "./backend";
import { listMembers } from "./api";
import { btnPrimary, btnQuiet } from "./ui/cls";

export function Team({ shopId, saving }: { shopId: string; saving: boolean }) {
  const backend = getBackend();
  const [shops, setShops] = useState<Array<{ id: number; name: string; owner_id: string }>>([]);
  const [members, setMembers] = useState<Array<{ userId: string; role: string }>>([]);
  const [me, setMe] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const current = shops.find((shop) => String(shop.id) === shopId);
  const owner = !!me && me === current?.owner_id;
  useEffect(() => {
    if (!backend) return;
    let cancel = false;
    Promise.all([backend.auth.getSession(), backend.from("businesses").select("id,name,owner_id"), listMembers(shopId)])
      .then(([session, rows, team]) => {
        if (cancel) return;
        if (rows.error) throw Error();
        setShops((rows.data ?? []) as typeof shops);
        setMembers(team);
        setMe(session.data?.session?.user.id ?? "");
      })
      .catch(() => setError("Could not load your team."));
    return () => {
      cancel = true;
    };
  }, [backend, shopId]);
  async function membership(id: string, add: boolean) {
    if (!backend || !owner || !id || id === me) return;
    if (
      !window.confirm(
        add
          ? "Give " + id + " access to all clients, projects and costs in this shop?"
          : "Remove " + id + " from this shop?",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      const table = backend.from("memberships");
      const result = add
        ? await table.insert({ business_id: Number(shopId), user_id: id, role: "member" })
        : await table.delete().eq("business_id", Number(shopId)).eq("user_id", id).eq("role", "member");
      if (result.error) throw Error();
      setMembers(await listMembers(shopId));
    } catch {
      setError("Could not change access. Check that the account ID exists and is not already a member.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="studio-panel studio-form max-w-2xl">
      <h2 className="text-xl font-semibold">Shop access</h2>
      {!backend && <p>Sign in to a hosted shop to manage members. This sample stays on this device.</p>}
      {error && <p role="alert">{error}</p>}
      {shops.length > 1 && (
        <label>
          Active shop
          <select
            disabled={saving || busy}
            value={shopId}
            onChange={(event) => {
              sessionStorage.setItem("cabinet-studio-active-shop", event.target.value);
              localStorage.removeItem("cabinet-studio-claude-chat");
              location.reload();
            }}
          >
            {shops.map((shop) => (
              <option key={shop.id} value={shop.id}>
                {shop.name} · {shop.id}
              </option>
            ))}
          </select>
        </label>
      )}
      {me && <p className="break-all">Your account ID · {me}</p>}
      <p>
        Owners manage shop settings, materials and membership. Designers can edit all clients and projects and see internal
        costs. Use Work to assign a specific task to a worker or installer without adding them here.
        Share a view or invite feedback from Design.
      </p>
      {owner && (
        <>
          <form
            className="studio-form"
            onSubmit={(event) => {
              event.preventDefault();
              void membership(String(new FormData(event.currentTarget).get("id")).trim(), true);
            }}
          >
            <label>
              Existing designer’s account ID
              <input required name="id" autoComplete="off" placeholder="From their Shop → Team screen" />
            </label>
            <button className={btnPrimary} disabled={busy}>
              Add designer
            </button>
          </form>
          {members.map((m) => (
            <div key={m.userId} className="flex items-center justify-between gap-3 border-t py-2">
              <span className="break-all">
                {m.role === "owner" ? "Owner" : "Designer"} · {m.userId}
              </span>
              {m.role === "member" && (
                <button className={btnQuiet} disabled={busy} onClick={() => void membership(m.userId, false)}>
                  Remove
                </button>
              )}
            </div>
          ))}
        </>
      )}
    </section>
  );
}
