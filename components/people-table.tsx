"use client";

import { useCallback, useEffect, useState } from "react";
import { formatRelativeDay } from "@/components/requests/phone-request-row";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { IconRefresh } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast-provider";

type LimitMode = "DEFAULT" | "CUSTOM" | "UNLIMITED";

type Person = {
  id: string;
  username: string;
  provider: "jellyfin" | "local";
  role: "ADMIN" | "USER";
  lastLoginAt: string | null;
  blockedAt: string | null;
  requestLimitMode: LimitMode;
  requestLimit: number | null;
  totalRequests: number;
  weekRequests: number;
  signedIn: boolean;
  setupAdmin: boolean;
};

type Action =
  | { action: "role"; role: Person["role"] }
  | { action: "block" | "unblock" | "signOut" }
  | { action: "limit"; mode: LimitMode; limit?: number };

const CELL = "block md:table-cell md:px-3 md:py-3 md:align-middle";

const limitText = (person: Person, defaultLimit: number | null) => {
  if (person.requestLimitMode === "UNLIMITED") return "No limit";
  if (person.requestLimitMode === "CUSTOM") return `${person.requestLimit} a week`;
  return person.role === "ADMIN" ? "Default (no limit)" : `Default (${defaultLimit})`;
};

const confirmCopy = ({ person, change }: { person: Person; change: "role" | "block" }) => {
  if (change === "block") {
    return {
      title: `Block ${person.username}?`,
      message: "They'll be signed out now and can't sign in until you unblock them. Their requests stay.",
      confirmLabel: "Block"
    };
  }
  return person.role === "ADMIN"
    ? {
        title: `Make ${person.username} a regular user?`,
        message: "They'll lose access to the admin pages.",
        confirmLabel: "Make user"
      }
    : {
        title: `Make ${person.username} an admin?`,
        message: "They'll be able to manage requests, settings and people.",
        confirmLabel: "Make admin"
      };
};

export function PeopleTable({ currentUserId }: { currentUserId: string }) {
  const toast = useToast();
  const [people, setPeople] = useState<Person[]>([]);
  const [defaultLimit, setDefaultLimit] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<{ person: Person; change: "role" | "block" } | null>(null);
  // A custom limit being typed, by person id
  const [drafts, setDrafts] = useState<Record<string, string | undefined>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/people");
      const payload = (await response.json()) as { error?: string; people?: Person[]; defaultRequestLimit?: number };
      if (!response.ok) throw new Error(payload.error);
      setPeople(payload.people ?? []);
      setDefaultLimit(payload.defaultRequestLimit ?? null);
    } catch (error) {
      toast.error((error as Error).message || "Failed to load people", "People");
    }
    setLoading(false);
  }, [toast]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [load]);

  const update = async (id: string, body: Action, done: string) => {
    setActing(id);
    try {
      const response = await fetch(`/api/people/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const payload = (await response.json()) as { error?: string; person?: Person };
      const { person } = payload;
      if (!response.ok || !person) throw new Error(payload.error);
      setPeople((current) => current.map((item) => (item.id === id ? person : item)));
      if (body.action === "limit") setDrafts((current) => ({ ...current, [id]: undefined }));
      toast.success(done, "People");
    } catch (error) {
      toast.error((error as Error).message || "Failed to update person", "People");
    }
    setActing(null);
  };

  const onConfirm = () => {
    if (!confirming) return;
    const { person, change } = confirming;
    setConfirming(null);

    if (change === "block") {
      void update(person.id, { action: "block" }, `${person.username} is blocked.`);
      return;
    }
    const role = person.role === "ADMIN" ? "USER" : "ADMIN";
    void update(
      person.id,
      { action: "role", role },
      `${person.username} is now ${role === "ADMIN" ? "an admin" : "a regular user"}.`
    );
  };

  return (
    <Card className="space-y-6" aria-busy={loading}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="font-brand text-3xl font-semibold tracking-tight">People</h1>
          <p className="text-sm text-muted">Who can sign in, and how much they can request.</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="btn-ghost w-fit rounded-lg">
          <IconRefresh className="h-4 w-4" />
          {loading ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {loading && !people.length ? (
        <div className="space-y-3" aria-label="Loading people">
          {[1, 2, 3].map((i) => (
            <div key={i} className="skeleton-shimmer h-24 w-full rounded-2xl" />
          ))}
        </div>
      ) : (
        // One table for both sizes: below md each row is laid out as a card
        <table className="block w-full text-left text-sm md:table">
          <thead className="hidden text-xs uppercase tracking-widest text-muted md:table-header-group">
            <tr>
              {["Person", "Role", "Last sign-in", "Requests", "Limit", "Actions"].map((heading) => (
                <th key={heading} scope="col" className="px-3 py-2 font-medium">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="block space-y-3 md:table-row-group">
            {people.map((person) => {
              const busy = acting === person.id;
              const draft = drafts[person.id];
              const mode = draft === undefined ? person.requestLimitMode : "CUSTOM";
              return (
                <tr
                  key={person.id}
                  className="block space-y-2 rounded-2xl border border-[var(--edge)] bg-panel-2/40 p-4 md:table-row md:rounded-none md:border-x-0 md:border-b-0 md:bg-transparent"
                >
                  <td className={CELL}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-text">{person.username}</span>
                      <span className="chip">{person.provider === "jellyfin" ? "Jellyfin" : "Local"}</span>
                      {person.signedIn ? <span className="chip !text-accent">Signed in</span> : null}
                      {person.blockedAt ? <span className="chip !text-danger">Blocked</span> : null}
                    </div>
                  </td>
                  <td className={`${CELL} text-muted`}>{person.role === "ADMIN" ? "Admin" : "User"}</td>
                  <td className={`${CELL} text-muted`}>
                    <span className="md:hidden">Last sign-in: </span>
                    {person.lastLoginAt ? formatRelativeDay(person.lastLoginAt) : "Never"}
                  </td>
                  <td className={`${CELL} text-muted`}>
                    <div>{`${person.weekRequests} this week`}</div>
                    <div>{`${person.totalRequests} total`}</div>
                  </td>
                  <td className={CELL}>
                    <span className="md:hidden">Limit: </span>
                    {person.id === currentUserId ? (
                      <span className="text-muted">{limitText(person, defaultLimit)}</span>
                    ) : (
                      <form
                        className="inline-flex flex-wrap items-center gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void update(
                            person.id,
                            { action: "limit", mode: "CUSTOM", limit: Number(draft ?? person.requestLimit) },
                            `Limit saved for ${person.username}.`
                          );
                        }}
                      >
                        <select
                          aria-label={`Request limit for ${person.username}`}
                          className="field field-select !w-auto !py-2 !pr-10"
                          value={mode}
                          disabled={busy}
                          onChange={(event) => {
                            const next = event.target.value as LimitMode;
                            if (next === "CUSTOM") {
                              setDrafts((current) => ({ ...current, [person.id]: String(person.requestLimit ?? "") }));
                              return;
                            }
                            setDrafts((current) => ({ ...current, [person.id]: undefined }));
                            if (next !== person.requestLimitMode) {
                              void update(person.id, { action: "limit", mode: next }, `Limit saved for ${person.username}.`);
                            }
                          }}
                        >
                          <option value="DEFAULT">
                            {limitText({ ...person, requestLimitMode: "DEFAULT" }, defaultLimit)}
                          </option>
                          <option value="CUSTOM">Custom…</option>
                          <option value="UNLIMITED">No limit</option>
                        </select>
                        {mode === "CUSTOM" ? (
                          <>
                            <input
                              type="number"
                              min={1}
                              step={1}
                              required
                              aria-label={`Requests per week for ${person.username}`}
                              className="field !w-24 !py-2"
                              value={draft ?? String(person.requestLimit ?? "")}
                              disabled={busy}
                              onChange={(event) =>
                                setDrafts((current) => ({ ...current, [person.id]: event.target.value }))
                              }
                            />
                            <button type="submit" disabled={busy} className="btn-ghost min-h-9">
                              Save
                            </button>
                          </>
                        ) : null}
                      </form>
                    )}
                  </td>
                  <td className={CELL}>
                    {person.id !== currentUserId ? (
                      <div className="flex flex-wrap gap-2">
                        {/* The account made at setup always stays an admin and can't be blocked */}
                        {person.setupAdmin ? null : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirming({ person, change: "role" })}
                            className="btn-ghost min-h-9"
                          >
                            {person.role === "ADMIN" ? "Make user" : "Make admin"}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void update(person.id, { action: "signOut" }, `${person.username} is signed out.`)
                          }
                          className="btn-ghost min-h-9"
                        >
                          Sign out everywhere
                        </button>
                        {person.setupAdmin ? null : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              person.blockedAt
                                ? void update(person.id, { action: "unblock" }, `${person.username} is unblocked.`)
                                : setConfirming({ person, change: "block" })
                            }
                            className={`btn-ghost min-h-9 ${person.blockedAt ? "" : "!text-danger"}`}
                          >
                            {person.blockedAt ? "Unblock" : "Block"}
                          </button>
                        )}
                      </div>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <ConfirmDialog
        open={confirming !== null}
        {...(confirming ? confirmCopy(confirming) : { title: "", message: "" })}
        variant={confirming?.change === "block" ? "danger" : "default"}
        onConfirm={onConfirm}
        onCancel={() => setConfirming(null)}
      />
    </Card>
  );
}
