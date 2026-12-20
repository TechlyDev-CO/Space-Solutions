import { useEffect, useState } from "react";
import { getBackend } from "./backend";
import { listMembers } from "./api";
import { btnPrimary, btnQuiet } from "./ui/cls";

export function Team({ shopId, saving }: { shopId: string; saving: boolean }) {
  const backend = getBackend();
  const [role, setRole] = useState("member");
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
    Promise.all([
      backend.auth.getSession(),
      backend.from("businesses").select("id,name,owner_id"),
      listMembers(shopId),
    ])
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
          ? "Add " +
              id +
              (role === "admin"
                ? " as an administrator with access to all non-private projects and their costs?"
                : " as a designer with access to company projects and costs?")
          : "Remove " + id + " from this shop?",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      const table = backend.from("memberships");
      const result = add
        ? await backend.rpc("invite_shop_member", { bid: Number(shopId), account: id, member_role: role })
        : await table.delete().eq("business_id", Number(shopId)).eq("user_id", id).in("role", ["member", "admin"]);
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
        Owners manage shop membership. Administrators manage non-private projects. Designers see the client list,
        company projects and projects shared with them, including costs. Use Work to assign a specific task to a
        worker or installer without adding them here. Share a view or invite feedback from Design.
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
              Verified email or account ID
              <input required name="id" autoComplete="off" placeholder="Existing account only" />
            </label>
            <label>
              Role
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="member">Designer</option>
                <option value="admin">Administrator</option>
              </select>
            </label>
            <button className={btnPrimary} disabled={busy}>
              Invite {role === "admin" ? "administrator" : "designer"}
            </button>
            <p className="text-sm text-mute">This grants access immediately. No invitation email is sent.</p>
          </form>
          {members.map((m) => (
            <div key={m.userId} className="flex items-center justify-between gap-3 border-t py-2">
              <span className="break-all">
                {m.role === "owner" ? "Owner" : m.role === "admin" ? "Administrator" : "Designer"} · {m.userId}
              </span>
              {m.role !== "owner" && (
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
