import { test } from "node:test";
import assert from "node:assert/strict";
import { canadianBankName, validateRedirect } from "../lib/banks";

test("any Canadian bank is accepted and other countries are not", () => {
  const ca = (name: string) =>
    canadianBankName({ name, country_codes: ["CA"] });
  assert.equal(ca("BMO Bank of Montreal"), "BMO");
  assert.equal(ca("CIBC"), "CIBC");
  assert.equal(ca("RBC Royal Bank"), "RBC Royal Bank");
  assert.equal(
    canadianBankName({ name: "BMO Harris", country_codes: ["US"] }),
    null,
  );
});
test("desktop production Link can use popup mode without a redirect", () => {
  assert.doesNotThrow(() =>
    validateRedirect("production", undefined, "http://127.0.0.1:3000"),
  );
});
test("configured production OAuth callbacks retain strict HTTPS and origin checks", () => {
  assert.throws(() =>
    validateRedirect(
      "production",
      "http://localhost:3000/oauth",
      "http://localhost:3000",
    ),
  );
  assert.throws(() =>
    validateRedirect(
      "production",
      "https://localhost:3000/oauth",
      "http://127.0.0.1:3000",
    ),
  );
  assert.throws(() =>
    validateRedirect(
      "production",
      "https://localhost:3000/oauth?extra=1",
      "https://localhost:3000",
    ),
  );
  assert.doesNotThrow(() =>
    validateRedirect(
      "production",
      "https://localhost:3000/oauth",
      "https://localhost:3000",
    ),
  );
});
