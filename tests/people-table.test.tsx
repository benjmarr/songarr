// @vitest-environment jsdom

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { PeopleTable } from "../components/people-table";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/toast-provider", () => ({ useToast: () => toast }));

const base = {
  provider: "local",
  role: "USER",
  lastLoginAt: null,
  blockedAt: null,
  requestLimitMode: "DEFAULT",
  requestLimit: null,
  totalRequests: 0,
  weekRequests: 0,
  signedIn: false,
  setupAdmin: false
};
const people = [
  { ...base, id: "me", username: "boss", role: "ADMIN", lastLoginAt: new Date().toISOString(), signedIn: true },
  { ...base, id: "u1", username: "ann", provider: "jellyfin", weekRequests: 3, totalRequests: 9 },
  { ...base, id: "u2", username: "bob", blockedAt: new Date().toISOString() },
  { ...base, id: "u3", username: "founder", role: "ADMIN", setupAdmin: true }
];

const fetchMock = vi.fn();
let patchError: string | null = null;
const json = (body: unknown, ok = true) => ({ ok, json: async () => body });

beforeAll(() => {
  // jsdom has no modal dialogs
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});

beforeEach(() => {
  patchError = null;
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === "/api/people" && !init) return json({ people, defaultRequestLimit: 15 });
    if (patchError) return json({ error: patchError }, false);
    const person = people.find((p) => url === `/api/people/${p.id}`)!;
    const { action } = JSON.parse(String(init!.body));
    return json({ person: action === "block" ? { ...person, blockedAt: new Date().toISOString() } : person });
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const rowOf = async (name: string) => (await screen.findByText(name)).closest("tr")!;
const patches = () => fetchMock.mock.calls.filter(([, init]) => init).map(([url, init]) => [url, init.method, JSON.parse(init.body)]);

describe("PeopleTable", () => {
  it("lists everyone, with no action buttons on your own row", async () => {
    render(<PeopleTable currentUserId="me" />);

    const ann = within(await rowOf("ann"));
    ann.getByText("Jellyfin");
    ann.getByText("Never");
    ann.getByText("3 this week");
    ann.getByText("9 total");
    ann.getByRole("option", { name: "Default (15)" });

    const me = within(await rowOf("boss"));
    me.getByText("Local");
    me.getByText("Signed in");
    me.getByText("today");
    me.getByText("Default (no limit)");
    me.getByText("Limit:");
    expect(me.queryByRole("combobox")).toBeNull();
    expect(me.queryAllByRole("button")).toHaveLength(0);
    ann.getByText("Limit:");

    const founder = within(await rowOf("founder"));
    founder.getByRole("button", { name: "Sign out everywhere" });
    expect(founder.queryByRole("button", { name: "Make user" })).toBeNull();
    expect(founder.queryByRole("button", { name: "Block" })).toBeNull();

    within(await rowOf("bob")).getByText("Blocked");
    within(await rowOf("bob")).getByRole("button", { name: "Unblock" });
  });

  it("confirms before blocking, then updates the row", async () => {
    render(<PeopleTable currentUserId="me" />);
    fireEvent.click(within(await rowOf("ann")).getByRole("button", { name: "Block" }));

    screen.getByText("Block ann?");
    expect(patches()).toEqual([]);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Block" }));

    await within(await rowOf("ann")).findByText("Blocked");
    expect(patches()).toEqual([["/api/people/u1", "PATCH", { action: "block" }]]);
    expect(toast.success).toHaveBeenCalled();
  });

  it("shows the server error and leaves the row alone", async () => {
    patchError = "Songarr needs at least one admin";
    render(<PeopleTable currentUserId="me" />);
    fireEvent.click(within(await rowOf("ann")).getByRole("button", { name: "Make admin" }));
    screen.getByText("Make ann an admin?");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Make admin" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(patchError, "People"));
    expect(patches()).toEqual([["/api/people/u1", "PATCH", { action: "role", role: "ADMIN" }]]);
    within(await rowOf("ann")).getByRole("button", { name: "Make admin" });
  });

  it("saves limits: none straight away, custom on Save", async () => {
    render(<PeopleTable currentUserId="me" />);
    const select = within(await rowOf("ann")).getByRole("combobox");

    fireEvent.change(select, { target: { value: "UNLIMITED" } });
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));

    fireEvent.change(select, { target: { value: "CUSTOM" } });
    const ann = within(await rowOf("ann"));
    fireEvent.change(ann.getByRole("spinbutton"), { target: { value: "4" } });
    fireEvent.click(ann.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));

    expect(patches()).toEqual([
      ["/api/people/u1", "PATCH", { action: "limit", mode: "UNLIMITED" }],
      ["/api/people/u1", "PATCH", { action: "limit", mode: "CUSTOM", limit: 4 }]
    ]);
  });
});
