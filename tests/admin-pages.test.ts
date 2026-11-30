import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  identity: null as { name: string; email: string; id: string } | null,
}));

vi.mock("@/lib/admin-auth", () => ({
  adminIdentity: vi.fn(async () => state.identity),
}));

vi.mock("@/components/admin/AdminPanel", () => ({
  default: () => null,
}));

vi.mock("@/components/admin/AdminLoginForm", () => ({
  default: () => null,
}));

vi.mock("next/navigation", () => ({
  redirect: (path: string): never => {
    throw new Error(`Redirect:${path}`);
  },
}));

import AdminPage from "@/app/admin/page";
import AdminLoginPage from "@/app/admin/login/page";

async function runSuspendedGate(page: ReactElement) {
  const gate = (page as ReactElement<{ children: ReactElement }>).props.children;
  const render = gate.type as () => Promise<ReactElement>;
  return render();
}

beforeEach(() => {
  state.identity = null;
});

describe("server-rendered admin page guards", () => {
  it("redirects unauthenticated admin visitors to sign in", async () => {
    await expect(runSuspendedGate(AdminPage())).rejects.toThrow("Redirect:/admin/login");
  });

  it("renders the dashboard with server-verified administrator identity", async () => {
    state.identity = {
      id: "admin@example.test",
      email: "admin@example.test",
      name: "Test Administrator",
    };

    const result = await runSuspendedGate(AdminPage());
    expect(result.props).toMatchObject({
      adminName: "Test Administrator",
    });
  });

  it("redirects authenticated administrators away from the sign-in page", async () => {
    state.identity = {
      id: "admin@example.test",
      email: "admin@example.test",
      name: "Test Administrator",
    };

    await expect(runSuspendedGate(AdminLoginPage())).rejects.toThrow("Redirect:/admin");
  });
});
