import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { payFetch } from "./pay-fetch.js";
import type { Signer } from "./pay-fetch.js";
import type { PaymentRequirements } from "./pay-types.js";

/* ------------------------------------------------------------------ */
/*  Fixtures                                                           */
/* ------------------------------------------------------------------ */

const USDC_BASE_SEPOLIA = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const PROOFS_URL = "https://trust402.lemma.workers.dev/v1/proofs";
const API_BASE = "https://trust402.lemma.workers.dev";
const PAY_TO = `0x${"1".repeat(40)}`;
const OTHER_PAY_TO = `0x${"3".repeat(40)}`;
const ADDRESS_A = `0x${"a".repeat(40)}`;
const ADDRESS_B = `0x${"b".repeat(40)}`;
const MOCK_SIG = `0x${"ab".repeat(65)}`;

const exactFixture = (
  overrides: Partial<PaymentRequirements> = {},
): PaymentRequirements => ({
  scheme: "exact",
  network: "base-sepolia",
  maxAmountRequired: "5000",
  payTo: PAY_TO,
  asset: USDC_BASE_SEPOLIA,
  resource: PROOFS_URL,
  description: "proof submission",
  mimeType: "application/json",
  maxTimeoutSeconds: 1234,
  extra: { name: "USDC", version: "2" },
  ...overrides,
});

const fetchMock = vi.fn();

const res402 = (headers: Record<string, string> = {}, body = ""): Response =>
  new Response(body, { status: 402, headers });

const res402Header = (value: unknown): Response =>
  res402({ "X-PAYMENT-REQUIREMENTS": JSON.stringify(value) });

const okRes = (): Response => new Response("paid", { status: 200 });

const postInit = (): RequestInit => ({ method: "POST", body: "{}" });

const makeViemSigner = (address: string, signature: string = MOCK_SIG) => {
  const providerRequest = vi.fn().mockResolvedValue(undefined);
  const signTypedData = vi.fn().mockResolvedValue(signature);
  const signer: Signer = {
    provider: { request: providerRequest },
    address,
    signTypedData,
  };
  return { signer, providerRequest, signTypedData };
};

const makeProviderSigner = (address: string, signature: string = MOCK_SIG) => {
  const providerRequest = vi.fn().mockResolvedValue(signature);
  const signer: Signer = { provider: { request: providerRequest }, address };
  return { signer, providerRequest };
};

type TypedDataParams = {
  domain: Record<string, unknown>;
  types: Record<string, Array<{ name: string; type: string }>>;
  primaryType: string;
  message: Record<string, string>;
};

const signedParams = (signTypedData: ReturnType<typeof vi.fn>): TypedDataParams =>
  signTypedData.mock.calls[0]?.[0] as TypedDataParams;

type X402Payment = {
  x402Version: number;
  scheme: string;
  network: string;
  payload: { signature: string; authorization: Record<string, string> };
};

const xPaymentOf = (init: RequestInit): { raw: string; decoded: X402Payment } => {
  const raw = (init.headers as Headers).get("X-PAYMENT");
  if (raw === null) throw new Error("retry is missing the X-PAYMENT header");
  return { raw, decoded: JSON.parse(atob(raw)) as X402Payment };
};

const stubBrowser = (): void => {
  vi.stubGlobal("location", { href: PROOFS_URL, origin: API_BASE });
};

beforeEach(() => {
  fetchMock.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/* ------------------------------------------------------------------ */
/*  A. Guardrails: nothing is signed unless every check passes         */
/* ------------------------------------------------------------------ */

describe("payFetch guardrails", () => {
  it("returns a non-402 response as-is without calling getSigner", async () => {
    const original = okRes();
    const getSigner = vi.fn();
    const baseFetch = vi.fn().mockResolvedValueOnce(original);

    const out = await payFetch({ getSigner, apiBase: API_BASE }, baseFetch)(
      PROOFS_URL,
      postInit(),
    );

    expect(out).toBe(original);
    expect(getSigner).not.toHaveBeenCalled();
    expect(baseFetch).toHaveBeenCalledTimes(1);
  });

  it("returns the original 402 when requirements cannot be parsed", async () => {
    const original = res402(
      { "X-PAYMENT-REQUIREMENTS": "not-json{" },
      "not json either{",
    );
    const getSigner = vi.fn();
    const baseFetch = vi.fn().mockResolvedValueOnce(original);

    const out = await payFetch({ getSigner, apiBase: API_BASE }, baseFetch)(
      PROOFS_URL,
      postInit(),
    );

    expect(out).toBe(original);
    expect(getSigner).not.toHaveBeenCalled();
  });

  it("returns the original 402 when the request origin is not the apiBase origin", async () => {
    const original = res402Header(exactFixture());
    const getSigner = vi.fn();
    const baseFetch = vi.fn().mockResolvedValueOnce(original);

    const out = await payFetch(
      { getSigner, apiBase: "https://evil.example.com" },
      baseFetch,
    )(PROOFS_URL, postInit());

    expect(out).toBe(original);
    expect(getSigner).not.toHaveBeenCalled();
  });

  it("returns the original 402 when apiBase is malformed in Node", async () => {
    const original = res402Header(exactFixture());
    const getSigner = vi.fn();
    const baseFetch = vi.fn().mockResolvedValueOnce(original);

    const out = await payFetch({ getSigner, apiBase: "not a url" }, baseFetch)(
      PROOFS_URL,
      postInit(),
    );

    expect(out).toBe(original);
    expect(getSigner).not.toHaveBeenCalled();
  });

  it("returns the original 402 for a GET request", async () => {
    const original = res402Header(exactFixture());
    const getSigner = vi.fn();
    const baseFetch = vi.fn().mockResolvedValueOnce(original);

    const out = await payFetch({ getSigner, apiBase: API_BASE }, baseFetch)(
      PROOFS_URL,
    );

    expect(out).toBe(original);
    expect(getSigner).not.toHaveBeenCalled();
  });

  it("returns the original 402 when maxAmountRequired exceeds the default cap", async () => {
    const original = res402Header(exactFixture({ maxAmountRequired: "5001" }));
    const getSigner = vi.fn();
    const baseFetch = vi.fn().mockResolvedValueOnce(original);

    const out = await payFetch({ getSigner, apiBase: API_BASE }, baseFetch)(
      PROOFS_URL,
      postInit(),
    );

    expect(out).toBe(original);
    expect(getSigner).not.toHaveBeenCalled();
  });

  it("returns the original 402 for an unknown network", async () => {
    const original = res402Header({ ...exactFixture(), network: "ethereum" });
    const getSigner = vi.fn();
    const baseFetch = vi.fn().mockResolvedValueOnce(original);

    const out = await payFetch({ getSigner, apiBase: API_BASE }, baseFetch)(
      PROOFS_URL,
      postInit(),
    );

    expect(out).toBe(original);
    expect(getSigner).not.toHaveBeenCalled();
  });

  it("returns the original 402 for a non-USDC asset", async () => {
    const original = res402Header(exactFixture({ asset: `0x${"2".repeat(40)}` }));
    const getSigner = vi.fn();
    const baseFetch = vi.fn().mockResolvedValueOnce(original);

    const out = await payFetch({ getSigner, apiBase: API_BASE }, baseFetch)(
      PROOFS_URL,
      postInit(),
    );

    expect(out).toBe(original);
    expect(getSigner).not.toHaveBeenCalled();
  });

  it("returns the original 402 when extra is missing version", async () => {
    const original = res402Header({
      ...exactFixture(),
      extra: { name: "USDC" },
    });
    const getSigner = vi.fn();
    const baseFetch = vi.fn().mockResolvedValueOnce(original);

    const out = await payFetch({ getSigner, apiBase: API_BASE }, baseFetch)(
      PROOFS_URL,
      postInit(),
    );

    expect(out).toBe(original);
    expect(getSigner).not.toHaveBeenCalled();
  });

  it("returns the original 402 for a non-string request body", async () => {
    const original = res402Header(exactFixture());
    const getSigner = vi.fn();
    const baseFetch = vi.fn().mockResolvedValueOnce(original);

    const out = await payFetch({ getSigner, apiBase: API_BASE }, baseFetch)(
      PROOFS_URL,
      { method: "POST", body: new FormData() },
    );

    expect(out).toBe(original);
    expect(getSigner).not.toHaveBeenCalled();
  });

  it("returns the original 402 for a path outside the allowed prefix", async () => {
    const original = res402Header(exactFixture());
    const getSigner = vi.fn();
    const baseFetch = vi.fn().mockResolvedValueOnce(original);

    const out = await payFetch({ getSigner, apiBase: API_BASE }, baseFetch)(
      `${API_BASE}/l/abc`,
      postInit(),
    );

    expect(out).toBe(original);
    expect(getSigner).not.toHaveBeenCalled();
  });

  it("honours an explicit allowedPathPrefix", async () => {
    const original = res402Header(exactFixture({ resource: `${API_BASE}/ir/r1` }));
    const getSigner = vi.fn();
    const baseFetch = vi.fn().mockResolvedValueOnce(original);

    const out = await payFetch(
      { getSigner, apiBase: API_BASE, allowedPathPrefix: "/v1/" },
      baseFetch,
    )(`${API_BASE}/ir/r1`, postInit());

    expect(out).toBe(original);
    expect(getSigner).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------ */
/*  B. payTo pinning                                                   */
/* ------------------------------------------------------------------ */

describe("payFetch payTo pinning", () => {
  it("refuses to sign when payTo is not in allowedPayTo", async () => {
    const original = res402Header(exactFixture({ payTo: OTHER_PAY_TO }));
    const getSigner = vi.fn();
    const baseFetch = vi.fn().mockResolvedValueOnce(original);

    const out = await payFetch(
      { getSigner, apiBase: API_BASE, allowedPayTo: PAY_TO },
      baseFetch,
    )(PROOFS_URL, postInit());

    expect(out).toBe(original);
    expect(getSigner).not.toHaveBeenCalled();
  });

  it("signs when payTo is in allowedPayTo (case-insensitive)", async () => {
    const retry = okRes();
    const baseFetch = vi
      .fn()
      .mockResolvedValueOnce(res402Header(exactFixture({ payTo: PAY_TO.toUpperCase().replace("0X", "0x") })))
      .mockResolvedValueOnce(retry);
    const { signer } = makeViemSigner(ADDRESS_A);
    const getSigner = vi.fn().mockResolvedValue(signer);

    const out = await payFetch(
      { getSigner, apiBase: API_BASE, allowedPayTo: [PAY_TO] },
      baseFetch,
    )(PROOFS_URL, postInit());

    expect(out).toBe(retry);
    expect(baseFetch).toHaveBeenCalledTimes(2);
  });
});

/* ------------------------------------------------------------------ */
/*  C. Node signing                                                    */
/* ------------------------------------------------------------------ */

describe("payFetch Node signing", () => {
  it("signs TransferWithAuthorization with the fixture domain and a fresh nonce", async () => {
    const baseFetch = vi
      .fn()
      .mockResolvedValueOnce(res402Header(exactFixture()))
      .mockResolvedValueOnce(okRes());
    const { signer, signTypedData } = makeViemSigner(ADDRESS_A);
    const getSigner = vi.fn().mockResolvedValue(signer);

    const nowBefore = Math.floor(Date.now() / 1000);
    await payFetch({ getSigner, apiBase: API_BASE }, baseFetch)(
      PROOFS_URL,
      postInit(),
    );
    const nowAfter = Math.floor(Date.now() / 1000);

    expect(signTypedData).toHaveBeenCalledTimes(1);
    const params = signedParams(signTypedData);
    expect(params.domain).toEqual({
      name: "USDC",
      version: "2",
      chainId: 84532,
      verifyingContract: USDC_BASE_SEPOLIA,
    });
    expect(params.primaryType).toBe("TransferWithAuthorization");
    expect(params.message["from"]).toBe(ADDRESS_A);
    expect(params.message["to"]).toBe(PAY_TO);
    expect(params.message["value"]).toBe("5000");
    expect(params.message["validAfter"]).toBe("0");
    const validBefore = Number(params.message["validBefore"]);
    expect(validBefore).toBeGreaterThanOrEqual(nowBefore + 1234);
    expect(validBefore).toBeLessThanOrEqual(nowAfter + 1234);
    expect(params.message["nonce"]).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it("retries with an X-PAYMENT header encoding the signed payment", async () => {
    const baseFetch = vi
      .fn()
      .mockResolvedValueOnce(res402Header(exactFixture()))
      .mockResolvedValueOnce(okRes());
    const { signer, signTypedData } = makeViemSigner(ADDRESS_A);
    const getSigner = vi.fn().mockResolvedValue(signer);

    await payFetch({ getSigner, apiBase: API_BASE }, baseFetch)(
      PROOFS_URL,
      postInit(),
    );

    const retryInit = baseFetch.mock.calls[1]?.[1] as RequestInit;
    const { raw, decoded } = xPaymentOf(retryInit);
    expect(raw).toBe(btoa(JSON.stringify(decoded)));
    expect(decoded).toEqual({
      x402Version: 1,
      scheme: "exact",
      network: "base-sepolia",
      payload: {
        signature: MOCK_SIG,
        authorization: signedParams(signTypedData).message,
      },
    });
  });

  it("uses the second resolved signer address as authorization.from", async () => {
    const baseFetch = vi
      .fn()
      .mockResolvedValueOnce(res402Header(exactFixture()))
      .mockResolvedValueOnce(okRes());
    const first = makeViemSigner(ADDRESS_A);
    const second = makeViemSigner(ADDRESS_B);
    const getSigner = vi
      .fn()
      .mockResolvedValueOnce(first.signer)
      .mockResolvedValueOnce(second.signer);

    await payFetch({ getSigner, apiBase: API_BASE }, baseFetch)(
      PROOFS_URL,
      postInit(),
    );

    expect(getSigner).toHaveBeenCalledTimes(2);
    expect(signedParams(second.signTypedData).message["from"]).toBe(ADDRESS_B);
    expect(first.signTypedData).not.toHaveBeenCalled();
  });

  it("calls onPayment once with the amount and resource", async () => {
    const baseFetch = vi
      .fn()
      .mockResolvedValueOnce(res402Header(exactFixture()))
      .mockResolvedValueOnce(okRes());
    const { signer } = makeViemSigner(ADDRESS_A);
    const getSigner = vi.fn().mockResolvedValue(signer);
    const onPayment = vi.fn();

    await payFetch({ getSigner, apiBase: API_BASE, onPayment }, baseFetch)(
      PROOFS_URL,
      postInit(),
    );

    expect(onPayment).toHaveBeenCalledTimes(1);
    expect(onPayment).toHaveBeenCalledWith({
      amount: "5000",
      resource: PROOFS_URL,
    });
  });

  it("makes a larger amount payable when maxAmountMicroUsdc is raised", async () => {
    const baseFetch = vi
      .fn()
      .mockResolvedValueOnce(
        res402Header(exactFixture({ maxAmountRequired: "9000" })),
      )
      .mockResolvedValueOnce(okRes());
    const { signer, signTypedData } = makeViemSigner(ADDRESS_A);
    const getSigner = vi.fn().mockResolvedValue(signer);

    await payFetch(
      { getSigner, apiBase: API_BASE, maxAmountMicroUsdc: 10000 },
      baseFetch,
    )(PROOFS_URL, postInit());

    expect(signTypedData).toHaveBeenCalledTimes(1);
    expect(baseFetch).toHaveBeenCalledTimes(2);
  });

  it("never calls provider.request on the Node/viem path", async () => {
    const baseFetch = vi
      .fn()
      .mockResolvedValueOnce(res402Header(exactFixture()))
      .mockResolvedValueOnce(okRes());
    const { signer, providerRequest } = makeViemSigner(ADDRESS_A);
    const getSigner = vi.fn().mockResolvedValue(signer);

    await payFetch({ getSigner, apiBase: API_BASE }, baseFetch)(
      PROOFS_URL,
      postInit(),
    );

    expect(providerRequest).not.toHaveBeenCalled();
  });

  it("retries exactly once when the retry is also a 402", async () => {
    const second = res402({}, "still unpaid");
    const baseFetch = vi
      .fn()
      .mockResolvedValueOnce(res402Header(exactFixture()))
      .mockResolvedValueOnce(second);
    const { signer, signTypedData } = makeViemSigner(ADDRESS_A);
    const getSigner = vi.fn().mockResolvedValue(signer);

    const out = await payFetch({ getSigner, apiBase: API_BASE }, baseFetch)(
      PROOFS_URL,
      postInit(),
    );

    expect(out).toBe(second);
    expect(baseFetch).toHaveBeenCalledTimes(2);
    expect(signTypedData).toHaveBeenCalledTimes(1);
  });
});

/* ------------------------------------------------------------------ */
/*  D. Requirements parsing and provider path                          */
/* ------------------------------------------------------------------ */

describe("payFetch requirements parsing", () => {
  it("pays from the X-PAYMENT-REQUIREMENTS header when present", async () => {
    const baseFetch = vi
      .fn()
      .mockResolvedValueOnce(res402Header(exactFixture()))
      .mockResolvedValueOnce(okRes());
    const { signer, signTypedData } = makeViemSigner(ADDRESS_A);

    await payFetch(
      { getSigner: vi.fn().mockResolvedValue(signer), apiBase: API_BASE },
      baseFetch,
    )(PROOFS_URL, postInit());

    expect(signTypedData).toHaveBeenCalledTimes(1);
  });

  it("falls back to the body accepts array and pays the exact entry", async () => {
    const body = JSON.stringify({
      accepts: [{ ...exactFixture(), scheme: "upto" }, exactFixture()],
    });
    const baseFetch = vi
      .fn()
      .mockResolvedValueOnce(res402({}, body))
      .mockResolvedValueOnce(okRes());
    const { signer, signTypedData } = makeViemSigner(ADDRESS_A);

    await payFetch(
      { getSigner: vi.fn().mockResolvedValue(signer), apiBase: API_BASE },
      baseFetch,
    )(PROOFS_URL, postInit());

    expect(signTypedData).toHaveBeenCalledTimes(1);
  });

  it("returns the 402 without signing when the body has no exact entry", async () => {
    const body = JSON.stringify({
      accepts: [{ ...exactFixture(), scheme: "upto" }],
    });
    const original = res402({}, body);
    const baseFetch = vi.fn().mockResolvedValueOnce(original);
    const getSigner = vi.fn();

    const out = await payFetch({ getSigner, apiBase: API_BASE }, baseFetch)(
      PROOFS_URL,
      postInit(),
    );

    expect(out).toBe(original);
    expect(getSigner).not.toHaveBeenCalled();
  });
});

describe("payFetch provider signing and browser chain", () => {
  it("signs via eth_signTypedData_v4 when the signer has no signTypedData", async () => {
    const baseFetch = vi
      .fn()
      .mockResolvedValueOnce(res402Header(exactFixture()))
      .mockResolvedValueOnce(okRes());
    const providerSig = `0x${"ef".repeat(65)}`;
    const { signer, providerRequest } = makeProviderSigner(
      ADDRESS_A,
      providerSig,
    );

    await payFetch(
      { getSigner: vi.fn().mockResolvedValue(signer), apiBase: API_BASE },
      baseFetch,
    )(PROOFS_URL, postInit());

    const call = providerRequest.mock.calls.find(
      (c: unknown[]) =>
        (c[0] as { method?: string } | undefined)?.method ===
        "eth_signTypedData_v4",
    );
    expect(call).toBeDefined();
    expect(baseFetch.mock.calls[1]?.[1]).toBeDefined();
  });

  it("switches to the payment chain in the browser", async () => {
    stubBrowser();
    const baseFetch = vi
      .fn()
      .mockResolvedValueOnce(res402Header(exactFixture()))
      .mockResolvedValueOnce(okRes());
    const { signer, providerRequest } = makeViemSigner(ADDRESS_A);

    await payFetch(
      { getSigner: vi.fn().mockResolvedValue(signer), apiBase: API_BASE },
      baseFetch,
    )(PROOFS_URL, postInit());

    expect(providerRequest).toHaveBeenCalledWith({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: "0x14a34" }],
    });
  });

  it("ignores apiBase in the browser and requires same-origin", async () => {
    stubBrowser();
    const original = res402Header(exactFixture());
    const getSigner = vi.fn();
    const baseFetch = vi.fn().mockResolvedValueOnce(original);

    const out = await payFetch({ getSigner, apiBase: API_BASE }, baseFetch)(
      "https://other.example.com/v1/proofs",
      postInit(),
    );

    expect(out).toBe(original);
    expect(getSigner).not.toHaveBeenCalled();
  });
});
