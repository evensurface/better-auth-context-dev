import { vi } from "vitest";
import { testOAuthFlows } from "./oauth-flows";

// Resolve the plugin and the test app against the same installed Better Auth release.
vi.mock("better-auth", () => import("better-auth-1-6"));
vi.mock("better-auth/adapters/memory", () => import("better-auth-1-6/adapters/memory"));
vi.mock("better-auth/crypto", () => import("better-auth-1-6/crypto"));
vi.mock("better-auth/plugins/generic-oauth", () => import("better-auth-1-6/plugins/generic-oauth"));

testOAuthFlows("1.6");
