/** @jest-environment node */
import { NextRequest } from "next/server";
import { middleware } from "../middleware";

it("redirects a signed-out budget visitor to sign-in with the register URL", async () => {
  const request = new NextRequest(
    "http://localhost/budget?account=wallet&month=2025-01"
  );
  const response = await middleware(request);
  const target = new URL(response.headers.get("location")!);
  expect(target.pathname).toBe("/budget/login");
  expect(target.searchParams.get("next")).toBe(
    "/budget?account=wallet&month=2025-01"
  );
});
