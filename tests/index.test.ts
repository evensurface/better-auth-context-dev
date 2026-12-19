import { expect, it } from "vitest";

import { contextDev } from "../src/index";
import { contextDev as serverContextDev } from "../src/server";

it("exposes the Context.dev server scaffold from both entry points", () => {
  expect(contextDev).toBe(serverContextDev);
  expect(contextDev()).toEqual({ id: "context-dev" });
});
